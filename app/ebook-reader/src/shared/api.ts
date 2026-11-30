/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// The IPC channels between the preload and the main process. The main
// process only keeps the files of the books: the renderer reads them and
// keeps the library itself (its titles, authors and reading positions)
export const CHANNEL = {
  addBooks: 'books:add',
  addPaths: 'books:add-paths',
  readBook: 'books:read',
  removeBook: 'books:remove',
  openUrl: 'open:url',
} as const

// A book file just copied into the folder of the app
export interface AddedFile {
  id: string
  // The name it had, before its title is read from it
  fileName: string
}

// What the preload exposes to the renderer as `window.books`
export interface BooksApi {
  // Asks for EPUB books with the dialog of the system and copies them in;
  // none when the dialog is cancelled. From Apple Books, the dialog opens
  // in its folder
  add: (from?: 'apple-books') => Promise<AddedFile[]>
  // Copies in EPUB files dropped on the window
  addFiles: (files: File[]) => Promise<AddedFile[]>
  read: (id: string) => Promise<Uint8Array>
  remove: (id: string) => Promise<void>
  openUrl: (url: string) => Promise<void>
}

// The id of a book file: made by the main process, so a renderer cannot
// name a path outside the folder of the books
export const isBookId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value)
