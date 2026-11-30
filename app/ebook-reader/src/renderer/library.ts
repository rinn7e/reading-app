/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'
import { type Store } from 'reader-ui/store'

// The books of the library: what was read from each file when it was added
// (its title and author), and the place reached in it, kept on this device
// (`library:v1`). The files themselves are kept by the app (`src-tauri`),
// by the id of each book

// Where a book was left: the chapter (in reading order) and how far down
// it, from 0 at its top to 1 at its end
export const PositionCodec = t.type({ chapter: t.number, progress: t.number })
export type Position = t.TypeOf<typeof PositionCodec>

export const BookCodec = t.type({
  id: t.string,
  title: t.string,
  author: t.union([t.string, t.null]),
  addedAt: t.number,
  position: PositionCodec,
})
export type Book = t.TypeOf<typeof BookCodec>

export const START: Position = { chapter: 0, progress: 0 }

const LIBRARY_KEY = 'library:v1'
const StoredLibraryCodec = t.type({ books: t.array(BookCodec) })

export const decodeLibrary = (raw: string | null): Book[] => {
  if (raw === null) {
    return []
  }
  try {
    const decoded = StoredLibraryCodec.decode(JSON.parse(raw))
    return isRight(decoded) ? decoded.right.books : []
  } catch {
    return []
  }
}

export const loadLibrary = (store: Store): Book[] =>
  decodeLibrary(store.read(LIBRARY_KEY))

export const saveLibrary = (store: Store, books: Book[]): void =>
  store.write(LIBRARY_KEY, { books })

// The books by title, then by author
export const sortedBooks = (books: Book[]): Book[] =>
  [...books].sort(
    (a, b) =>
      a.title.localeCompare(b.title) ||
      (a.author ?? '').localeCompare(b.author ?? ''),
  )
