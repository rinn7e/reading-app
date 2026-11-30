/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { unzipSync } from 'fflate'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { zipEpubFolder } from '../src/main/books'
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
