/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'
import { type Store } from 'reader-ui/store'

import { type Epub, type TocEntry, chapterOf } from './epub/epub'

// The books of the library: what was read from each file when it was added
// (its title and author), the place reached in it and the chapters read,
// kept on this device (`library:v1`). The files themselves are kept by the
// app (`src-tauri`), by the id of each book

// Where a book was left: the chapter (in reading order), how far down it,
// from 0 at its top to 1 at its end, and when the reader moved there (0
// for a place kept before app data format 3), so the later place wins in
// sync
export const PositionCodec = t.type({
  chapter: t.number,
  progress: t.number,
  at: t.number,
})
export type Position = t.TypeOf<typeof PositionCodec>

export const BookCodec = t.type({
  id: t.string,
  title: t.string,
  author: t.union([t.string, t.null]),
  addedAt: t.number,
  position: PositionCodec,
  // The chapters read, by their index in the spine, in order (since app
  // data format 2)
  read: t.array(t.number),
  // When each chapter was last marked, read or not read, by its index in
  // the spine (since app data format 3), so the later mark wins in sync; a
  // chapter read before has none
  marks: t.record(t.string, t.number),
  // The chapters the count of the ones not read is over: the ones its
  // table of contents names, which show a dot (every chapter of a book
  // with none), so a book read through its contents shows as finished
  // although it has pages the contents skip (a cover, the second file of a
  // long chapter); none for a book kept before format 2 until it is read
  // again
  chapters: t.union([t.array(t.number), t.null]),
})
export type Book = t.TypeOf<typeof BookCodec>

export const START: Position = { chapter: 0, progress: 0, at: 0 }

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

// --- The chapters read

// A chapter counts as read once the reader is this far down it: the end of
// a chapter rarely lands exactly on 1
export const READ_AT = 0.98

export const isChapterRead = (book: Book, chapter: number): boolean =>
  book.read.includes(chapter)

// The book with one chapter marked read or not read at `at`
export const withChapterRead = (
  book: Book,
  chapter: number,
  read: boolean,
  at: number,
): Book => {
  if (isChapterRead(book, chapter) === read) {
    return book
  }
  return {
    ...book,
    read: read
      ? [...book.read, chapter].sort((a, b) => a - b)
      : book.read.filter((each) => each !== chapter),
    marks: { ...book.marks, [chapter]: at },
  }
}

// The book with every one of its chapters read, the ones the contents
// skip too, or none, at `at`
export const withBookRead = (
  book: Book,
  chapters: number,
  read: boolean,
  at: number,
): Book =>
  Array.from({ length: chapters }, (_, index) => index).reduce(
    (each, chapter) => withChapterRead(each, chapter, read, at),
    // A chapter past the end (a file changed since) is not read either
    read ? book : { ...book, read: book.read.filter((c) => c < chapters) },
  )

// The book at a new place at `at`. The same place keeps when it was
// reached: opening a book where it was left is not a move, so it never
// wins over a later place of another device
export const withPlace = (
  book: Book,
  place: { chapter: number; progress: number },
  at: number,
): Book =>
  book.position.chapter === place.chapter &&
  book.position.progress === place.progress
    ? book
    : { ...book, position: { ...place, at } }

// The chapters the table of contents names, by their index in the spine,
// in order; every chapter of a book whose contents name none
export const countedChapters = (epub: Epub): number[] => {
  const named = (entries: TocEntry[]): number[] =>
    entries.flatMap((entry) => [
      ...(entry.path === null ? [] : [chapterOf(epub, entry.path)]),
      ...named(entry.children),
    ])
  const chapters = [...new Set(named(epub.toc))]
    .filter((chapter) => chapter >= 0)
    .sort((a, b) => a - b)
  return chapters.length > 0 ? chapters : epub.chapters.map((_, index) => index)
}

// How many of the chapters counted are not read yet; none while they are
// not counted
export const unreadCount = (book: Book): number | null =>
  book.chapters === null
    ? null
    : book.chapters.filter((chapter) => !isChapterRead(book, chapter)).length

// Whether an entry of the contents shows as not read: its chapter, which
// the entries pointing into the same chapter share, or for a heading that
// only groups entries, any entry under it. An entry whose file is not a
// chapter of the spine has nothing to read
export const isEntryUnread = (
  epub: Epub,
  read: number[],
  entry: TocEntry,
): boolean => {
  if (entry.path === null) {
    return entry.children.some((child) => isEntryUnread(epub, read, child))
  }
  const chapter = chapterOf(epub, entry.path)
  return chapter >= 0 && !read.includes(chapter)
}
