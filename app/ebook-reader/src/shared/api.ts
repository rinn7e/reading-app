/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// The IPC channels between the preload and the main process. The main
// process keeps the library folders and reads the books in them; the window
// keeps what it read from each book (its title and author) and the place
// reached in it
export const CHANNEL = {
  library: 'library:scan',
  addBooks: 'library:add-books',
  addPaths: 'library:add-paths',
  addFolder: 'library:add-folder',
  removeFolder: 'library:remove-folder',
  setAddTo: 'library:set-add-to',
  readBook: 'library:read',
  trashBook: 'library:trash',
  openUrl: 'open:url',
} as const

// The library folders, and the one the books added with the + go to
export interface LibrarySettings {
  folders: string[]
  addTo: string
}

// A book found in a library folder: an id made from its path (the window
// never sees the path itself, only the folder it is in)
export interface LibraryFile {
  id: string
  fileName: string
  folder: string
  modifiedAt: number
}

export interface LibraryState {
  settings: LibrarySettings
  files: LibraryFile[]
}

// What the preload exposes to the renderer as `window.books`. Each change
// answers the library as it is after it
export interface BooksApi {
  library: () => Promise<LibraryState>
  // Asks for EPUB books with the dialog of the system and copies them into
  // the folder new books go to. From Apple Books, the dialog opens in its
  // folder
  add: (from?: 'apple-books') => Promise<LibraryState>
  // Copies in books dropped on the window
  addFiles: (files: File[]) => Promise<LibraryState>
  // Asks for a folder to add to the library, its books read where they
  // are; from Apple Books, the dialog opens in its folder
  addFolder: (from?: 'apple-books') => Promise<LibraryState>
  removeFolder: (folder: string) => Promise<LibraryState>
  setAddTo: (folder: string) => Promise<LibraryState>
  read: (id: string) => Promise<Uint8Array>
  // Moves the file of a book to the Trash
  trash: (id: string) => Promise<LibraryState>
  openUrl: (url: string) => Promise<void>
}
