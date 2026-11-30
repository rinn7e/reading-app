/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { app } from 'electron'
import { zipSync } from 'fflate'
import { randomUUID } from 'node:crypto'
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { basename, join, relative, sep } from 'node:path'

import { type AddedFile, isBookId } from '../shared/api'

// The files of the books, copied into the folder of the app (`books/` of
// its data folder) so the original can move or go: each one named by an id
// made here

const booksFolder = () => join(app.getPath('userData'), 'books')

const pathOf = (id: string): string => {
  if (!isBookId(id)) {
    throw new Error(`not a book id: ${String(id)}`)
  }
  return join(booksFolder(), `${id}.epub`)
}

// Every file under a folder, by its path inside it (with `/`)
const filesUnder = async (
  folder: string,
): Promise<Record<string, Uint8Array>> => {
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  })
  const files: Record<string, Uint8Array> = {}
  for (const entry of entries) {
    if (entry.isFile()) {
      const path = join(entry.parentPath, entry.name)
      files[relative(folder, path).split(sep).join('/')] = new Uint8Array(
        await readFile(path),
      )
    }
  }
  return files
}

// An EPUB kept as a folder (as Apple Books keeps the books added to it) made
// one file again: a zip whose `mimetype` comes first and is not compressed,
// as the format asks
export const zipEpubFolder = async (folder: string): Promise<Uint8Array> => {
  const { mimetype, ...rest } = await filesUnder(folder)
  if (rest['META-INF/container.xml'] === undefined) {
    throw new Error(`${basename(folder)} is not an EPUB book`)
  }
  return zipSync({
    ...(mimetype === undefined ? {} : { mimetype: [mimetype, { level: 0 }] }),
    ...rest,
  })
}

// Copies the EPUB books given (files, or folders as Apple Books keeps them),
// skipping the others
export const addBookFiles = async (paths: string[]): Promise<AddedFile[]> => {
  await mkdir(booksFolder(), { recursive: true })
  const epubs = paths.filter((path) => path.toLowerCase().endsWith('.epub'))
  const added: AddedFile[] = []
  for (const path of epubs) {
    const id = randomUUID()
    if ((await stat(path)).isDirectory()) {
      await writeFile(pathOf(id), await zipEpubFolder(path))
    } else {
      await copyFile(path, pathOf(id))
    }
    added.push({ id, fileName: basename(path) })
  }
  return added
}

export const readBookFile = async (id: string): Promise<Uint8Array> =>
  new Uint8Array(await readFile(pathOf(id)))

export const removeBookFile = async (id: string): Promise<void> =>
  rm(pathOf(id), { force: true })
