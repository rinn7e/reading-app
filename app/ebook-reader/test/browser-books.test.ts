/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
// @vitest-environment node
// The Blobs and streams of Node, as a browser has them
import { strToU8, zipSync } from 'fflate'
import { type FileStore } from 'reader-ui/web/files'
import { DEAD_HEADER, SIZE_HEADER } from 'reader-ui/web/worker'
import { MAX_BOOK_BYTES } from 'rss-reader-worker/book'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { browserBooks } from '../src/renderer/browser/books'
import { openZip } from '../src/renderer/browser/zip'
import { bookIdOf } from '../src/renderer/web'
import {
  DEAD_LINK,
  DOWNLOAD_CANCELLED,
  type DownloadProgress,
  MAX_WEB_BOOK_BYTES,
} from '../src/shared/api'

const BOOK = 'https://books.example.org/frankenstein.epub'

afterEach(() => {
  vi.restoreAllMocks()
})

// An EPUB as a book maker writes it: the mimetype first, stored
const epub = (): Uint8Array<ArrayBuffer> =>
  new Uint8Array(
    zipSync({
      mimetype: [strToU8('application/epub+zip'), { level: 0 }],
      'META-INF/container.xml': strToU8('<container/>'),
      'OEBPS/c1.xhtml': strToU8('<p>It was on a dreary night of November</p>'),
      'OEBPS/images/': new Uint8Array(0),
    }),
  )

// The storage of the browser, in memory
const memoryFiles = (full = false): FileStore & { names: () => string[] } => {
  const files = new Map<string, Blob>()
  return {
    names: () => [...files.keys()],
    list: () =>
      Promise.resolve(
        [...files].map(([name, blob]) => ({ name, size: blob.size, at: 0 })),
      ),
    read: (name) => Promise.resolve(files.get(name) ?? null),
    write: (name, type) => {
      const parts: Uint8Array<ArrayBuffer>[] = []
      return {
        append: (bytes) => {
          if (full) {
            return Promise.reject(
              new DOMException('The quota was exceeded', 'QuotaExceededError'),
            )
          }
          parts.push(new Uint8Array(bytes))
          return Promise.resolve()
        },
        finish: () => {
          const blob = new Blob(parts, { type })
          files.set(name, blob)
          return Promise.resolve(blob.size)
        },
        abort: () => Promise.resolve(),
      }
    },
    remove: (name) => {
      files.delete(name)
      return Promise.resolve()
    },
    keepOnly: (names) => {
      for (const name of [...files.keys()]) {
        if (!names.includes(name)) {
          files.delete(name)
        }
      }
      return Promise.resolve()
    },
    clear: () => {
      files.clear()
      return Promise.resolve()
    },
  }
}

type Answer =
  | { _tag: 'Book'; bytes: Uint8Array<ArrayBuffer>; told: boolean }
  | { _tag: 'Refused'; status: number; why: string; dead: boolean }
  // A body that never ends, until the request is stopped
  | { _tag: 'Endless' }
  // A book that comes once `open` resolves
  | { _tag: 'Gated'; bytes: Uint8Array<ArrayBuffer>; open: Promise<void> }
  // An EPUB of more than 100 MB, its size not told
  | { _tag: 'Huge' }

