/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { unzipSync } from 'fflate'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  copyInto,
  decodeSettings,
  idOf,
  scanFolder,
  scanLibrary,
  withFolder,
  withoutFolder,
  zipEpubFolder,
} from '../src/main/library'
import { openEpub } from '../src/renderer/epub/epub'

const folders: string[] = []

// Writes the files of a book out as a folder, as Apple Books keeps it
const bookFolder = async (files: Record<string, Uint8Array>) => {
  const folder = await mkdtemp(join(tmpdir(), 'book-'))
  folders.push(folder)
  for (const [path, bytes] of Object.entries(files)) {
    await mkdir(dirname(join(folder, path)), { recursive: true })
    await writeFile(join(folder, path), bytes)
  }
  return folder
}

afterEach(async () => {
  await Promise.all(folders.map((f) => rm(f, { recursive: true, force: true })))
  folders.length = 0
})

describe('a book kept as a folder', () => {
  it('becomes one EPUB file again, its mimetype first and stored', async () => {
    const sample = unzipSync(
      new Uint8Array(
        await readFile(join(import.meta.dirname, 'fixture/sample-book.epub')),
      ),
    )
    const zipped = await zipEpubFolder(await bookFolder(sample))
    expect(Object.keys(unzipSync(zipped))[0]).toBe('mimetype')
    // Stored, not compressed: its name, then the plain text of the type
    expect(new TextDecoder().decode(zipped.slice(30, 58))).toBe(
      'mimetypeapplication/epub+zip',
    )
    expect(openEpub(zipped).title).toBe('The Sample Book')
  })

  it('is refused when it is not a book', async () => {
    const folder = await bookFolder({ 'a.txt': new TextEncoder().encode('hi') })
    await expect(zipEpubFolder(folder)).rejects.toThrow('is not an EPUB book')
  })
})

const sampleBytes = () =>
  readFile(join(import.meta.dirname, 'fixture/sample-book.epub'))

describe('a library folder', () => {
  it('holds the books in it and in its subfolders, files and folders alike', async () => {
    const sample = new Uint8Array(await sampleBytes())
    const folder = await bookFolder({
      'a.epub': sample,
      'Fiction/b.EPUB': sample,
      'notes.txt': new TextEncoder().encode('not a book'),
      '.hidden/c.epub': sample,
      // A book kept as a folder, as Apple Books keeps them: not looked into
      'Apple.epub/META-INF/container.xml': new TextEncoder().encode('<x/>'),
      'Apple.epub/OEBPS/inner.epub': sample,
    })
    const found = (await scanFolder(folder)).map((path) =>
      path.slice(folder.length + 1),
    )
    expect(found.sort()).toEqual(['Apple.epub', 'Fiction/b.EPUB', 'a.epub'])
  })

  it('names each book by an id of its path, the same on every scan', async () => {
    const folder = await bookFolder({
      'a.epub': new Uint8Array(await sampleBytes()),
    })
    const settings = { folders: [folder, folder], addTo: folder }
    const [first] = await scanLibrary(settings)
    const again = await scanLibrary(settings)
    // A folder listed twice counts its books once
    expect(again).toHaveLength(1)
    expect(again[0]?.id).toBe(first?.id)
    expect(first?.id).toBe(idOf(join(folder, 'a.epub')))
    expect(first?.id).toMatch(/^[0-9a-f]{32}$/)
  })

  it('takes copies of the books added, never over a file there', async () => {
    const from = await bookFolder({
      'Book.epub': new Uint8Array(await sampleBytes()),
    })
    const into = await bookFolder({ 'Book.epub': new Uint8Array([1]) })
    await copyInto(into, [join(from, 'Book.epub'), join(from, 'notes.txt')])
    expect((await readdir(into)).sort()).toEqual(['Book 2.epub', 'Book.epub'])
  })
})

describe('the library folders kept', () => {
  it('start as ~/Books, which takes the new books', () => {
    expect(decodeSettings(null, '/Users/me')).toEqual({
      folders: ['/Users/me/Books'],
      addTo: '/Users/me/Books',
    })
    expect(decodeSettings('not json', '/Users/me').folders).toEqual([
      '/Users/me/Books',
    ])
  })

  it('add and remove a folder, the new books going to another one left', () => {
    const start = { folders: ['/a'], addTo: '/a' }
    const both = withFolder(start, '/b')
    expect(both).toEqual({ folders: ['/a', '/b'], addTo: '/a' })
    expect(withFolder(both, '/b')).toBe(both)
    expect(withoutFolder(both, '/a')).toEqual({ folders: ['/b'], addTo: '/b' })
    expect(withoutFolder(start, '/a')).toEqual({ folders: [], addTo: '' })
  })
})
