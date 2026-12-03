/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'
import { type Store } from 'reader-ui/store'

import { BookmarksCodec, mergeBookmarks } from './bookmark'
import { type Epub, type TocEntry, chapterOf, shownContents } from './epub/epub'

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

// How far down its table of contents was scrolled, from 0 at its top to 1
// at its end, and when (0 for none), so the contents of a book open where
// they were left, after a restart too. Kept on this device only (since app
// data format 8)
export const ContentsScrollCodec = t.type({
  progress: t.number,
  at: t.number,
})
export type ContentsScroll = t.TypeOf<typeof ContentsScrollCodec>

export const CONTENTS_TOP: ContentsScroll = { progress: 0, at: 0 }

const KeptBookCodec = t.type({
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
  // table of contents names, which show a dot, the entries added for the
  // chapters the book leaves out of its contents included (every chapter
  // of a book with none); none for a book kept before format 2 until it is
  // read again
  chapters: t.union([t.array(t.number), t.null]),
  contentsScroll: ContentsScrollCodec,
  // The pages kept to come back to (since app data format 12)
  bookmarks: BookmarksCodec,
})

// The chapters the count is over while the app adds no entry to the
// contents (`addMissingChapters` of the theme): the ones the contents of
// the book name, every chapter of a book whose contents name none. Counted
// on this device each time the book is read, never synced; none for a book
// kept before the setting, synced in or restored from a backup until the
// next scan reads it (a book of Drive not downloaded here, until it is
// downloaded), whose count is over `chapters` meanwhile. A key missing
// reads as none, so no step of the app data format
export const BookCodec = t.intersection([
  KeptBookCodec,
  t.partial({ ownChapters: t.array(t.number) }),
])
export type Book = t.TypeOf<typeof BookCodec>

export const START: Position = { chapter: 0, progress: 0, at: 0 }

export const LIBRARY_KEY = 'library:v1'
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

// The book with every one of its chapters read, or none, at `at`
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

// The contents of the book scrolled at `at`; the same place keeps the time
// it was reached, so the jump that restores it is no change
export const withContentsScroll = (
  book: Book,
  progress: number,
  at: number,
): Book =>
  book.contentsScroll.progress === progress
    ? book
    : { ...book, contentsScroll: { progress, at } }

// The later of two places; on a tie the same one whichever device merges
export const laterPosition = (a: Position, b: Position): Position =>
  a.at !== b.at
    ? a.at > b.at
      ? a
      : b
    : a.chapter !== b.chapter
      ? a.chapter > b.chapter
        ? a
        : b
      : a.progress >= b.progress
        ? a
        : b

// What was read from a book (its title, author and the chapters counted),
// the same whichever device or tab merges: the one that counted its
// chapters, then the larger, so two never send each other their own in turn
export const laterMeta = <
  M extends { title: string; author: string | null; chapters: number[] | null },
>(
  a: M,
  b: M,
): M => {
  const key = (meta: M) =>
    `${meta.chapters === null ? 0 : 1}${JSON.stringify([
      meta.title,
      meta.author,
      meta.chapters,
    ])}`
  return key(a) >= key(b) ? a : b
}

// --- Tabs of one browser

// The one of two values that wins whichever tab merges: the greater by
// its canonical form (a tie of times between two tabs, which no rule of
// time can settle)
const either = <A>(a: A, b: A): A =>
  JSON.stringify(a) >= JSON.stringify(b) ? a : b

// One book as two tabs of the web release keep it: the later place and
// scroll of its contents, and each chapter as it was marked last (read on
// a tie); a chapter read before marks had a time (format 3) stays read.
// The same whichever tab merges, so two tabs that follow each other stop
// writing once they agree
export const mergeBook = (here: Book, there: Book): Book => {
  const marks: Record<string, number> = { ...here.marks }
  const read = new Set(here.read)
  for (const [chapter, at] of Object.entries(there.marks)) {
    const mine = here.marks[chapter] ?? -1
    if (at > mine || (at === mine && there.read.includes(Number(chapter)))) {
      marks[chapter] = at
      if (there.read.includes(Number(chapter))) {
        read.add(Number(chapter))
      } else {
        read.delete(Number(chapter))
      }
    }
  }
  for (const chapter of there.read) {
    if (
      there.marks[chapter] === undefined &&
      here.marks[chapter] === undefined
    ) {
      read.add(chapter)
    }
  }
  // As the sync of the box picks it, so a tab and a sync agree
  const meta = laterMeta(here, there)
  // Counted with the chapters picked, else by the other tab
  const ownChapters =
    meta.ownChapters ?? (meta === here ? there : here).ownChapters
  return {
    id: here.id,
    title: meta.title,
    author: meta.author,
    addedAt: Math.min(here.addedAt, there.addedAt),
    position: laterPosition(here.position, there.position),
    contentsScroll:
      here.contentsScroll.at !== there.contentsScroll.at
        ? here.contentsScroll.at > there.contentsScroll.at
          ? here.contentsScroll
          : there.contentsScroll
        : either(here.contentsScroll, there.contentsScroll),
    read: [...read].sort((a, b) => a - b),
    marks,
    chapters: meta.chapters,
    ...(ownChapters === undefined ? {} : { ownChapters }),
    bookmarks: mergeBookmarks(here.bookmarks, there.bookmarks),
  }
}

// The books of this tab with the ones another tab stored: each book of
// both merged, and the books only the other holds taken. A book removed in
// the other tab stays here, and a book of the web it removed leaves through
// the removals of the books of the web (`web:v1`)
export const withFollowedBooks = (here: Book[], there: Book[]): Book[] => [
  ...here.map((book) => {
    const theirs = there.find((each) => each.id === book.id)
    return theirs === undefined ? book : mergeBook(book, theirs)
  }),
  ...there.filter((book) => !here.some((each) => each.id === book.id)),
]