// The Worker, by the address of each book
const workerOf = (answers: Record<string, Answer>) => {
  const asked: string[] = []
  const fetchFn = (input: RequestInfo | URL, init?: RequestInit) => {
    const route = new URL(String(input), 'https://reader-api.example')
    const url = route.searchParams.get('url') ?? ''
    asked.push(`${route.origin}${route.pathname} ${url}`)
    const answer = answers[url]
    if (answer === undefined) {
      return Promise.reject(new TypeError('Failed to fetch'))
    }
    switch (answer._tag) {
      case 'Book':
        return Promise.resolve(
          new Response(answer.bytes, {
            headers: answer.told
              ? { [SIZE_HEADER]: String(answer.bytes.length) }
              : {},
          }),
        )
      case 'Refused':
        return Promise.resolve(
          new Response(answer.why, {
            status: answer.status,
            headers: answer.dead ? { [DEAD_HEADER]: '1' } : {},
          }),
        )
      case 'Gated': {
        const { bytes, open } = answer
        return Promise.resolve(
          new Response(
            new ReadableStream<Uint8Array>({
              async pull(controller) {
                await open
                controller.enqueue(bytes)
                controller.close()
              },
            }),
            { headers: { [SIZE_HEADER]: String(bytes.length) } },
          ),
        )
      }
      case 'Huge': {
        const piece = new Uint8Array(1024 * 1024)
        let sent = 0
        return Promise.resolve(
          new Response(
            new ReadableStream<Uint8Array>({
              pull(controller) {
                if (sent > MAX_WEB_BOOK_BYTES) {
                  controller.close()
                  return
                }
                sent += piece.length
                controller.enqueue(piece)
              },
            }),
          ),
        )
      }
      case 'Endless': {
        const signal = init?.signal
        return Promise.resolve(
          new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(new Uint8Array(1000))
                signal?.addEventListener('abort', () =>
                  controller.error(new DOMException('stopped', 'AbortError')),
                )
              },
            }),
            { headers: { [SIZE_HEADER]: '5000' } },
          ),
        )
      }
    }
  }
  return { fetchFn, asked }
}

const setUp = (answers: Record<string, Answer>, full = false) => {
  const files = memoryFiles(full)
  const worker = workerOf(answers)
  let persisted = 0
  const api = browserBooks({
    files,
    worker: 'https://reader-api.example',
    fetch: worker.fetchFn,
    persist: () => {
      persisted += 1
      return Promise.resolve(true)
    },
  })
  return { api, files, asked: worker.asked, persisted: () => persisted }
}

const book = (bytes = epub()): Answer => ({ _tag: 'Book', bytes, told: true })

