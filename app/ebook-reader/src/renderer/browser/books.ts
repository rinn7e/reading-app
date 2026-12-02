/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { PHONE_QUERY } from 'reader-ui/overlay/overlay'
import {
  BACKUP_MAX_BYTES,
  TOO_LARGE,
  saveFile,
  sharesFiles,
} from 'reader-ui/sync/backup'
import { type FileStore } from 'reader-ui/web/files'
import { browserStorage, pickFile } from 'reader-ui/web/shell'
import {
  BodyCut,
  type BodyProgress,
  DEAD_HEADER,
  SIZE_HEADER,
  pourBody,
  refusalOf,
  routeUrl,
} from 'reader-ui/web/worker'

import {
  type BooksApi,
  DEAD_LINK,
  DOWNLOAD_CANCELLED,
  type LibraryFile,
  type LibraryState,
  MAX_WEB_BOOK_BYTES,
  type WebBookRef,
} from '../../shared/api'
import { checkBookUrl } from '../web'
import { searchChapters } from './search'
import { type Zip, openZip } from './zip'

// `BooksApi` in the browser, for the web release: its library is only the
// books added from a URL, which the window gives it as the app (`web.rs`)
// takes them, and each is downloaded through the Worker the first time it
// is opened (a page cannot read most EPUB files of other sites), kept in
// the storage of the browser (`reader-ui/web/files`) and read one file at a
// time (`openZip`). Library folders, Google Drive, the Trash and the path
// of a book are of the apps: the window does not offer them here

// The id of the book of a URL, as the app makes it (`book_id` of
// `web.rs`): `url:` and the first 8 bytes of the SHA-256 of the URL, in hex
export const bookIdOf = async (url: string): Promise<string> => {
  const hash = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url)),
  )
  return `url:${[...hash.subarray(0, 8)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')}`
}

// The name of the file of a URL: its last part, or its host (`file_name_of`
// of `web.rs`)
export const fileNameOf = (url: string): string => {
  try {
    const parsed = new URL(url)
    const last = parsed.pathname
      .split('/')
      .filter((part) => part !== '')
      .at(-1)
    if (last === undefined) {
      return parsed.hostname
    }
    try {
      return decodeURIComponent(last)
    } catch {
      return last
    }
  } catch {
    return url
  }
}

const TOO_BIG = `This book is too big (more than ${MAX_WEB_BOOK_BYTES / 1024 / 1024} MB)`
const ONLY_URLS =
  'In the browser the library holds only books added from a URL: use the app for books of this computer and of Google Drive'
const NOT_LISTED = 'This book is not in the library'

const STORAGE_FULL =
  'The storage of this browser is full: remove a book, or free space on this device, then try again'

// Why a download failed, in words: a body that broke off (the line
// dropped), the storage of the browser full, or the error as it is (too
// big, the book no longer listed, the file not written whole)
const downloadError = (error: unknown): Error =>
  error instanceof BodyCut
    ? new Error('The download stopped before the end of the book')
    : error instanceof DOMException && error.name === 'QuotaExceededError'
      ? new Error(STORAGE_FULL)
      : error instanceof Error
        ? error
        : new Error(String(error))

// Why a download ended with no copy: the link no longer gives the book, or
// something else worth trying again (`Problem` of `web.rs`)
class LinkGone extends Error {}

const sentence = (why: string): string =>
  why.charAt(0).toUpperCase() + why.slice(1)
const clause = (why: string): string =>
  why.charAt(0).toLowerCase() + why.slice(1)

const NO_DRIVE: LibraryState['drive'] = {
  available: false,
  connected: false,
  canImport: false,
  error: null,
}

interface Download {
  done: Promise<void>
  stop: AbortController
  listeners: Set<(progress: BodyProgress) => void>
}

export interface BrowserEnv {
  files: FileStore
  // The origin of the Worker, none for the dev server (the origin of the
  // page)
  worker: string
  fetch: typeof fetch
  // Asks the browser to keep the books, once one is downloaded
  persist: () => Promise<boolean>
}

