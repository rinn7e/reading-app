/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  DEAD_HEADER,
  MAX_BOOK_BYTES,
  SIZE_HEADER,
  epubStart,
  handleBook,
  noStoreFetch,
} from '../src/book'
import worker from '../src/index'

const ORIGIN = 'https://reader.rinn7e.com'
const BOOK_URL = 'https://books.example.org/moby-dick.epub'

// The start of an EPUB as the standard writes it: the stored file
// `mimetype` first
const zipStart = (name: string, data: string, method = 0): Uint8Array => {
  const text = new TextEncoder()
  const nameBytes = text.encode(name)
  const dataBytes = text.encode(data)
  const bytes = new Uint8Array(30 + nameBytes.length + dataBytes.length)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x04034b50, true)
  view.setUint16(8, method, true)
  view.setUint32(18, dataBytes.length, true)
  view.setUint32(22, dataBytes.length, true)
  view.setUint16(26, nameBytes.length, true)
  bytes.set(nameBytes, 30)
  bytes.set(dataBytes, 30 + nameBytes.length)
  return bytes
}

const EPUB_START = zipStart('mimetype', 'application/epub+zip')

const joined = (...parts: Uint8Array[]): Uint8Array => {
  const bytes = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
  let at = 0
  for (const part of parts) {
    bytes.set(part, at)
    at += part.length
  }
  return bytes
}

// A body handed out piece by piece, counting how many bytes were pulled
// from it and whether it was cancelled
const bodyOf = (pieces: () => Iterator<Uint8Array>) => {
  const seen = { pulled: 0, cancelled: false }
  const iterator = pieces()
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const next = iterator.next()
        if (next.done === true) {
          controller.close()
          return
        }
        seen.pulled += next.value.length
        controller.enqueue(next.value)
      },
      cancel() {
        seen.cancelled = true
      },
      // Nothing is pulled before it is read
    },
    { highWaterMark: 0 },
  )
  return { stream, seen }
}

function* once(bytes: Uint8Array) {
  yield bytes
}

type Page =
  | { _tag: 'Body'; body: ReadableStream<Uint8Array>; length?: number }
  | { _tag: 'Redirect'; to: string }
  | { _tag: 'Status'; status: number }

// A fake web: the pages by address, and every request asked
const webOf = (pages: Record<string, Page>) => {
  const asked: { url: string; init: RequestInit }[] = []
  const fetchFn = (url: string, init: RequestInit): Promise<Response> => {
    asked.push({ url, init })
    const page = pages[url]
    if (page === undefined) {
      return Promise.reject(new Error('no such host'))
    }
    switch (page._tag) {
      case 'Redirect':
        return Promise.resolve(
          new Response(null, { status: 302, headers: { Location: page.to } }),
        )
      case 'Status':
        return Promise.resolve(new Response('nope', { status: page.status }))
      case 'Body':
        return Promise.resolve(
          new Response(page.body, {
            headers:
              page.length === undefined
                ? {}
                : { 'Content-Length': String(page.length) },
          }),
        )
    }
  }
  return { fetchFn, asked }
}

const bookPage = (bytes: Uint8Array, told = true) => {
  const { stream, seen } = bodyOf(() => once(bytes))
  const page: Page = told
    ? { _tag: 'Body', body: stream, length: bytes.length }
    : { _tag: 'Body', body: stream }
  return { page, seen }
}

const bytesOf = async (response: Response): Promise<Uint8Array> =>
  new Uint8Array(await response.arrayBuffer())

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the start of an EPUB', () => {
  it('is a zip whose first entry is the stored mimetype of EPUB', () => {
    expect(epubStart(EPUB_START)).toBe(true)
    expect(
      epubStart(
        joined(zipStart('mimetype', 'application/zip'), new Uint8Array(40)),
      ),
    ).toBe(false)
    expect(epubStart(zipStart('META-INF/x', 'application/epub+zip'))).toBe(
      false,
    )
    // Compressed: the mimetype cannot be read on the way
    expect(epubStart(zipStart('mimetype', 'application/epub+zip', 8))).toBe(
      false,
    )
    expect(epubStart(new TextEncoder().encode('<!doctype html><html>'))).toBe(
      false,
    )
  })

  it('asks for more bytes until it can tell', () => {
    expect(epubStart(EPUB_START.subarray(0, 10))).toBe(30)
    expect(epubStart(EPUB_START.subarray(0, 40))).toBe(EPUB_START.length)
  })
})

