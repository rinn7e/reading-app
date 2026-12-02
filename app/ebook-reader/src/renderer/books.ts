/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { Channel, invoke } from '@tauri-apps/api/core'
import { CONVERTER_VERSION } from 'reader-ui/mobi/convert'

import {
  type AppLibraryState,
  type BookPath,
  type BooksApi,
  type ChapterFound,
  type DownloadProgress,
  type DriveConnected,
  type ImportedFromDrive,
  type LibraryState,
  type MovedToDrive,
  type WebBookRef,
} from '../shared/api'
import { convertingReads, isBookName } from './kindle'

// `BooksApi` on the commands of the app (`src-tauri/src/lib.rs`), each
// allowed to the window in `src-tauri/capabilities/default.json`

// The app keeps the books on disk, not in the storage of a browser
const onDisk = (state: AppLibraryState): LibraryState => ({
  ...state,
  browser: null,
})

const library = async (
  command: string,
  args?: Record<string, unknown>,
): Promise<LibraryState> => onDisk(await invoke<AppLibraryState>(command, args))

// The lists of the books of the web sent to the app, numbered within this
// load of the window so the app leaves a list older than the last one it
// took (two commands are not answered in order); a list of another load (a
// reload) starts the count of the app again
const webLoad = crypto.randomUUID()
let webSeq = 0

// A book dropped on the window (read by `readDropped`, a book kept as a
// folder zipped into one file) is sent as its bytes and the name of its
// file: the window never names a path. Other files are left out, as the
// + leaves them out, and so is a file that cannot be read or reads as empty;
// a book that cannot be written rejects (`addDropped` adds a drop one by
// one, so that one does not stop the others)
const addFiles = async (files: File[]): Promise<LibraryState> => {
  // Each book written answers the library; with none, it is scanned once
  let state: LibraryState | null = null
  for (const file of files.filter((each) => isBookName(each.name))) {
    const bytes = await file.arrayBuffer().catch(() => null)
    if (bytes !== null && bytes.byteLength > 0) {
      state = onDisk(
        await invoke<AppLibraryState>('add_book_file', new Uint8Array(bytes), {
          headers: { 'x-file-name': encodeURIComponent(file.name) },
        }),
      )
    }
  }
  return state ?? library('library')
}

// The reads of a book, a Kindle book converted first (`convertingReads`):
// the app reads its file whole (`book_original`) and keeps the EPUB the
// window gives back (`keep_converted`), with the version of the converter
const reads = convertingReads(
  {
    entries: (id) => invoke<string[]>('book_entries', { id }),
    entry: async (id, name) =>
      new Uint8Array(await invoke<ArrayBuffer>('book_entry', { id, name })),
    search: (id, chapters, words) =>
      invoke<ChapterFound[]>('search_book', { id, chapters, words }),
  },
  {
    original: async (id) =>
      new Uint8Array(await invoke<ArrayBuffer>('book_original', { id })),
    keep: (id, epub) =>
      invoke<undefined>('keep_converted', epub, {
        headers: {
          'x-book-id': encodeURIComponent(id),
          'x-converter': String(CONVERTER_VERSION),
        },
      }),
  },
)

export const books: BooksApi = {
  library: () => library('library'),
  add: (from) => library('add_books', { from: from ?? null }),
  addFiles,
  addFolder: (from) => library('add_folder', { from: from ?? null }),
  removeFolder: (folder) => library('remove_folder', { folder }),
  setAddTo: (folder) => library('set_add_to', { folder }),
  setAddToDrive: () => library('set_add_to_drive'),
  download: (id, onProgress) => {
    const channel = new Channel<DownloadProgress>()
    channel.onmessage = onProgress
    return invoke<undefined>('download_book', { id, onProgress: channel })
  },
  cancelDownload: (id) => invoke<undefined>('cancel_download', { id }),
  ...reads,
  path: (id) => invoke<BookPath>('book_path', { id }),
  trash: (id) => library('trash_book', { id }),
  addFromUrl: (url, onProgress) => {
    const channel = new Channel<DownloadProgress>()
    channel.onmessage = onProgress
    return invoke<WebBookRef>('add_url_book', { url, onProgress: channel })
  },
  useWebBooks: (books, adding) => {
    webSeq += 1
    return invoke<undefined>('use_web_books', {
      load: webLoad,
      seq: webSeq,
      books,
      adding,
    })
  },
  useDrive: (token) => invoke<undefined>('drive_use', { token }),
  connectDrive: () => invoke<DriveConnected>('drive_connect'),
  importFromDrive: () => invoke<ImportedFromDrive>('drive_import'),
  driveEmail: (token) => invoke<string | null>('drive_email', { token }),
  disconnectDrive: (token) => library('drive_disconnect', { token }),
  moveToDrive: async (id) => {
    const moved = await invoke<
      Omit<MovedToDrive, 'state'> & { state: AppLibraryState }
    >('move_to_drive', { id })
    return { ...moved, state: onDisk(moved.state) }
  },
  resetDevice: () => invoke<undefined>('reset_device'),
  saveBackup: (fileName, text) =>
    invoke<boolean>('save_backup', { fileName, text }),
  openBackup: () => invoke<string | null>('open_backup'),
  restoreLibrary: (replace) => library('restore_library', { replace }),
  // Only web links, which the window hands to the browser
  // (`on_new_window` in `src-tauri/src/lib.rs`): the window must not open
  // files or other schemes
  openUrl: (url) => {
    if (!/^https?:\/\//.test(url)) {
      return Promise.reject(new Error(`not a web link: ${url}`))
    }
    window.open(url, '_blank', 'noopener')
    return Promise.resolve()
  },
}
