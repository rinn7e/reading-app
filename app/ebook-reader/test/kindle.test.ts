/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
// @vitest-environment node
// The Blobs and streams of Node, as a browser has them, and the DOM of jsdom,
// which the converter and the search read markup with
import { JSDOM } from 'jsdom'
import { readFileSync } from 'node:fs'
import { CONVERTER_VERSION } from 'reader-ui/mobi/convert'
import { KINDLE_DRM } from 'reader-ui/mobi/mobi'
import { type FileStore } from 'reader-ui/web/files'
import { beforeAll, describe, expect, it } from 'vitest'

import { browserBooks } from '../src/renderer/browser/books'
import { searchChapters } from '../src/renderer/browser/search'
import { openZip } from '../src/renderer/browser/zip'
import { openEpub } from '../src/renderer/epub/epub'
import { convertingReads, isBookName } from '../src/renderer/kindle'
import { NOT_CONVERTED } from '../src/shared/api'
import { zipSource } from './book-source'

beforeAll(() => {
  const { window } = new JSDOM()
  Object.assign(globalThis, {
    DOMParser: window.DOMParser,
    Node: window.Node,
    Element: window.Element,
  })
})

const kindle = (name: string): Uint8Array<ArrayBuffer> =>
  new Uint8Array(
    readFileSync(
      `${__dirname}/../../../package/reader-ui/test/fixture/kindle/${name}`,
    ),
  )