describe('the route of books', () => {
  it('streams an EPUB through, with its size, keeping nothing', async () => {
    const book = joined(EPUB_START, new Uint8Array(5000).fill(7))
    const { page } = bookPage(book)
    const { fetchFn } = webOf({ [BOOK_URL]: page })
    const response = await handleBook(BOOK_URL, fetchFn)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('application/epub+zip')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get(SIZE_HEADER)).toBe(String(book.length))
    expect(await bytesOf(response)).toEqual(book)
  })

  it('refuses http, other ports and private hosts, before any request', async () => {
    const { fetchFn, asked } = webOf({})
    for (const url of [
      'http://books.example.org/x.epub',
      'https://localhost/x.epub',
      'https://192.168.1.10/x.epub',
      'https://nas.local/x.epub',
      'https://[::1]/x.epub',
      'https://books.example.org:8443/x.epub',
      'file:///etc/passwd',
      null,
    ]) {
      const response = await handleBook(url, fetchFn)
      expect(response.status).toBe(400)
      expect(response.headers.get(DEAD_HEADER)).toBeNull()
    }
    expect(asked).toEqual([])
  })

  it('follows a redirect to an https address, and no other', async () => {
    const { page } = bookPage(EPUB_START)
    const ok = webOf({
      [BOOK_URL]: { _tag: 'Redirect', to: '/files/moby.epub' },
      'https://books.example.org/files/moby.epub': page,
    })
    expect((await handleBook(BOOK_URL, ok.fetchFn)).status).toBe(200)
    // Each request follows no redirect by itself
    expect(ok.asked.every(({ init }) => init.redirect === 'manual')).toBe(true)

    for (const to of [
      'http://books.example.org/x.epub',
      'https://10.0.0.2/x.epub',
    ]) {
      const refused = webOf({ [BOOK_URL]: { _tag: 'Redirect', to } })
      const response = await handleBook(BOOK_URL, refused.fetchFn)
      expect(response.status).toBe(422)
      expect(response.headers.get(DEAD_HEADER)).toBe('1')
      expect(refused.asked).toHaveLength(1)
    }
  })

  it('tells a link gone from a server busy', async () => {
    for (const status of [404, 410, 451]) {
      const { fetchFn } = webOf({ [BOOK_URL]: { _tag: 'Status', status } })
      const response = await handleBook(BOOK_URL, fetchFn)
      expect(response.status).toBe(status)
      expect(response.headers.get(DEAD_HEADER)).toBe('1')
      expect(await response.text()).toBe(
        `The server of books.example.org answered ${status}`,
      )
    }
    for (const status of [403, 429, 503]) {
      const { fetchFn } = webOf({ [BOOK_URL]: { _tag: 'Status', status } })
      const response = await handleBook(BOOK_URL, fetchFn)
      expect(response.status).toBe(502)
      expect(response.headers.get(DEAD_HEADER)).toBeNull()
      // Naming the site that refused
      expect(await response.text()).toMatch(/^books\.example\.org /)
    }
    // The site that answered, at the end of a redirect
    const { fetchFn } = webOf({
      [BOOK_URL]: { _tag: 'Redirect', to: 'https://cdn.example.org/m.epub' },
      'https://cdn.example.org/m.epub': { _tag: 'Status', status: 403 },
    })
    // Saying the apps may still get it, as the download came through here
    expect(await (await handleBook(BOOK_URL, fetchFn)).text()).toBe(
      'cdn.example.org refused the download (403): some sites refuse downloads that come through a server, as the web release does; the desktop and iPhone apps download from your own connection',
    )
  })

  it('downloads a book of Gutenberg from its mirror, and asks Standard Ebooks as its button does', async () => {
    const gutenberg = 'https://www.gutenberg.org/ebooks/84.epub3.images'
    const mirror =
      'https://gutenberg.pglaf.org/cache/epub/84/pg84-images-3.epub'
    const fromMirror = webOf({ [mirror]: bookPage(EPUB_START).page })
    expect((await handleBook(gutenberg, fromMirror.fetchFn)).status).toBe(200)
    expect(fromMirror.asked.map(({ url }) => url)).toEqual([mirror])
    // A refusal names the mirror that gave it
    const mirrorDown = webOf({ [mirror]: { _tag: 'Status', status: 503 } })
    expect(await (await handleBook(gutenberg, mirrorDown.fetchFn)).text()).toBe(
      'gutenberg.pglaf.org cannot give the book now (503); try again later',
    )
    // A miss of the mirror marks no dead link of the address given
    const html = new TextEncoder().encode(`<html>${'x'.repeat(100)}</html>`)
    for (const page of [
      { _tag: 'Status', status: 404 } as const,
      { _tag: 'Redirect', to: 'http://gutenberg.pglaf.org/x.epub' } as const,
      bookPage(html).page,
    ]) {
      const missing = webOf({ [mirror]: page })
      const response = await handleBook(gutenberg, missing.fetchFn)
      expect(response.ok).toBe(false)
      expect(response.headers.get(DEAD_HEADER)).toBeNull()
    }

    const standard =
      'https://standardebooks.org/ebooks/mary-shelley/frankenstein/downloads/mary-shelley_frankenstein.epub'
    const asked = `${standard}?source=download`
    const fromButton = webOf({ [asked]: bookPage(EPUB_START).page })
    expect((await handleBook(standard, fromButton.fetchFn)).status).toBe(200)
    expect(fromButton.asked.map(({ url }) => url)).toEqual([asked])
    // A query added asks the same file, whose 404 is a dead link
    const withdrawn = webOf({ [asked]: { _tag: 'Status', status: 404 } })
    const gone = await handleBook(standard, withdrawn.fetchFn)
    expect(gone.headers.get(DEAD_HEADER)).toBe('1')
  })

  it('refuses a file that is not an EPUB before passing anything on', async () => {
    const html = new TextEncoder().encode(
      `<!doctype html><html>${'x'.repeat(100)}</html>`,
    )
    const { page, seen } = bookPage(html)
    const { fetchFn } = webOf({ [BOOK_URL]: page })
    const response = await handleBook(BOOK_URL, fetchFn)
    expect(response.status).toBe(422)
    expect(response.headers.get(DEAD_HEADER)).toBe('1')
    expect(await response.text()).toBe(
      'This address does not give an EPUB book',
    )
    expect(seen.cancelled).toBe(true)
  })

  it('marks a link dead only for a file that is no zip at all', async () => {
    // A zip whose mimetype is not the first entry: some tools make them,
    // and the apps read them, so the link is not dead for every device
    const otherFirst = joined(
      zipStart('META-INF/container.xml', '<container/>'),
      new Uint8Array(100),
    )
    const { page } = bookPage(otherFirst)
    const { fetchFn } = webOf({ [BOOK_URL]: page })
    const response = await handleBook(BOOK_URL, fetchFn)
    expect(response.status).toBe(422)
    expect(response.headers.get(DEAD_HEADER)).toBeNull()
    expect(await response.text()).toContain('the desktop and iPhone apps')
  })

  it('refuses a book over 100 MB before any byte when its size is told', async () => {
    const { stream, seen } = bodyOf(() => once(EPUB_START))
    const { fetchFn } = webOf({
      [BOOK_URL]: { _tag: 'Body', body: stream, length: MAX_BOOK_BYTES + 1 },
    })
    const response = await handleBook(BOOK_URL, fetchFn)
    expect(response.status).toBe(413)
    expect(seen.pulled).toBe(0)
    expect(seen.cancelled).toBe(true)
  })

  it('cuts off a book past 100 MB when its size is not told', async () => {
    const piece = new Uint8Array(1024 * 1024)
    const { stream, seen } = bodyOf(function* () {
      yield EPUB_START
      for (;;) {
        yield piece
      }
    })
    const { fetchFn } = webOf({ [BOOK_URL]: { _tag: 'Body', body: stream } })
    const response = await handleBook(BOOK_URL, fetchFn)
    expect(response.status).toBe(200)
    expect(response.headers.get(SIZE_HEADER)).toBeNull()
    // One byte past the limit reaches the page, which then says too big
    const reader = response.body!.getReader()
    let got = 0
    await expect(
      (async () => {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) {
            return
          }
          got += value.byteLength
        }
      })(),
    ).rejects.toThrow()
    expect(got).toBe(MAX_BOOK_BYTES + 1)
    // Stopped at the limit, not read on
    expect(seen.pulled).toBeLessThan(MAX_BOOK_BYTES + 2 * piece.length)
    expect(seen.cancelled).toBe(true)
  })

  it('cuts off a book that sends more than its told size past 100 MB', async () => {
    const piece = new Uint8Array(1024 * 1024)
    const { stream } = bodyOf(function* () {
      yield EPUB_START
      for (;;) {
        yield piece
      }
    })
    const { fetchFn } = webOf({
      [BOOK_URL]: { _tag: 'Body', body: stream, length: 1000 },
    })
    const response = await handleBook(BOOK_URL, fetchFn)
    await expect(response.arrayBuffer()).rejects.toThrow()
  })

  it('gives up on a server that does not answer in time, and not on a slow body', async () => {
    vi.useFakeTimers()
    try {
      const silent = (_url: string, init: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError')),
          )
        })
      const asked = handleBook(BOOK_URL, silent)
      await vi.advanceTimersByTimeAsync(15_000)
      const response = await asked
      expect(response.status).toBe(502)
      expect(await response.text()).toBe(
        'The server of the book did not answer in time',
      )

      // A body slower than the time to answer, once its first bytes came
      let push: (bytes: Uint8Array | null) => void = () => undefined
      const slow = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(EPUB_START)
          push = (bytes) =>
            bytes === null ? controller.close() : controller.enqueue(bytes)
        },
      })
      const { fetchFn } = webOf({ [BOOK_URL]: { _tag: 'Body', body: slow } })
      const streaming = await handleBook(BOOK_URL, fetchFn)
      expect(streaming.status).toBe(200)
      const body = streaming.arrayBuffer()
      await vi.advanceTimersByTimeAsync(60_000)
      push(new Uint8Array(10))
      push(null)
      expect((await body).byteLength).toBe(EPUB_START.length + 10)
    } finally {
      vi.useRealTimers()
    }
  })

  it('fetches with the cache of the Worker turned off', async () => {
    const fetchStub = vi.fn(() => Promise.resolve(new Response('')))
    vi.stubGlobal('fetch', fetchStub)
    await noStoreFetch(BOOK_URL, { redirect: 'manual' })
    expect(fetchStub).toHaveBeenCalledWith(BOOK_URL, {
      redirect: 'manual',
      cache: 'no-store',
    })
  })
})

