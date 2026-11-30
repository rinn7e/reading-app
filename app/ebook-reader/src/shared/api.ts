/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// What the window asks of the app (`src-tauri/`): the app keeps the
// library folders and reads the books in them; the window keeps what it read
// from each book (its title and author) and the place reached in it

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

// Where a book is, file or folder (as Apple Books keeps the books added
// to it)
export interface BookPath {
  path: string
  isFolder: boolean
}

// What the window reaches the app through, `window.books`
// (`src/renderer/books.ts`). Each change answers the library as it is after
// it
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
  // Where a book is on this computer, for a reference an agent can follow
  // (Copy reference); the only time the window learns a path
  path: (id: string) => Promise<BookPath>
  // Moves the file of a book to the Trash
  trash: (id: string) => Promise<LibraryState>
  openUrl: (url: string) => Promise<void>
}
