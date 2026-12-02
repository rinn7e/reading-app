/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { zipSync } from 'fflate'

import { type BooksApi, type LibraryState } from '../shared/api'
import { isBookName } from './kindle'

// Books dropped on the window, as files the app can copy in (`addFiles` of
// `BooksApi`). The page gets entries, never paths: a book file is read as it
// is, and a book kept as a folder (as Apple Books keeps them) is read file by
// file and zipped into one EPUB, `mimetype` first, every file stored.
// Anything not named as a book (`isBookName`: `*.epub`, and the Kindle
// books, `*.mobi` and `*.azw3`) is left out, as the + leaves it out

const fileOf = (entry: FileSystemFileEntry): Promise<File> =>
  new Promise((resolve, reject) => {
    entry.file(resolve, reject)
  })

// The entries of a folder: a reader answers them in batches, then none
const entriesOf = async (
  folder: FileSystemDirectoryEntry,
): Promise<FileSystemEntry[]> => {
  const reader = folder.createReader()
  const entries: FileSystemEntry[] = []
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject)
    })
    if (batch.length === 0) {
      return entries
    }
    entries.push(...batch)
  }
}

const isFolder = (entry: FileSystemEntry): entry is FileSystemDirectoryEntry =>
  entry.isDirectory

const isFile = (entry: FileSystemEntry): entry is FileSystemFileEntry =>
  entry.isFile

// Every file under a folder, by its path inside it (with `/`)
const filesUnder = async (
  folder: FileSystemDirectoryEntry,
  prefix = '',
): Promise<Record<string, Uint8Array>> => {
  const files: Record<string, Uint8Array> = {}
  for (const entry of await entriesOf(folder)) {
    const path = `${prefix}${entry.name}`
    if (isFolder(entry)) {
      Object.assign(files, await filesUnder(entry, `${path}/`))
    } else if (isFile(entry)) {
      files[path] = new Uint8Array(await (await fileOf(entry)).arrayBuffer())
    }
  }
  return files
}

// A book kept as a folder, made one EPUB file
const zipFolderBook = async (folder: FileSystemDirectoryEntry) => {
  const { mimetype, ...rest } = await filesUnder(folder)
  if (rest['META-INF/container.xml'] === undefined) {
    throw new Error(`${folder.name} is not an EPUB book`)
  }
  // Stored, not compressed: a plain copy, which never holds up the window,
  // even for a book of large images (which compress little anyway)
  const zip = zipSync(
    { ...(mimetype === undefined ? {} : { mimetype }), ...rest },
    { level: 0 },
  )
  return new File([zip], folder.name)
}

const bookOf = async (entry: FileSystemEntry): Promise<File> => {
  const file = isFolder(entry)
    ? await zipFolderBook(entry)
    : isFile(entry)
      ? await fileOf(entry)
      : null
  if (file === null || file.size === 0) {
    throw new Error(`${entry.name} is empty`)
  }
  return file
}

// The books of a drop, each read on its own: one that cannot be read does
// not stop the others, and is named in `failed`
export const readDropped = async (
  entries: FileSystemEntry[],
): Promise<{ files: File[]; failed: string[] }> => {
  const files: File[] = []
  const failed: string[] = []
  // A folder is a book only as an EPUB (as Apple Books keeps them); a
  // Kindle book is a file
  const isBook = (entry: FileSystemEntry) =>
    isFolder(entry) ? /.\.epub$/i.test(entry.name) : isBookName(entry.name)
  for (const entry of entries.filter(isBook)) {
    try {
      files.push(await bookOf(entry))
    } catch {
      failed.push(entry.name)
    }
  }
  return { files, failed }
}

// The books read from a drop, added one by one: one that cannot be written
// (a full disk) does not stop the others, and is named with the ones that
// could not be read. Answers the library as the last book written left it
export const addDropped = async (
  books: Pick<BooksApi, 'addFiles' | 'library'>,
  files: File[],
  unread: string[],
): Promise<{ state: LibraryState; failed: string[] }> => {
  let state: LibraryState | null = null
  const failed = [...unread]
  for (const file of files) {
    try {
      state = await books.addFiles([file])
    } catch {
      failed.push(file.name)
    }
  }
  return { state: state ?? (await books.library()), failed }
}
