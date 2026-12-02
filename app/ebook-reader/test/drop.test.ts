// @vitest-environment node
// (the File of jsdom cannot be read)
/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { unzipSync } from 'fflate'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { addDropped, readDropped } from '../src/renderer/drop'
import { type LibraryState } from '../src/shared/api'

// What a drop gives the page: entries of files and folders, which a folder
// reads in batches, as WebKit and Chromium do
const fileEntry = (name: string, bytes: Uint8Array | null) =>
  ({
    isFile: true,
    isDirectory: false,
    name,
    file: (success: (file: File) => void, failure: (error: Error) => void) => {
      if (bytes === null) {
        failure(new Error('gone'))
      } else {
        success(new File([new Uint8Array(bytes)], name))
      }
    },
  }) as unknown as FileSystemEntry

const folderEntry = (name: string, children: FileSystemEntry[]) =>
  ({
    isFile: false,
    isDirectory: true,
    name,
    createReader: () => {
      // Two batches, then none, as a reader of the system answers
      const batches = [children.slice(0, 2), children.slice(2), []]
      return {
        readEntries: (success: (entries: FileSystemEntry[]) => void) => {
          success(batches.shift() ?? [])
        },
      }
    },
  }) as unknown as FileSystemEntry

// A folder of entries from a path inside it to its bytes
const treeOf = (name: string, files: Record<string, Uint8Array>) => {
  const build = (prefix: string, folder: string): FileSystemEntry => {
    const names = new Set(
      Object.keys(files)
        .filter((path) => path.startsWith(prefix))
        .map((path) => path.slice(prefix.length).split('/')[0] ?? ''),
    )
    return folderEntry(
      folder,
      [...names].map((child) => {
        const path = `${prefix}${child}`
        const bytes = files[path]
        return bytes === undefined
          ? build(`${path}/`, child)
          : fileEntry(child, bytes)
      }),
    )
  }
  return build('', name)
}

const SAMPLE = unzipSync(
  new Uint8Array(
    readFileSync(join(import.meta.dirname, 'fixture/sample-book.epub')),
  ),
)

const file = (name: string) => new File([new TextEncoder().encode(name)], name)

const text = (s: string) => new TextEncoder().encode(s)

describe('books dropped on the window', () => {
  it('zips a book kept as a folder into one EPUB, mimetype first and stored', async () => {
    const { files, failed } = await readDropped([
      treeOf('Folder Book.epub', SAMPLE),
    ])
    expect(failed).toEqual([])
    expect(files.map((file) => file.name)).toEqual(['Folder Book.epub'])
    const bytes = new Uint8Array(await files[0]!.arrayBuffer())
    // The first local header holds `mimetype`, stored, with no extra field
    expect(new TextDecoder().decode(bytes.slice(30, 58))).toBe(
      'mimetypeapplication/epub+zip',
    )
    expect(bytes[8]).toBe(0)
    // The same files as the book it was unzipped from
    expect(unzipSync(bytes)).toEqual(SAMPLE)
  })

  it('keeps book files, leaves other files out and names what it could not read', async () => {
    const { files, failed } = await readDropped([
      fileEntry('notes.txt', text('notes')),
      fileEntry('.epub', text('no name')),
      fileEntry('book.epub', text('book')),
      fileEntry('Gone.epub', null),
      fileEntry('Empty.epub', new Uint8Array()),
      treeOf('Broken.epub', { mimetype: text('application/epub+zip') }),
      treeOf('Photos', { 'a.epub': text('nested') }),
      fileEntry('Keeper.mobi', text('kindle')),
      fileEntry('Keeper.azw3', text('kf8')),
      // A Kindle book is a file, never a folder
      treeOf('Folder.mobi', { 'a.html': text('x') }),
    ])
    expect(files.map((file) => file.name)).toEqual([
      'book.epub',
      'Keeper.mobi',
      'Keeper.azw3',
    ])
    expect(failed).toEqual(['Gone.epub', 'Empty.epub', 'Broken.epub'])
  })

  it('adds a drop one by one, past a book that cannot be written', async () => {
    const stateOf = (names: string[]): LibraryState => ({
      settings: { folders: ['/b'], addTo: '/b', addToDrive: true },
      files: names.map((name) => ({
        id: name,
        fileName: name,
        folder: '/b',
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
    const written: string[] = []
    const books = {
      addFiles: ([file]: File[]) =>
        file?.name === 'full.epub'
          ? Promise.reject(new Error('disk full'))
          : Promise.resolve(stateOf([...written, file?.name ?? ''])).then(
              (state) => {
                written.push(file?.name ?? '')
                return state
              },
            ),
      library: () => Promise.resolve(stateOf(written)),
    }
    const { state, failed } = await addDropped(
      books,
      [file('a.epub'), file('full.epub'), file('b.epub')],
      ['Gone.epub'],
    )
    expect(state.files.map((f) => f.fileName)).toEqual(['a.epub', 'b.epub'])
    expect(failed).toEqual(['Gone.epub', 'full.epub'])
    // Nothing written: the library as it is
    const none = await addDropped(books, [], [])
    expect(none.state.files).toHaveLength(2)
  })
})