describe('the route of books in the Worker', () => {
  const env = { ALLOWED_ORIGINS: ORIGIN }

  const ask = (origin: string | null, url = BOOK_URL) =>
    worker.fetch(
      new Request(
        `https://reader-api.rinn7e.com/book?url=${encodeURIComponent(url)}`,
        { headers: origin === null ? {} : { Origin: origin } },
      ),
      env,
    )

  it('answers the reader, with the headers the page reads', async () => {
    const { page } = bookPage(EPUB_START)
    const { fetchFn, asked } = webOf({ [BOOK_URL]: page })
    vi.stubGlobal('fetch', fetchFn)
    // No cache of the Worker is touched
    vi.stubGlobal('caches', {
      open: () => Promise.reject(new Error('no cache for books')),
    })
    const response = await ask(ORIGIN)
    expect(response.status).toBe(200)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    expect(response.headers.get('Access-Control-Expose-Headers')).toBe(
      `${SIZE_HEADER}, ${DEAD_HEADER}`,
    )
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(asked[0]?.init.cache).toBe('no-store')
    expect(await bytesOf(response)).toEqual(EPUB_START)
  })

  it('answers no other site, and fetches nothing for it', async () => {
    const { fetchFn, asked } = webOf({})
    vi.stubGlobal('fetch', fetchFn)
    expect((await ask('https://example.com')).status).toBe(403)
    expect((await ask(null)).status).toBe(403)
    expect(asked).toEqual([])
  })

  it('refuses http to the reader', async () => {
    const response = await ask(ORIGIN, 'http://books.example.org/x.epub')
    expect(response.status).toBe(400)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
  })
})
