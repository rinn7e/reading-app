/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'
import { isPrivateHost } from 'reader-ui/html/address'
import { type Store } from 'reader-ui/store'
import { type ToastModel, isDoneAbout } from 'reader-ui/toast/toast'
import {
  GOOGLE_DRIVE_FILE,
  isDriveFileLink,
  linkRefusalOf,
} from 'reader-ui/web/source'

import { DEAD_LINK, type WebBookRef } from '../shared/api'

// The books added from a URL of an EPUB file on the web. The URL is the
// book: these entries are kept on this device (`web:v1`) and in the box of
// the sync key, and each device downloads the file the first time the book
// is opened (`web.rs` of the app). A book is named by its URL
// (`url:<the start of its SHA-256>`, made by the app), the same on every
// device. Its removal is kept too, so a book removed on one device leaves
// every other one: the later of its adding and its removal wins, as for the
// feeds of the RSS reader. Whether its link still gives the book is kept
// with it, as the device that last tried found it, so every device shows a
// dead link, and a device with a copy still reads it

// Whether the link of a book gave the book the last time a device of the
// key tried, and when
export const WebLinkCodec = t.type({ dead: t.boolean, at: t.number })
export type WebLink = t.TypeOf<typeof WebLinkCodec>

export const WebBookCodec = t.type({
  url: t.string,
  // When it was added, the latest adding when it was added again
  addedAt: t.number,
  // Its size in bytes, as the device that added it found it
  size: t.union([t.number, t.null]),
  link: WebLinkCodec,
})
export type WebBook = t.TypeOf<typeof WebBookCodec>

export const WebLibraryCodec = t.type({
  books: t.record(t.string, WebBookCodec),
  // When each book was removed, by its id
  removed: t.record(t.string, t.number),
})
export type WebLibrary = t.TypeOf<typeof WebLibraryCodec>

export const EMPTY_WEB: WebLibrary = { books: {}, removed: {} }

export const WEB_KEY = 'web:v1'

export const decodeWeb = (raw: string | null): WebLibrary => {
  if (raw === null) {
    return EMPTY_WEB
  }
  try {
    const decoded = WebLibraryCodec.decode(JSON.parse(raw))
    return isRight(decoded) ? decoded.right : EMPTY_WEB
  } catch {
    return EMPTY_WEB
  }
}

export const loadWeb = (store: Store): WebLibrary =>
  decodeWeb(store.read(WEB_KEY))

export const saveWeb = (store: Store, web: WebLibrary): void =>
  store.write(WEB_KEY, web)

// A book of the web, named the same on every device
export const isWebId = (id: string): boolean => id.startsWith('url:')

// Whether a book is in the library: added later than it was removed
const isIn = (web: WebLibrary, id: string): boolean => {
  const book = web.books[id]
  return book !== undefined && book.addedAt > (web.removed[id] ?? -1)
}

// The books of the library, for the app to list (`useWebBooks`)
export const webBooksOf = (web: WebLibrary): WebBookRef[] =>
  Object.entries(web.books)
    .filter(([id]) => isIn(web, id))
    .map(([id, book]) => ({ id, url: book.url, size: book.size }))
    .sort((a, b) => (a.id < b.id ? -1 : 1))

// The URL of a book of the library, none for another book
export const urlOf = (web: WebLibrary, id: string): string | null =>
  isIn(web, id) ? (web.books[id]?.url ?? null) : null

// Whether the link of a book of the library no longer gives it
export const isDeadLink = (web: WebLibrary, id: string): boolean =>
  isIn(web, id) && web.books[id]?.link.dead === true

// What was copied of a book of the web: the toast of the copy names it
// (`about`), so its button shows a check while the toast shows
export type CopiedLink = 'ShareLink' | 'Link'

export const copiedAbout = (copied: CopiedLink, url: string): string =>
  `${copied}:${url}`

// What of a book of the web the toast shown says was just copied
export const copiedLinkOf = (
  toast: ToastModel,
  url: string | null,
): CopiedLink | null =>
  url === null
    ? null
    : isDoneAbout(toast, copiedAbout('ShareLink', url))
      ? 'ShareLink'
      : isDoneAbout(toast, copiedAbout('Link', url))
        ? 'Link'
        : null

// Whether the error of a download says its link no longer gives the book
export const isDeadLinkError = (error: string): boolean =>
  error.startsWith(DEAD_LINK)

