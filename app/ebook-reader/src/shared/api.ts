/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as S from 'fp-ts/string'
import { type BrowserStorage } from 'reader-ui/web/shell'

// What the window asks of the app (`src-tauri/`): the app keeps the
// library folders and reads the books in them; the window keeps what it read
// from each book (its title and author) and the place reached in it. In the
// web release the browser plays the app (`src/renderer/browser/books.ts`),
// with only the books added from a URL

// The library folders, and where the books added with the + go: the folder
// for new books (`addTo`), unless Google Drive is chosen (`addToDrive`) and
// takes them (`takes_books` of the app). Kept on this device only
export interface LibrarySettings {
  folders: string[]
  addTo: string
  addToDrive: boolean
}

// A book found in a library folder, named by an id made from its path (the
// window never sees the path itself, only the folder it is in), a book of
// Google Drive, named `drive:<its Drive file id>`, or a book added from a
// URL, named `url:<the start of the SHA-256 of its URL>`, both the same on
// every device
export interface LibraryFile {
  id: string
  fileName: string
  // The library folder, empty for a book of Drive or of the web
  folder: string
  // The subfolders of the library folder the book is in, joined by `/`
  // (`Fiction/Old`), empty for a book right in it and for a book of Drive
  // or of the web
  subfolder: string
  modifiedAt: number
  source: 'local' | 'drive' | 'web'
  // Whether it reads with no download: a book of Drive or of the web once
  // read here
  cached: boolean
  // A book of Drive picked elsewhere in Drive (Import from Google Drive),
  // not in the folder of the books: removing it leaves the file there
  imported: boolean
  // The size of a book of Drive in bytes, as Drive tells it, or of a book
  // of the web, as its copy here or the device that added it tells it;
  // none for a book of a library folder
  size: number | null
}

// A book added from the `https` address of an EPUB file: its id (made by
// the app from the URL), its URL and its size when known
export interface WebBookRef {
  id: string
  url: string
  size: number | null
}

// A book added from a URL is at most this big, in the apps and in the
// browser alike (`MAX_WEB_BOOK` of `src-tauri/src/web.rs`, and the Worker
// that streams a book to the web release passes on no more,
// `MAX_BOOK_BYTES` of `app/rss-reader-worker/src/book.ts`)
export const MAX_WEB_BOOK_BYTES = 100 * 1024 * 1024

// How far the download of a book of Drive or of the web is: the bytes
// received, out of its size when known
export interface DownloadProgress {
  received: number
  total: number | null
}

// Why a download of a book ended with no copy: the user cancelled it
// (`CANCELLED` of `src-tauri/src/download.rs`)
export const DOWNLOAD_CANCELLED = 'The download was cancelled'

// The start of why a Kindle book (MOBI, AZW3) cannot be read yet: it has
// no EPUB copy of this converter here, which the window makes and gives the
// app (`NOT_CONVERTED` of `src-tauri/src/kindle.rs`, `convertingReads` of
// `src/renderer/kindle.ts`)
export const NOT_CONVERTED = 'This Kindle book is not converted yet'

// The start of why the download of a book of the web ended with no copy
// when its link no longer gives the book: not found or gone, a page that is
// not an EPUB, a redirect to an address refused (`DEAD_LINK` of
// `src-tauri/src/web.rs`)
export const DEAD_LINK = 'The link no longer gives the book'

// How Google Drive is: whether this build can connect it (it has an OAuth
// client), whether it is connected, whether this build can open the Google
// Picker (Import from Google Drive), and why its last request failed
export interface DriveStatus {
  available: boolean
  connected: boolean
  canImport: boolean
  error: string | null
}

export const DriveStatusEq: EqClass.Eq<DriveStatus> =
  EqClass.struct<DriveStatus>({
    available: B.Eq,
    connected: B.Eq,
    canImport: B.Eq,
    error: NullableEq(S.Eq),
  })

// What an import from Google Drive did: how many books joined the library,
// and why each other one picked did not
export interface ImportedFromDrive {
  count: number
  failed: string[]
}

// A connection of Google Drive made: the refresh token, and the email of
// its account, kept with it in the box of the sync key
export interface DriveConnected {
  token: string
  email: string | null
}

export interface LibraryState {
  settings: LibrarySettings
  files: LibraryFile[]
  drive: DriveStatus
  // The storage of the browser the books are kept in, in the web release
  // (`browser/books.ts`); none in the apps, which keep them on disk
  browser: BrowserStorage | null
}

// The library as the app answers it, which keeps the books on disk
export type AppLibraryState = Omit<LibraryState, 'browser'>

// A chapter found by a search: its index in the chapters asked, and a piece
// of its text around the first word found
export interface ChapterFound {
  chapter: number
  excerpt: string
}

// Where a book is, file or folder (as Apple Books keeps the books added
// to it)
export interface BookPath {
  path: string
  isFolder: boolean
}

// A book moved to Drive: the library after it, its new id, and why its file
// could not go to the Trash (the book is in Drive all the same)
export interface MovedToDrive {
  state: LibraryState
  id: string
  trashError: string | null
}

