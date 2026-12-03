/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as t from 'io-ts'

// The bookmarks of a book: pages of its chapters the reader keeps to come
// back to, in Swipe mode, apart from the place reached (`Position`), which
// moves by itself. Kept with the book on this device (since app data format
// 12) and, for a book named the same on every device (`isSyncedId`), in the
// box of the sync key (since snapshot format 8) and in the backup file. Each is
// named by an id made at random, and says when it was made or last
// renamed; a removal is kept with its time, so a bookmark removed on one
// device leaves every other one, the later change winning

// A page of a chapter: how far into it (0 at its first page to 1 at its
// last), and the first words of the page, which the reader finds again
// whatever the size of the pages, the text size or the font (`findText` of
// `pages.ts`), so it lands on the same text after a new layout
export const BookmarkCodec = t.type({
  chapter: t.number,
  progress: t.number,
  words: t.string,
  // Given by Rename; none shows its words
  name: t.union([t.string, t.null]),
  // When it was made, or last renamed
  at: t.number,
})
export type Bookmark = t.TypeOf<typeof BookmarkCodec>

export const BookmarksCodec = t.type({
  kept: t.record(t.string, BookmarkCodec),
  // When each bookmark was removed, by its id
  removed: t.record(t.string, t.number),
})
export type Bookmarks = t.TypeOf<typeof BookmarksCodec>

export const NO_BOOKMARKS: Bookmarks = { kept: {}, removed: {} }

// A bookmark shows while it changed later than it was removed: a rename on
// one device after a removal on another brings it back, as the later change
const isShown = (bookmarks: Bookmarks, id: string): boolean => {
  const bookmark = bookmarks.kept[id]
  return bookmark !== undefined && bookmark.at > (bookmarks.removed[id] ?? -1)
}

// A bookmark added, or changed, at its own `at`
export const withBookmark = (
  bookmarks: Bookmarks,
  id: string,
  bookmark: Bookmark,
): Bookmarks => ({ ...bookmarks, kept: { ...bookmarks.kept, [id]: bookmark } })

// A bookmark renamed at `at`; an empty name shows its words again
export const withBookmarkName = (
  bookmarks: Bookmarks,
  id: string,
  name: string,
  at: number,
): Bookmarks => {
  const bookmark = bookmarks.kept[id]
  const trimmed = name.trim()
  return bookmark === undefined || !isShown(bookmarks, id)
    ? bookmarks
    : withBookmark(bookmarks, id, {
        ...bookmark,
        name: trimmed === '' ? null : trimmed,
        at,
      })
}

// A bookmark removed at `at`: its removal stays, for the other devices
export const withoutBookmark = (
  bookmarks: Bookmarks,
  id: string,
  at: number,
): Bookmarks => {
  const { [id]: _removed, ...kept } = bookmarks.kept
  return {
    kept,
    removed: {
      ...bookmarks.removed,
      [id]: Math.max(at, bookmarks.removed[id] ?? -1),
    },
  }
}

// Every field of a bookmark in one order, whatever the order its object
// was made in
const canonicalOf = (bookmark: Bookmark): string =>
  JSON.stringify([
    bookmark.chapter,
    bookmark.progress,
    bookmark.words,
    bookmark.name,
    bookmark.at,
  ])

// The one of two bookmarks that wins whichever device merges: the greater
// by its canonical form (a tie of times, which no rule of time can settle)
const either = (a: Bookmark, b: Bookmark): Bookmark =>
  canonicalOf(a) >= canonicalOf(b) ? a : b

// Two lists of bookmarks as one, the same whichever device merges: each
// bookmark as it changed last, each removal at its latest, and a bookmark
// removed after its last change left out
export const mergeBookmarks = (a: Bookmarks, b: Bookmarks): Bookmarks => {
  const removed: Record<string, number> = { ...a.removed }
  for (const [id, at] of Object.entries(b.removed)) {
    removed[id] = Math.max(at, removed[id] ?? -1)
  }
  const kept: Record<string, Bookmark> = {}
  for (const id of new Set([...Object.keys(a.kept), ...Object.keys(b.kept)])) {
    const x = a.kept[id]
    const y = b.kept[id]
    const later =
      x === undefined
        ? y
        : y === undefined
          ? x
          : x.at !== y.at
            ? x.at > y.at
              ? x
              : y
            : either(x, y)
    if (later !== undefined && later.at > (removed[id] ?? -1)) {
      kept[id] = later
    }
  }
  return { kept, removed }
}

const sortedEntries = <A>(record: Record<string, A>): [string, A][] =>
  Object.entries(record).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))

// Every field in one order, whatever the order its objects were made in
export const canonicalBookmarks = (bookmarks: Bookmarks): unknown => [
  sortedEntries(bookmarks.kept).map(([id, each]) => [
    id,
    each.chapter,
    each.progress,
    each.words,
    each.name,
    each.at,
  ]),
  sortedEntries(bookmarks.removed),
]

// A bookmark with its id, as the list shows it
export interface ShownBookmark {
  id: string
  bookmark: Bookmark
}

// The bookmarks of a book in reading order
export const shownBookmarks = (bookmarks: Bookmarks): ShownBookmark[] =>
  Object.entries(bookmarks.kept)
    .filter(([id]) => isShown(bookmarks, id))
    .map(([id, bookmark]) => ({ id, bookmark }))
    .sort(
      (x, y) =>
        x.bookmark.chapter - y.bookmark.chapter ||
        x.bookmark.progress - y.bookmark.progress ||
        (x.id < y.id ? -1 : x.id > y.id ? 1 : 0),
    )

export const bookmarkOf = (
  bookmarks: Bookmarks,
  id: string,
): Bookmark | null =>
  isShown(bookmarks, id) ? (bookmarks.kept[id] ?? null) : null

// How many bookmarks show: of a book (its row of the Books panel), and in
// every book of a list of them (a backup file)
export const bookmarkCount = (bookmarks: Bookmarks): number =>
  shownBookmarks(bookmarks).length