// The encryption of the first record set, as a Kindle purchase sets it
const encrypted = (bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> => {
  const out = bytes.slice()
  const view = new DataView(out.buffer)
  view.setUint16(view.getUint32(78) + 12, 2)
  return out
}

describe('the name of a book', () => {
  it('is an EPUB or a Kindle book', () => {
    for (const name of ['a.epub', 'B.MOBI', 'c.azw3']) {
      expect(isBookName(name)).toBe(true)
    }
    for (const name of ['a.azw', 'notes.txt', '.mobi', 'mobi']) {
      expect(isBookName(name)).toBe(false)
    }
  })
})

// The app of a test: a Kindle book reads as `NOT_CONVERTED` until the EPUB
// converted from it is kept, then reads from that EPUB
const appOf = (original: Uint8Array) => {
  let kept: Uint8Array | null = null
  const calls: string[] = []
  const notConverted = () =>
    Promise.reject(new Error(`${NOT_CONVERTED} (asked again)`))
  const source = () => (kept === null ? null : zipSource(kept))
  return {
    calls,
    kept: () => kept,
    reads: {
      entries: (id: string) => {
        calls.push(`entries ${id}`)
        const zip = source()
        return zip === null ? notConverted() : Promise.resolve(zip.names)
      },
      entry: (id: string, name: string) => {
        calls.push(`entry ${id} ${name}`)
        const zip = source()
        return zip === null ? notConverted() : zip.read(name)
      },
      search: () => Promise.resolve([]),
    },
    app: {
      original: (id: string) => {
        calls.push(`original ${id}`)
        return Promise.resolve(original)
      },
      keep: (id: string, epub: Uint8Array) => {
        calls.push(`keep ${id}`)
        kept = epub
        return Promise.resolve()
      },
    },
  }
}

describe('convertingReads', () => {
  it('converts a Kindle book once, then reads it as an EPUB', async () => {
    const fake = appOf(kindle('keeper-mobi6.mobi'))
    const reads = convertingReads(fake.reads, fake.app)
    // Read at the same time by a scan and an opening: converted once
    const [first, second] = await Promise.all([
      reads.entries('a'),
      reads.entries('a'),
    ])
    expect(first).toEqual(second)
    expect(fake.calls.filter((call) => call.startsWith('keep'))).toEqual([
      'keep a',
    ])
    expect(fake.kept()).toEqual(kindle('keeper-mobi6.epub'))
    // The rest of the window reads it as any EPUB
    const epub = await openEpub({
      names: first,
      read: (path) => reads.entry('a', path),
    })
    expect(epub.title).toBe('The Keeper of the Light')
    expect(epub.author).toBe('Ada Tester')
    expect(epub.chapters).toHaveLength(4)
    expect(
      epub.toc.map((entry) => [
        entry.label,
        entry.path,
        entry.children.map((child) => child.label),
      ]),
    ).toEqual([
      ['The Harbour', 'OEBPS/text/part0000.xhtml', ['The Tide Table']],
      ['The Storm', 'OEBPS/text/part0001.xhtml', []],
      ['The Letter', 'OEBPS/text/part0002.xhtml', []],
      // The last file, which the contents skip, added by the app
      ['Untitled section', 'OEBPS/text/part0003.xhtml', []],
    ])
  })

  it('never keeps a book with DRM, and says why', async () => {
    const fake = appOf(encrypted(kindle('keeper-kf8.azw3')))
    const reads = convertingReads(fake.reads, fake.app)
    await expect(reads.entries('a')).rejects.toThrow(KINDLE_DRM)
    expect(fake.kept()).toBeNull()
  })

  it('passes any other error on, with no conversion', async () => {
    const fake = appOf(kindle('keeper-mobi6.mobi'))
    const reads = convertingReads(
      {
        ...fake.reads,
        entries: () => Promise.reject(new Error(KINDLE_DRM)),
      },
      fake.app,
    )
    await expect(reads.entries('a')).rejects.toThrow(KINDLE_DRM)
    expect(fake.calls).toEqual([])
  })
})

// The storage of the browser, in memory
const memoryFiles = (): FileStore & { names: () => string[] } => {
  const files = new Map<string, Blob>()
  return {
    names: () => [...files.keys()].sort(),
    list: () =>
      Promise.resolve(
        [...files].map(([name, blob]) => ({ name, size: blob.size, at: 0 })),
      ),
    read: (name) => Promise.resolve(files.get(name) ?? null),
    write: (name) => {
      const parts: Uint8Array<ArrayBuffer>[] = []
      return {
        append: (bytes) => {
          parts.push(new Uint8Array(bytes))
          return Promise.resolve()
        },
        finish: () => {
          const blob = new Blob(parts)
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

const BOOK = 'https://books.example.org/keeper.azw3'

// The web release, its Worker giving the bytes of the books it is asked
const webRelease = (books: Record<string, Uint8Array<ArrayBuffer>>) => {
  const files = memoryFiles()
  const api = browserBooks({
    files,
    worker: 'https://reader-api.example',
    fetch: (input) => {
      const url = new URL(String(input)).searchParams.get('url') ?? ''
      const bytes = books[url]
      return Promise.resolve(
        bytes === undefined
          ? new Response('gone', { status: 404 })
          : new Response(bytes),
      )
    },
    persist: () => Promise.resolve(true),
  })
  return { api, files }
}

describe('a Kindle book in the web release', () => {
  it('is converted once into the storage of the browser and read and searched as an EPUB', async () => {
    const { api, files } = webRelease({ [BOOK]: kindle('keeper-kf8.azw3') })
    const added = await api.addFromUrl(BOOK, () => undefined)
    await api.useWebBooks([added], [])
    const names = await api.entries(added.id)
    expect(names).toContain('OEBPS/text/part0000.xhtml')
    const converted = `${added.id}#epub-${CONVERTER_VERSION}`
    expect(files.names()).toEqual([added.id, converted].sort())
    // The same bytes as the apps keep
    const kept = await files.read(converted)
    expect(
      new Uint8Array((await kept?.arrayBuffer()) ?? new ArrayBuffer(0)),
    ).toEqual(kindle('keeper-kf8.epub'))
    const epub = await openEpub({
      names,
      read: (path) => api.entry(added.id, path),
    })
    expect(epub.title).toBe('The Keeper of the Light')
    const found = await searchChapters(
      await openZip(kept ?? new Blob()),
      epub.chapters,
      ['northern', 'road'],
    )
    expect(found.map((each) => each.chapter)).toEqual([2])
    // Its copy stays with the book, and goes with it
    await api.useWebBooks([added], [])
    expect(files.names()).toEqual([added.id, converted].sort())
    await api.useWebBooks([], [])
    expect(files.names()).toEqual([])
  })

  it('with DRM is kept as it is, never converted, and reads as locked', async () => {
    const { api, files } = webRelease({
      [BOOK]: encrypted(kindle('keeper-kf8.azw3')),
    })
    const added = await api.addFromUrl(BOOK, () => undefined)
    await api.useWebBooks([added], [])
    await expect(api.entries(added.id)).rejects.toThrow(KINDLE_DRM)
    expect(files.names()).toEqual([added.id])
  })
})