// What the window reaches the app through, `window.books`
// (`src/renderer/books.ts`). Each change answers the library as it is after
// it
export interface BooksApi {
  library: () => Promise<LibraryState>
  // Asks for EPUB and Kindle books with the dialog of the system and copies them into
  // the folder for new books, or uploads them to Google Drive when it is
  // chosen and connected. From Apple Books, the dialog opens in its folder
  add: (from?: 'apple-books') => Promise<LibraryState>
  // Copies in books dropped on the window, or uploads them
  addFiles: (files: File[]) => Promise<LibraryState>
  // Asks for a folder to add to the library, its books read where they
  // are; from Apple Books, the dialog opens in its folder
  addFolder: (from?: 'apple-books') => Promise<LibraryState>
  removeFolder: (folder: string) => Promise<LibraryState>
  // Chooses a library folder for new books, also while Drive is connected
  setAddTo: (folder: string) => Promise<LibraryState>
  // Chooses Google Drive for new books, which it takes while it is connected
  setAddToDrive: () => Promise<LibraryState>
  // Makes sure the app has the book to read: downloads a book of Drive or
  // of the web the first time, telling how far it is; nothing to do for
  // another. Rejects with `DOWNLOAD_CANCELLED` once `cancelDownload`
  // stopped it, and for a book of the web whose link no longer gives it
  // with an error that starts with `DEAD_LINK`
  download: (
    id: string,
    onProgress: (progress: DownloadProgress) => void,
  ) => Promise<void>
  cancelDownload: (id: string) => Promise<void>
  // The names of the files of a book, and one of its files: the window
  // reads a book a file at a time, never whole. A Kindle book is read from
  // its EPUB copy, converted first when there is none (`convertingReads`);
  // one with DRM rejects with `KINDLE_DRM` of `reader-ui/mobi/mobi`
  entries: (id: string) => Promise<string[]>
  entry: (id: string, name: string) => Promise<Uint8Array>
  // Searches the text of a book, read in the app a chapter at a time: of
  // the chapters asked (their files, in reading order), the ones with every
  // word (folded, `queryWords`) in their text
  search: (
    id: string,
    chapters: string[],
    words: string[],
  ) => Promise<ChapterFound[]>
  // Where a book is on this computer, for a reference an agent can follow
  // (Copy reference); the only time the window learns a path
  path: (id: string) => Promise<BookPath>
  // Moves the file of a book to the Trash, or a book of Drive to the trash
  // of Drive; a book of the web leaves the library here, its copy deleted
  trash: (id: string) => Promise<LibraryState>
  // Adds a book from the `https` address of an EPUB or Kindle file: the
  // app downloads it at once and keeps it only when it is an EPUB or a
  // Kindle book;
  // rejects with why it is refused (not `https`, a host of this device or
  // its network, not an EPUB book). Tells how far the download is on
  // `onProgress`, as `download` does, and `cancelDownload` of the id of its
  // URL stops it
  addFromUrl: (
    url: string,
    onProgress: (progress: DownloadProgress) => void,
  ) => Promise<WebBookRef>
  // The books of the web of the library, from the box of the sync key, and
  // the addresses being added: the app lists the books, and deletes the
  // copies of the others but the ones being added
  useWebBooks: (books: WebBookRef[], adding: string[]) => Promise<void>
  // The refresh token of Google Drive the app uses, from the box of the
  // sync key, or none
  useDrive: (token: string | null) => Promise<void>
  // Connects Google Drive in the browser: the refresh token, which the
  // window keeps in the box of the sync key, and the email of its account
  connectDrive: () => Promise<DriveConnected>
  // Opens the Google Picker in the browser on the Drive connected: the
  // EPUB books picked anywhere in it join the library where they are
  importFromDrive: () => Promise<ImportedFromDrive>
  // The email of the Google account of a refresh token, none unless the app
  // uses that token (`useDrive`) and Drive told it
  driveEmail: (token: string) => Promise<string | null>
  // Revokes the token at Google, so no device uses it any more
  disconnectDrive: (token: string | null) => Promise<LibraryState>
  // Uploads a book of a library folder to Drive and moves its file to the
  // Trash: its new id, and why its file stayed when it could not go
  moveToDrive: (id: string) => Promise<MovedToDrive>
  // Clears what the app keeps for this device, for Log out and Delete
  // account: the connection of Google Drive kept here (forgotten, never
  // revoked), its list and its copies of books, and the library settings
  // back to their default. Book files and files in Drive stay
  resetDevice: () => Promise<void>
  // A backup file (`reader-ui/sync/backup`): saved where the user picks
  // with the save dialog of a computer (whether it was saved; a phone hands
  // it to the share sheet from the window instead), and picked with the
  // open dialog or the document picker (its text, none when nothing was
  // picked). The app reads the library folders of the file picked itself,
  // and takes them with Merge or Replace once the window took the rest
  saveBackup: (fileName: string, text: string) => Promise<boolean>
  openBackup: () => Promise<string | null>
  restoreLibrary: (replace: boolean) => Promise<LibraryState>
  openUrl: (url: string) => Promise<void>
}
