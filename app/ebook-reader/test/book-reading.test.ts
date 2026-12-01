/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { strToU8, unzipSync, zipSync } from 'fflate'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { chapterContent, openEpub, sourceOf } from '../src/renderer/epub/epub'
import { type DownloadProgress } from '../src/shared/api'

// The window reads a book through the commands of the app, a file at a
// time, and hears how far a download is on a channel

const invoke = vi.fn()

// A channel of Tauri: the app sends on it, the window hears `onmessage`
class FakeChannel<T> {
  onmessage: (message: T) => void = () => undefined
}

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invoke(...args) as unknown,
  Channel: FakeChannel,
}))

const { books } = await import('../src/renderer/books')

const page = (body: string) =>
  `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body>${body}</body></html>`

// A book of three chapters, the first with an image
const BOOK = zipSync({
  mimetype: strToU8('application/epub+zip'),
  'META-INF/container.xml': strToU8(
    `<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf"/></rootfiles></container>`,
  ),
  'content.opf': strToU8(`<package xmlns="http://www.idpf.org/2007/opf">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Three</dc:title></metadata>
  <manifest>
    <item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/>
    <item id="c3" href="c3.xhtml" media-type="application/xhtml+xml"/>
    <item id="img" href="big.png" media-type="image/png"/>
  </manifest>
  <spine><itemref idref="c1"/><itemref idref="c2"/><itemref idref="c3"/></spine>
</package>`),
  'c1.xhtml': strToU8(page('<p>One.</p><img src="big.png"/>')),
  'c2.xhtml': strToU8(page('<p>Two.</p>')),
  'c3.xhtml': strToU8(page('<p>Three.</p>')),
  'big.png': new Uint8Array(1000),
})

// The app: the names of the files of a book, and one file
const FILES = unzipSync(BOOK)
const app = (command: string, args: Record<string, unknown>) => {
  switch (command) {
    case 'book_entries':
      return Promise.resolve(Object.keys(FILES))
    case 'book_entry': {
      const bytes = FILES[args.name as string]
      return bytes === undefined
        ? Promise.reject(new Error('The book has no file'))
        : Promise.resolve(bytes.slice().buffer)
    }
    default:
      return Promise.reject(new Error(`no ${command}`))
  }
}

// The files of the book the window asked for, in order
const asked = () =>
  invoke.mock.calls
    .filter(([command]) => command === 'book_entry')
    .map(([, args]) => (args as { id: string; name: string }).name)

describe('a book read through the app', () => {
  beforeEach(() => {
    invoke.mockReset()
    invoke.mockImplementation(app)
  })

  it('opens it and reads two chapters, never the whole book', async () => {
    const source = await sourceOf(books, 'a')
    const epub = await openEpub(source)
    expect(epub.title).toBe('Three')
    const one = await chapterContent(epub, 0, source.read, () => 'blob:image')
    const two = await chapterContent(epub, 1, source.read, () => 'blob:never')
    expect(one.html).toContain('One.')
    expect(one.images).toEqual(['blob:image'])
    expect(two.html).toContain('Two.')
    // The package, then each chapter with its image when shown: the third
    // chapter was never read
    expect(asked()).toEqual([
      'META-INF/container.xml',
      'content.opf',
      'c1.xhtml',
      'big.png',
      'c2.xhtml',
    ])
    expect(
      invoke.mock.calls.every(
        ([, args]) => (args as { id: string }).id === 'a',
      ),
    ).toBe(true)
  })
})

describe('the download of a book', () => {
  beforeEach(() => {
    invoke.mockReset()
  })

  it('tells how far it is as the app sends it, then ends', async () => {
    invoke.mockImplementation(
      (
        command: string,
        args: { onProgress: FakeChannel<DownloadProgress> },
      ) => {
        expect(command).toBe('download_book')
        args.onProgress.onmessage({ received: 0, total: 10 })
        args.onProgress.onmessage({ received: 10, total: 10 })
        return Promise.resolve()
      },
    )
    const heard: DownloadProgress[] = []
    await books.download('drive:a', (progress) => heard.push(progress))
    expect(heard).toEqual([
      { received: 0, total: 10 },
      { received: 10, total: 10 },
    ])
    expect(invoke.mock.calls[0]?.[1]).toMatchObject({ id: 'drive:a' })
  })

  it('asks the app to cancel it', async () => {
    invoke.mockResolvedValue(undefined)
    await books.cancelDownload('drive:a')
    expect(invoke.mock.calls).toEqual([['cancel_download', { id: 'drive:a' }]])
  })
})
