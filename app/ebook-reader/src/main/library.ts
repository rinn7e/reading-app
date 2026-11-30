/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { zipSync } from 'fflate'
import { createHash } from 'node:crypto'
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  stat,
  writeFile,
} from 'node:fs/promises'
import { basename, extname, join, relative, resolve, sep } from 'node:path'

import { type LibraryFile, type LibrarySettings } from '../shared/api'

// The library: folders the user picks, like the library folders of a game
// store, whose EPUB books are read where they are. One of them takes the
// books added with the + (`addTo`). The folders are kept in `library.json`
// of the data folder of the app. A book is named by an id made from its
// path, and the window only ever names that id: the main process keeps the
// path of each id from the last scan, so the window cannot read anything
// else

const isEpub = (name: string) => extname(name).toLowerCase() === '.epub'

// The id of a book: the start of the SHA-256 of its full path, the same on
// every scan, so the place reached in it is found again
export const idOf = (path: string): string =>
  createHash('sha256').update(resolve(path)).digest('hex').slice(0, 32)

export const isLibraryId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)

// Every book under a folder, files and folders named `*.epub` (as Apple
// Books keeps them), into its subfolders but not into a book. A folder that
// cannot be read (gone, or not allowed) has none
export const scanFolder = async (folder: string): Promise<string[]> => {
  let entries
  try {
    entries = await readdir(folder, { withFileTypes: true })
  } catch {
    return []
  }
  const books: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) {
      continue
    }
    const path = join(folder, entry.name)
    if (isEpub(entry.name) && (entry.isFile() || entry.isDirectory())) {
      books.push(path)
    } else if (entry.isDirectory()) {
      books.push(...(await scanFolder(path)))
    }
  }
  return books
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
// one file: a zip whose `mimetype` comes first and is not compressed, as the
// format asks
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

// The bytes of a book, file or folder
export const readBook = async (path: string): Promise<Uint8Array> =>
  (await stat(path)).isDirectory()
    ? zipEpubFolder(path)
    : new Uint8Array(await readFile(path))

// A name in a folder that no file has yet: `book.epub`, then `book 2.epub`
const freeName = async (folder: string, name: string): Promise<string> => {
  const stem = name.slice(0, name.length - extname(name).length)
  for (let n = 1; ; n++) {
    const candidate = join(folder, n === 1 ? name : `${stem} ${n}.epub`)
    try {
      await stat(candidate)
    } catch {
      return candidate
    }
  }
}

// Copies books into a library folder, never over a file there; a book kept
// as a folder becomes one file
export const copyInto = async (
  folder: string,
  paths: string[],
): Promise<string[]> => {
  await mkdir(folder, { recursive: true })
  const copied: string[] = []
  for (const path of paths.filter((p) => isEpub(p))) {
    const target = await freeName(folder, basename(path))
    if ((await stat(path)).isDirectory()) {
      await writeFile(target, await zipEpubFolder(path))
    } else {
      await copyFile(path, target)
    }
    copied.push(target)
  }
  return copied
}

// --- The settings, kept in `library.json`

export const defaultSettings = (home: string): LibrarySettings => {
  const books = join(home, 'Books')
  return { folders: [books], addTo: books }
}

// The settings kept, or the defaults; a broken file falls back too
export const decodeSettings = (
  raw: string | null,
  home: string,
): LibrarySettings => {
  if (raw === null) {
    return defaultSettings(home)
  }
  try {
    const value: unknown = JSON.parse(raw)
    if (
      typeof value === 'object' &&
      value !== null &&
      'folders' in value &&
      Array.isArray(value.folders) &&
      value.folders.every((f: unknown) => typeof f === 'string') &&
      'addTo' in value &&
      typeof value.addTo === 'string'
    ) {
      const folders = value.folders as string[]
      return {
        folders,
        addTo: folders.includes(value.addTo) ? value.addTo : (folders[0] ?? ''),
      }
    }
  } catch {
    // Falls back below
  }
  return defaultSettings(home)
}

export const withFolder = (
  settings: LibrarySettings,
  folder: string,
): LibrarySettings =>
  settings.folders.includes(folder)
    ? settings
    : {
        folders: [...settings.folders, folder],
        addTo: settings.addTo === '' ? folder : settings.addTo,
      }

export const withoutFolder = (
  settings: LibrarySettings,
  folder: string,
): LibrarySettings => {
  const folders = settings.folders.filter((f) => f !== folder)
  return {
    folders,
    addTo: settings.addTo === folder ? (folders[0] ?? '') : settings.addTo,
  }
}

// --- The scan

// A book found by a scan, with its path, which stays in the main process
export type FoundBook = LibraryFile & { path: string }

// Every book of every library folder, each once (a folder inside another
// one counts once), with the folder it was found in
export const scanLibrary = async (
  settings: LibrarySettings,
): Promise<FoundBook[]> => {
  const seen = new Set<string>()
  const files: FoundBook[] = []
  for (const folder of settings.folders) {
    for (const path of await scanFolder(folder)) {
      const id = idOf(path)
      if (seen.has(id)) {
        continue
      }
      seen.add(id)
      let modifiedAt = 0
      try {
        modifiedAt = (await stat(path)).mtimeMs
      } catch {
        // Gone since the scan: it stays out of the next one
      }
      files.push({
        id,
        path,
        fileName: basename(path),
        folder,
        modifiedAt,
      })
    }
  }
  return files
}
