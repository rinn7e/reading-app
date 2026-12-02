// @vitest-environment node
// (the File of jsdom cannot be read)
/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { type LibraryState } from '../src/shared/api'

const invoke = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invoke(...args) as unknown,
}))

const { books } = await import('../src/renderer/books')

const stateWith = (count: number): LibraryState => ({
  settings: { folders: ['/books'], addTo: '/books', addToDrive: true },
  files: Array.from({ length: count }, (_, n) => ({
    id: String(n),
    fileName: `${n}.epub`,
    folder: '/books',
    subfolder: '',
    modifiedAt: 0,
    source: 'local' as const,
    cached: true,
    imported: false,
    size: null,
  })),
  browser: null,
  drive: {
    available: false,
    connected: false,
    canImport: false,
    error: null,
  },
})

// The name of each book the app was asked to write, in order
const added = () =>
  invoke.mock.calls
    .filter(([command]) => command === 'add_book_file')
    .map(
      ([, , options]) =>
        (options as { headers: Record<string, string> }).headers['x-file-name'],
    )

const file = (name: string, text = 'bytes') => new File([text], name)

describe('books dropped on the window', () => {
  beforeEach(() => {
    let count = 0
    invoke.mockReset()
    invoke.mockImplementation((command: string) =>
      Promise.resolve(stateWith(command === 'add_book_file' ? ++count : count)),
    )
  })

  it('sends only the books of a drop, by their encoded names', async () => {
    const state = await books.addFiles([
      file('notes.txt'),
      file('Été 1.epub'),
      file('B.EPUB'),
    ])
    expect(added()).toEqual([encodeURIComponent('Été 1.epub'), 'B.EPUB'])
    expect(state.files).toHaveLength(2)
  })

  it('leaves out a file it cannot read or that is empty, and answers the books written', async () => {
    const folder = file('Folder.epub')
    vi.spyOn(folder, 'arrayBuffer').mockRejectedValue(new Error('a folder'))
    const state = await books.addFiles([
      folder,
      file('Empty.epub', ''),
      file('book.epub'),
    ])
    expect(added()).toEqual(['book.epub'])
    expect(state.files).toHaveLength(1)
  })

  it('answers the library as it is with nothing to add', async () => {
    const state = await books.addFiles([file('notes.txt')])
    expect(added()).toEqual([])
    expect(state.files).toHaveLength(0)
  })

  it('scans the library once a drop, through the books it writes', async () => {
    await books.addFiles([file('a.epub'), file('b.epub')])
    expect(invoke.mock.calls.map(([command]) => command)).toEqual([
      'add_book_file',
      'add_book_file',
    ])
  })
})

describe('the place for new books', () => {
  beforeEach(() => {
    invoke.mockReset()
    invoke.mockResolvedValue(stateWith(0))
  })

  it('asks the app for a folder or for Google Drive', async () => {
    await books.setAddTo('/books')
    await books.setAddToDrive()
    expect(invoke.mock.calls).toEqual([
      ['set_add_to', { folder: '/books' }],
      ['set_add_to_drive', undefined],
    ])
  })
})