describe('the books of the web release', () => {
  it('takes books of the same size as the apps and the Worker', () => {
    expect(MAX_WEB_BOOK_BYTES).toBe(100 * 1024 * 1024)
    expect(MAX_WEB_BOOK_BYTES).toBe(MAX_BOOK_BYTES)
  })

  it('adds a book through the Worker, keeps it, and reads it one file at a time', async () => {
    const bytes = epub()
    const { api, asked, persisted } = setUp({ [BOOK]: book(bytes) })
    const steps: DownloadProgress[] = []
    const added = await api.addFromUrl(`  ${BOOK} `, (step) => {
      steps.push(step)
    })
    // Its download told how far it was, to its end
    expect(steps.at(-1)).toEqual({
      received: bytes.length,
      total: bytes.length,
    })
    expect(added).toEqual({
      id: 'url:fe7767be77afd8d4',
      url: BOOK,
      size: bytes.length,
    })
    expect(asked).toEqual([`https://reader-api.example/book ${BOOK}`])
    // Asked to keep the books once one is downloaded
    expect(persisted()).toBe(1)
    // A book of the library once the window gives it back
    await api.useWebBooks([added], [])
    const state = await api.library()
    expect(state.files).toEqual([
      {
        id: added.id,
        fileName: 'frankenstein.epub',
        folder: '',
        subfolder: '',
        modifiedAt: 0,
        source: 'web',
        cached: true,
        imported: false,
        size: bytes.length,
      },
    ])
    expect(state.settings.folders).toEqual([])
    expect(state.drive.available).toBe(false)
    expect(await api.entries(added.id)).toEqual([
      'mimetype',
      'META-INF/container.xml',
      'OEBPS/c1.xhtml',
    ])
    expect(
      new TextDecoder().decode(await api.entry(added.id, 'OEBPS/c1.xhtml')),
    ).toBe('<p>It was on a dreary night of November</p>')
  })

  it('refuses http and private hosts before asking the Worker', async () => {
    const { api, asked } = setUp({})
    await expect(
      api.addFromUrl('http://books.example.org/a.epub', () => undefined),
    ).rejects.toThrow('Only https addresses')
    await expect(
      api.addFromUrl('https://nas.local/a.epub', () => undefined),
    ).rejects.toThrow('of this device or its network')
    expect(asked).toEqual([])
  })

  it('says why the Worker refused an add', async () => {
    const { api, files } = setUp({
      [BOOK]: {
        _tag: 'Refused',
        status: 422,
        why: 'This address does not give an EPUB book',
        dead: true,
      },
    })
    await expect(api.addFromUrl(BOOK, () => undefined)).rejects.toThrow(
      'This address does not give an EPUB book',
    )
    expect(files.names()).toEqual([])
  })

  it('downloads a book of the library when first opened, telling its progress', async () => {
    const bytes = epub()
    const { api } = setUp({ [BOOK]: book(bytes) })
    const ref = { id: await bookIdOf(BOOK), url: BOOK, size: null }
    await api.useWebBooks([ref], [])
    expect((await api.library()).files[0]?.cached).toBe(false)
    const progress: DownloadProgress[] = []
    await api.download(ref.id, (step) => progress.push(step))
    expect(progress[0]).toEqual({ received: 0, total: bytes.length })
    expect(progress.at(-1)).toEqual({
      received: bytes.length,
      total: bytes.length,
    })
    expect((await api.library()).files[0]?.cached).toBe(true)
    // Read after, with no download
    await api.download(ref.id, () => undefined)
  })

  it('tells a dead link from a server busy', async () => {
    const gone = 'https://books.example.org/gone.epub'
    const busy = 'https://books.example.org/busy.epub'
    const { api } = setUp({
      [gone]: {
        _tag: 'Refused',
        status: 404,
        why: 'The server answered 404',
        dead: true,
      },
      [busy]: {
        _tag: 'Refused',
        status: 502,
        why: 'The server could not give the book now (503); try again later',
        dead: false,
      },
    })
    const refs = await Promise.all(
      [gone, busy].map(async (url) => ({
        id: await bookIdOf(url),
        url,
        size: null,
      })),
    )
    await api.useWebBooks(refs, [])
    await expect(api.download(refs[0]!.id, () => undefined)).rejects.toThrow(
      `${DEAD_LINK} (the server answered 404)`,
    )
    const error = await api
      .download(refs[1]!.id, () => undefined)
      .then(
        () => '',
        (e: unknown) => (e instanceof Error ? e.message : ''),
      )
    expect(error).toContain('try again later')
    expect(error.startsWith(DEAD_LINK)).toBe(false)
  })

  it('cancels a download, keeping nothing, and joins one running', async () => {
    const { api, files } = setUp({ [BOOK]: { _tag: 'Endless' } })
    const ref = { id: await bookIdOf(BOOK), url: BOOK, size: null }
    await api.useWebBooks([ref], [])
    const first = api.download(ref.id, () => undefined)
    const second = api.download(ref.id, () => undefined)
    await new Promise((resolve) => setTimeout(resolve, 10))
    await api.cancelDownload(ref.id)
    await expect(first).rejects.toThrow(DOWNLOAD_CANCELLED)
    await expect(second).rejects.toThrow(DOWNLOAD_CANCELLED)
    expect(files.names()).toEqual([])
  })

  it('cancels an add by the id of its URL, keeping nothing', async () => {
    const { api, files } = setUp({ [BOOK]: { _tag: 'Endless' } })
    const steps: DownloadProgress[] = []
    const adding = api.addFromUrl(BOOK, (step) => {
      steps.push(step)
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(steps.length).toBeGreaterThan(0)
    await api.cancelDownload(await bookIdOf(BOOK))
    await expect(adding).rejects.toThrow(DOWNLOAD_CANCELLED)
    expect(files.names()).toEqual([])
  })

  it('deletes the copy of a book no longer given, and every copy on a reset', async () => {
    const other = 'https://books.example.org/other.epub'
    const { api, files } = setUp({ [BOOK]: book(), [other]: book() })
    const a = await api.addFromUrl(BOOK, () => undefined)
    const b = await api.addFromUrl(other, () => undefined)
    await api.useWebBooks([a, b], [])
    await api.useWebBooks([b], [])
    expect(files.names()).toEqual([b.id])
    await expect(api.entries(a.id)).rejects.toThrow('not downloaded')
    await api.resetDevice()
    expect(files.names()).toEqual([])
    expect((await api.library()).files).toEqual([])
  })

  it('keeps a copy being added while the window lists the books', async () => {
    const { api, files } = setUp({ [BOOK]: book() })
    const added = await api.addFromUrl(BOOK, () => undefined)
    // A list sent before the add answered, with the address being added
    await api.useWebBooks([], [BOOK])
    expect(files.names()).toEqual([added.id])
    await api.useWebBooks([], [])
    expect(files.names()).toEqual([])
  })

  it('takes the newest of two lists sent at once', async () => {
    const { api } = setUp({})
    const refOf = async (name: string) => {
      const url = `https://books.example.org/${name}.epub`
      return { id: await bookIdOf(url), url, size: null }
    }
    const old = await refOf('old')
    const short = await refOf('new')
    // The first list is still checking its book when the second one comes
    const digest = crypto.subtle.digest.bind(crypto.subtle)
    vi.spyOn(crypto.subtle, 'digest').mockImplementation(
      async (algorithm, data) => {
        if (new TextDecoder().decode(data).includes('old')) {
          await new Promise((resolve) => setTimeout(resolve, 20))
        }
        return digest(algorithm, data)
      },
    )
    const first = api.useWebBooks([old], [])
    const second = api.useWebBooks([short], [])
    await Promise.all([first, second])
    expect((await api.library()).files.map((file) => file.id)).toEqual([
      short.id,
    ])
  })

  it('stops the download of a book listed away, keeping nothing', async () => {
    const { api, files } = setUp({ [BOOK]: { _tag: 'Endless' } })
    const listed = { id: await bookIdOf(BOOK), url: BOOK, size: null }
    await api.useWebBooks([listed], [])
    const downloading = api.download(listed.id, () => undefined)
    await new Promise((resolve) => setTimeout(resolve, 10))
    await api.useWebBooks([], [])
    await expect(downloading).rejects.toThrow(DOWNLOAD_CANCELLED)
    expect(files.names()).toEqual([])
  })

  it('keeps a book being added while a list without it comes', async () => {
    let open: () => void = () => undefined
    const bytes = epub()
    const { api, files } = setUp({
      [BOOK]: {
        _tag: 'Gated',
        bytes,
        open: new Promise((resolve) => {
          open = resolve
        }),
      },
    })
    const adding = api.addFromUrl(BOOK, () => undefined)
    await new Promise((resolve) => setTimeout(resolve, 10))
    // The window lists before the add answered, without its address
    await api.useWebBooks([], [])
    open()
    const added = await adding
    expect(added.size).toBe(bytes.length)
    expect(files.names()).toEqual([added.id])
  })

  it('checks a book against the size told now, not the one synced', async () => {
    // Added elsewhere when it was larger; its server tells no size now
    const bytes = epub()
    const { api } = setUp({ [BOOK]: { _tag: 'Book', bytes, told: false } })
    const listed = { id: await bookIdOf(BOOK), url: BOOK, size: 10_000_000 }
    await api.useWebBooks([listed], [])
    const progress: DownloadProgress[] = []
    await api.download(listed.id, (step) => progress.push(step))
    expect(progress[0]).toEqual({ received: 0, total: 10_000_000 })
    expect(progress.at(-1)).toEqual({
      received: bytes.length,
      total: bytes.length,
    })
  })

  it('says the storage of the browser is full', async () => {
    const { api } = setUp({ [BOOK]: book() }, true)
    await expect(api.addFromUrl(BOOK, () => undefined)).rejects.toThrow(
      'The storage of this browser is full',
    )
  })

  it('says a book over 100 MB is too big, its size told or not', async () => {
    const { api, files } = setUp({ [BOOK]: { _tag: 'Huge' } })
    await expect(api.addFromUrl(BOOK, () => undefined)).rejects.toThrow(
      'too big',
    )
    expect(files.names()).toEqual([])
  })

  it('takes only books named by their URL', async () => {
    const { api } = setUp({})
    await api.useWebBooks(
      [
        { id: 'url:0000000000000000', url: BOOK, size: null },
        {
          id: await bookIdOf('http://books.example.org/x.epub'),
          url: 'http://books.example.org/x.epub',
          size: null,
        },
      ],
      [],
    )
    expect((await api.library()).files).toEqual([])
  })

  it('offers no library folder, Drive, Trash or path', async () => {
    const { api } = setUp({})
    for (const asked of [
      api.add(),
      api.addFolder(),
      api.connectDrive(),
      api.moveToDrive('drive:x'),
      api.trash('url:x'),
      api.path('url:x'),
    ]) {
      await expect(asked).rejects.toThrow()
    }
  })
})

describe('the zip of a book in the browser', () => {
  it('lists its files and reads one, stored or compressed', async () => {
    const zip = await openZip(new Blob([epub()]))
    expect(zip.names).toEqual([
      'mimetype',
      'META-INF/container.xml',
      'OEBPS/c1.xhtml',
    ])
    expect(new TextDecoder().decode(await zip.read('mimetype'))).toBe(
      'application/epub+zip',
    )
    expect(
      new TextDecoder().decode(await zip.read('META-INF/container.xml')),
    ).toBe('<container/>')
    await expect(zip.read('nope')).rejects.toThrow('no file nope')
  })

  it('refuses a file that says it is too big, or a directory cut short', async () => {
    const bytes = epub()
    const view = new DataView(bytes.buffer)
    // The uncompressed size of the first file in the central directory
    let at = bytes.length - 22
    while (view.getUint32(at, true) !== 0x06054b50) {
      at -= 1
    }
    const directory = view.getUint32(at + 16, true)
    const huge = new Uint8Array(bytes)
    new DataView(huge.buffer).setUint32(directory + 24, 0xffffffff, true)
    await expect(
      (await openZip(new Blob([huge]))).read('mimetype'),
    ).rejects.toThrow('too big')
    // A name longer than the directory holds
    const cut = new Uint8Array(bytes)
    new DataView(cut.buffer).setUint16(directory + 28, 0xffff, true)
    await expect(openZip(new Blob([cut]))).rejects.toThrow('not a zip')
  })

  it('refuses an entry whose data is far larger than it says it holds', async () => {
    // Deflated zeros that inflate to far more than the 10 bytes declared
    const bomb = zipSync({
      'big.xhtml': [new Uint8Array(4 * 1024 * 1024), { level: 9 }],
    })
    const view = new DataView(bomb.buffer)
    let at = bomb.length - 22
    while (view.getUint32(at, true) !== 0x06054b50) {
      at -= 1
    }
    const directory = view.getUint32(at + 16, true)
    view.setUint32(directory + 24, 10, true)
    const zip = await openZip(new Blob([bomb]))
    await expect(zip.read('big.xhtml')).rejects.toThrow('cannot be read')
  })

  it('stops inflating an entry as soon as it passes the size it says', async () => {
    // 64 MB of zeros that say they are 1 MB: refused once past 1 MB, long
    // before the whole stream is inflated
    const bomb = zipSync({
      'big.xhtml': [new Uint8Array(64 * 1024 * 1024), { level: 9 }],
    })
    const view = new DataView(bomb.buffer)
    let at = bomb.length - 22
    while (view.getUint32(at, true) !== 0x06054b50) {
      at -= 1
    }
    const directory = view.getUint32(at + 16, true)
    view.setUint32(directory + 24, 1024 * 1024, true)
    const zip = await openZip(new Blob([bomb]))
    await expect(zip.read('big.xhtml')).rejects.toThrow('cannot be read')
  })

  it('refuses a deflated entry that ends short of the size it says', async () => {
    const short = zipSync({ 'c.xhtml': [new Uint8Array(1000), { level: 9 }] })
    const view = new DataView(short.buffer)
    let at = short.length - 22
    while (view.getUint32(at, true) !== 0x06054b50) {
      at -= 1
    }
    const directory = view.getUint32(at + 16, true)
    view.setUint32(directory + 24, 2000, true)
    await expect(
      (await openZip(new Blob([short]))).read('c.xhtml'),
    ).rejects.toThrow('cannot be read')
  })

  it('refuses a file that is not a zip', async () => {
    await expect(openZip(new Blob(['<html></html>']))).rejects.toThrow(
      'not a zip',
    )
  })
})