// --- What was read last

// Whether the reader has moved in the book: a place reached at a known
// time, or one kept before places had one (format 3) that is not the start
export const hasPlace = (book: Book): boolean =>
  book.position.at > 0 ||
  book.position.chapter > 0 ||
  book.position.progress > 0

// The book read most recently, among the ones given: the latest place
// reached (`at` of `position`), here or on another device of the sync key;
// none before any place was reached at a known time
export const lastReadOf = (books: Book[]): string | null =>
  books.reduce<Book | null>(
    (last, book) =>
      book.position.at > 0 &&
      (last === null || book.position.at > last.position.at)
        ? book
        : last,
    null,
  )?.id ?? null

// The entry of the contents that holds a place: the entries in reading
// order, the last one whose chapter is not after the chapter of the place
// (a chapter with no entry would belong to the entry before it, but the
// contents of a book opened have an entry for each, `fillContents`), and
// of those in that chapter the deepest, the first of them in reading
// order. Its path in the tree, by the index of each entry within its
// level; none when every entry comes after the place or names no chapter
export const entryOfPlace = (
  epub: Epub,
  entries: TocEntry[],
  chapter: number,
): number[] | null => {
  interface Found {
    path: number[]
    chapter: number
  }
  const walk = (level: TocEntry[], above: number[]): Found[] =>
    level.flatMap((entry, index) => {
      const path = [...above, index]
      const own = entry.path === null ? -1 : chapterOf(epub, entry.path)
      return [
        ...(own >= 0 && own <= chapter ? [{ path, chapter: own }] : []),
        ...walk(entry.children, path),
      ]
    })
  const found = walk(entries, [])
  const latest = Math.max(-1, ...found.map((each) => each.chapter))
  const inLatest = found.filter((each) => each.chapter === latest)
  const deepest = Math.max(0, ...inLatest.map((each) => each.path.length))
  return inLatest.find((each) => each.path.length === deepest)?.path ?? null
}

// The chapter whose entries stand for a chapter in the contents: itself
// when an entry names it, else the chapter of the entry it belongs to
// (`entryOfPlace`), as the contents of the book alone skip some chapters
// (`shownContents`); -1 when none does
export const entryChapterOf = (epub: Epub, chapter: number): number => {
  const path = chapter < 0 ? null : entryOfPlace(epub, epub.toc, chapter)
  const entry =
    path === null
      ? null
      : path.reduce<TocEntry | null>(
          (level, index, depth) =>
            (depth === 0 ? epub.toc : (level?.children ?? []))[index] ?? null,
          null,
        )
  return entry === null || entry.path === null
    ? -1
    : chapterOf(epub, entry.path)
}

// The label of the entry of the contents a chapter belongs to
// (`entryOfPlace`), for the list of the bookmarks; none when the contents
// name no entry before it
export const entryLabelOf = (epub: Epub, chapter: number): string | null => {
  const path = entryOfPlace(epub, epub.toc, chapter)
  const entry =
    path === null
      ? null
      : path.reduce<TocEntry | null>(
          (level, index, depth) =>
            (depth === 0 ? epub.toc : (level?.children ?? []))[index] ?? null,
          null,
        )
  return entry?.label ?? null
}

// The entry of the contents marked Last read (`entryOfPlace`): none for a
// book the reader has not moved in, or whose title is still being read
// (not kept yet)
export const lastReadEntryOf = (
  epub: Epub,
  kept: Book | undefined,
): number[] | null =>
  kept === undefined || !hasPlace(kept)
    ? null
    : entryOfPlace(epub, epub.toc, kept.position.chapter)

// The entry the contents scroll to from the button of their header: the
// first in reading order of the chapter on screen (-1 for none yet), or of
// the entry it belongs to when the contents skip it (`entryChapterOf`),
// the one marked current, or else the one marked Last read
// (`lastReadEntryOf`).
// Its path in the tree, as there; none when the contents name neither
export const contentsTargetOf = (
  epub: Epub,
  chapterOnScreen: number,
  lastRead: number[] | null,
): number[] | null => {
  const current = entryChapterOf(epub, chapterOnScreen)
  const onScreen = (level: TocEntry[], above: number[]): number[] | null => {
    for (const [index, entry] of level.entries()) {
      const path = [...above, index]
      if (entry.path !== null && chapterOf(epub, entry.path) === current) {
        return path
      }
      const under = onScreen(entry.children, path)
      if (under !== null) {
        return under
      }
    }
    return null
  }
  return (current >= 0 ? onScreen(epub.toc, []) : null) ?? lastRead
}

// The chapters the table of contents names, by their index in the spine,
// in order: with the entries added for the chapters the book leaves out of
// its contents (`fillContents`), every chapter; every chapter of a book
// whose contents name none either way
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

// The chapters of a book read, for the chapters counted and for the ones
// its own contents name (`ownChapters`)
export const chapterCountsOf = (
  epub: Epub,
): { chapters: number[]; ownChapters: number[] } => ({
  chapters: countedChapters(epub),
  ownChapters: countedChapters(shownContents(epub, false)),
})

// How many of the chapters counted are not read yet, over the chapters the
// contents shown name (`addMissing`, `shownContents`); none while they are
// not counted
export const unreadCount = (book: Book, addMissing: boolean): number | null => {
  const chapters = addMissing
    ? book.chapters
    : (book.ownChapters ?? book.chapters)
  return chapters === null
    ? null
    : chapters.filter((chapter) => !isChapterRead(book, chapter)).length
}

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