// A book added at `at`, its link working; added again, it comes back
export const withWebBook = (
  web: WebLibrary,
  book: WebBookRef,
  at: number,
): WebLibrary => ({
  ...web,
  books: {
    ...web.books,
    [book.id]: {
      url: book.url,
      addedAt: at,
      size: book.size,
      link: { dead: false, at },
    },
  },
})

// A book removed at `at`
export const withoutWebBook = (
  web: WebLibrary,
  id: string,
  at: number,
): WebLibrary =>
  web.books[id] === undefined
    ? web
    : { ...web, removed: { ...web.removed, [id]: at } }

// Whether the link of a book gives it, as a download found it at `at`;
// the same state keeps when it was found, so a book that keeps working
// changes nothing to sync
export const withLink = (
  web: WebLibrary,
  id: string,
  dead: boolean,
  at: number,
): WebLibrary => {
  const book = web.books[id]
  return book === undefined || book.link.dead === dead
    ? web
    : { ...web, books: { ...web.books, [id]: { ...book, link: { dead, at } } } }
}

// The later state of a link; on a tie, dead, the same whichever device
// merges
const laterLink = (a: WebLink, b: WebLink): WebLink =>
  a.at !== b.at ? (a.at > b.at ? a : b) : a.dead ? a : b

const mergeBooks = (a: WebBook, b: WebBook): WebBook => ({
  // One URL per id
  url: a.url <= b.url ? a.url : b.url,
  addedAt: Math.max(a.addedAt, b.addedAt),
  size:
    a.size === null
      ? b.size
      : b.size === null
        ? a.size
        : Math.max(a.size, b.size),
  link: laterLink(a.link, b.link),
})

// Two lists of books of the web as one, the same whichever device merges:
// the later adding and the later removal of each book, and the later state
// of its link
export const mergeWeb = (a: WebLibrary, b: WebLibrary): WebLibrary => {
  const books: WebLibrary['books'] = {}
  for (const id of new Set([
    ...Object.keys(a.books),
    ...Object.keys(b.books),
  ])) {
    const x = a.books[id]
    const y = b.books[id]
    const merged = x === undefined ? y : y === undefined ? x : mergeBooks(x, y)
    if (merged !== undefined) {
      books[id] = merged
    }
  }
  const removed: WebLibrary['removed'] = { ...a.removed }
  for (const [id, at] of Object.entries(b.removed)) {
    removed[id] = Math.max(at, removed[id] ?? at)
  }
  return { books, removed }
}

const sortedEntries = <A>(record: Record<string, A>): [string, A][] =>
  Object.entries(record).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))

// Every field in one order, whatever the order its object was made in
export const canonicalWeb = (web: WebLibrary): unknown => [
  sortedEntries(web.books).map(([id, book]) => [
    id,
    book.url,
    book.addedAt,
    book.size,
    book.link.dead,
    book.link.at,
  ]),
  sortedEntries(web.removed),
]

export const sameWeb = (a: WebLibrary, b: WebLibrary): boolean =>
  JSON.stringify(canonicalWeb(a)) === JSON.stringify(canonicalWeb(b))

// The address of a book typed by the user, or why it is refused: the rules
// of the app (`check_url` of `web.rs`), told before it is asked, and the
// ones of the Worker the web release downloads through (`targetOf`), so a
// book added on any device downloads on all of them
export const checkBookUrl = (
  text: string,
): { _tag: 'Url'; url: string } | { _tag: 'Refused'; error: string } => {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    return { _tag: 'Refused', error: 'This is not a web address' }
  }
  if (url.protocol !== 'https:') {
    return {
      _tag: 'Refused',
      error:
        'Only https addresses are taken: a plain http download could be swapped on the way',
    }
  }
  if (url.port !== '') {
    return { _tag: 'Refused', error: 'Only the usual port of https is taken' }
  }
  if (url.username !== '' || url.password !== '') {
    return {
      _tag: 'Refused',
      error: 'An address with a user name or password is not taken',
    }
  }
  if (isPrivateHost(url.hostname)) {
    return {
      _tag: 'Refused',
      error: 'This address is of this device or its network',
    }
  }
  // A link that names no book (a folder of Google Drive), as the app and
  // the Worker refuse it
  const refusal = linkRefusalOf(url)
  if (refusal !== null) {
    return { _tag: 'Refused', error: refusal }
  }
  return { _tag: 'Url', url: url.href }
}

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

// The name of the file of a URL: its last part, or its host; a link of
// Google Drive names no file (`file_name_of` of `web.rs`)
export const fileNameOf = (url: string): string => {
  try {
    const parsed = new URL(url)
    if (isDriveFileLink(parsed)) {
      return GOOGLE_DRIVE_FILE
    }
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