export const browserBooks = (env: BrowserEnv): BooksApi => {
  // The books of the library, as the window gave them last, and the ids
  // being added (by the window, and by `addFromUrl` meanwhile)
  let listed: WebBookRef[] = []
  let windowAdding = new Set<string>()
  const adding = new Set<string>()
  // Lists of the window are taken in the order sent: one sent later wins
  // over one still checking its books
  let listSeq = 0
  const downloads = new Map<string, Download>()
  // The directory of each book read, read once
  const zips = new Map<string, Promise<Zip>>()

  const isKept = (id: string) =>
    listed.some((book) => book.id === id) ||
    windowAdding.has(id) ||
    adding.has(id)

  const library = async (): Promise<LibraryState> => {
    const stored = new Map(
      (await env.files.list()).map((file) => [file.name, file.size]),
    )
    return {
      settings: { folders: [], addTo: '', addToDrive: false },
      files: listed.map((book): LibraryFile => ({
        id: book.id,
        fileName: fileNameOf(book.url),
        folder: '',
        subfolder: '',
        modifiedAt: 0,
        source: 'web',
        cached: stored.has(book.id),
        imported: false,
        size: stored.get(book.id) ?? book.size,
      })),
      drive: NO_DRIVE,
      browser: await browserStorage(),
    }
  }

  // Downloads a book into the store through the Worker, telling its
  // progress: its size, once kept. A link that no longer gives the book
  // rejects with `LinkGone`
  const fetchInto = async (
    id: string,
    url: string,
    size: number | null,
    stop: AbortSignal,
    onProgress: (progress: BodyProgress) => void,
  ): Promise<number> => {
    const response = await env
      .fetch(routeUrl(env.worker, 'book', { url }), {
        signal: stop,
        credentials: 'omit',
        cache: 'no-store',
      })
      .catch((error: unknown) => {
        throw stop.aborted
          ? new Error(DOWNLOAD_CANCELLED)
          : new Error(
              `Cannot reach the server of the books (${error instanceof Error ? error.message : String(error)})`,
            )
      })
    if (!response.ok) {
      const why = await refusalOf(response)
      throw response.headers.get(DEAD_HEADER) === null
        ? new Error(why)
        : new LinkGone(why)
    }
    const told = Number(response.headers.get(SIZE_HEADER) ?? NaN)
    const writer = env.files.write(id, 'application/epub+zip')
    try {
      const received = await pourBody(response, {
        // Only the size told now is checked: the size known from before
        // may be of an older file at that address
        expected: Number.isFinite(told) ? told : null,
        hint: size,
        max: MAX_WEB_BOOK_BYTES,
        tooBig: TOO_BIG,
        sink: writer.append,
        onProgress,
      })
      if (!isKept(id)) {
        throw new Error(NOT_LISTED)
      }
      await writer.finish()
      return received
    } catch (error) {
      await writer.abort().catch(() => undefined)
      throw stop.aborted ? new Error(DOWNLOAD_CANCELLED) : downloadError(error)
    }
  }

  // One download per book, which every fetch of it joins and hears the
  // progress of, and one cancel stops (`Downloads` of the app)
  const downloadOnce = (
    id: string,
    url: string,
    size: number | null,
    onProgress: (progress: BodyProgress) => void,
  ): Promise<void> => {
    const running = downloads.get(id)
    if (running !== undefined) {
      running.listeners.add(onProgress)
      return running.done
    }
    const stop = new AbortController()
    const listeners = new Set([onProgress])
    const done = fetchInto(id, url, size, stop.signal, (progress) => {
      for (const listener of listeners) {
        listener(progress)
      }
    })
      .then(() => {
        // Worth keeping now: the browser is asked not to clear it
        void env.persist().catch(() => false)
      })
      .finally(() => downloads.delete(id))
    downloads.set(id, { done, stop, listeners })
    return done
  }

  const storedSize = async (id: string): Promise<number | null> =>
    (await env.files.list()).find((file) => file.name === id)?.size ?? null

  const zipOf = (id: string): Promise<Zip> => {
    const known = zips.get(id)
    if (known !== undefined) {
      return known
    }
    const opened = env.files.read(id).then((blob) => {
      if (blob === null) {
        throw new Error('This book is not downloaded in this browser')
      }
      return openZip(blob)
    })
    zips.set(id, opened)
    opened.catch(() => zips.delete(id))
    return opened
  }

  // The ids of addresses taken, as the app checks them (`check_url`)
  const idsOf = async (urls: string[]): Promise<string[]> =>
    Promise.all(
      urls.flatMap((text) => {
        const checked = checkBookUrl(text)
        return checked._tag === 'Url' ? [bookIdOf(checked.url)] : []
      }),
    )

  const refused = (why: string) => Promise.reject(new Error(why))

  return {
    library,
    add: () => refused(ONLY_URLS),
    addFiles: () => refused(ONLY_URLS),
    addFolder: () => refused(ONLY_URLS),
    removeFolder: () => refused(ONLY_URLS),
    setAddTo: () => refused(ONLY_URLS),
    setAddToDrive: () => refused(ONLY_URLS),
    download: async (id, onProgress) => {
      const book = listed.find((each) => each.id === id)
      if (book === undefined) {
        throw new Error(NOT_LISTED)
      }
      if ((await storedSize(id)) !== null) {
        return
      }
      try {
        await downloadOnce(id, book.url, book.size, onProgress)
      } catch (error) {
        throw error instanceof LinkGone
          ? new Error(`${DEAD_LINK} (${clause(error.message)})`)
          : error
      }
    },
    cancelDownload: (id) => {
      downloads.get(id)?.stop.abort()
      return Promise.resolve()
    },
    entries: async (id) => (await zipOf(id)).names,
    entry: async (id, name) => (await zipOf(id)).read(name),
    search: async (id, chapters, words) =>
      searchChapters(await zipOf(id), chapters, words),
    path: () => refused('A book in the browser has no path on this computer'),
    // A book of the web leaves the library through the list the window
    // gives (`useWebBooks`); the browser has no other book
    trash: () => refused(ONLY_URLS),
    addFromUrl: async (text) => {
      const checked = checkBookUrl(text)
      if (checked._tag === 'Refused') {
        throw new Error(checked.error)
      }
      const url = checked.url
      const id = await bookIdOf(url)
      const kept = await storedSize(id)
      if (kept !== null) {
        return { id, url, size: kept }
      }
      adding.add(id)
      try {
        await downloadOnce(id, url, null, () => undefined)
      } catch (error) {
        throw error instanceof LinkGone
          ? new Error(sentence(error.message))
          : error
      } finally {
        adding.delete(id)
      }
      return { id, url, size: await storedSize(id) }
    },
    useWebBooks: async (books, addingUrls) => {
      listSeq += 1
      const seq = listSeq
      const taken = await Promise.all(
        books.map(async (book) => {
          const checked = checkBookUrl(book.url)
          return checked._tag === 'Url' &&
            (await bookIdOf(book.url)) === book.id
            ? [book]
            : []
        }),
      )
      const addingIds = await idsOf(addingUrls)
      if (seq !== listSeq) {
        return
      }
      listed = taken.flat()
      windowAdding = new Set(addingIds)
      // A book no longer given stops downloading, rather than at its end,
      // and its copy goes
      for (const [id, download] of downloads) {
        if (!isKept(id)) {
          download.stop.abort()
        }
      }
      for (const id of zips.keys()) {
        if (!isKept(id)) {
          zips.delete(id)
        }
      }
      await env.files.keepOnly([
        ...listed.map((book) => book.id),
        ...windowAdding,
        ...adding,
      ])
    },
    useDrive: () => Promise.resolve(),
    connectDrive: () => refused(ONLY_URLS),
    importFromDrive: () => refused(ONLY_URLS),
    driveEmail: () => Promise.resolve(null),
    disconnectDrive: () => library(),
    moveToDrive: () => refused(ONLY_URLS),
    resetDevice: async () => {
      listed = []
      windowAdding = new Set()
      adding.clear()
      for (const download of downloads.values()) {
        download.stop.abort()
      }
      zips.clear()
      await env.files.clear()
    },
    // A download, or the share sheet of a phone
    saveBackup: (fileName, text) =>
      saveFile(fileName, text, sharesFiles(matchMedia(PHONE_QUERY).matches)),
    openBackup: async () => {
      const file = await pickFile('.json,application/json')
      if (file === null) {
        return null
      }
      if (file.size > BACKUP_MAX_BYTES) {
        throw new Error(TOO_LARGE)
      }
      return file.text()
    },
    restoreLibrary: () => library(),
    openUrl: (url) => {
      if (!/^https?:\/\//.test(url)) {
        return Promise.reject(new Error(`not a web link: ${url}`))
      }
      window.open(url, '_blank', 'noopener')
      return Promise.resolve()
    },
  }
}
