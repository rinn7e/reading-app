/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as t from 'io-ts'

// The bookmarks of a book: places in its chapters the reader keeps to come
// back to, apart from the place reached (`Position`), which moves by
// itself. Kept with the book on this device (since app data format 10) and,
// for a book named the same on every device (`isSyncedId`), in the box of
// the sync key (since snapshot format 6) and in the backup file. Each is
// named by an id made at random, and says when it was made or last
// renamed; a removal is kept with its time, so a bookmark removed on one
// device leaves every other one, the later change winning

// A place of a chapter: how far down it, as the reader scrolled it (0 at
// its top to 1 at its end), and the first words of the text at the top of
// the screen there, which the reader finds again whatever the text size
// (`findText` of `place.ts`)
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

// Where the reader is in a chapter on screen, as it measured it last
// (`Scrolled`, `Placed`, `Measured`): how far down the chapter the top of
// the screen is, as a place is kept, and the share of the chapter one
// screen shows (1 for a chapter that fits)
export interface OnScreen {
  progress: number
  span: number
}

// How far down the chapter the bottom of the screen is, from the share one
// screen shows at the top to 1 at its end
export const shownTo = (screen: OnScreen): number =>
  Math.min(1, screen.progress * (1 - screen.span) + screen.span)

// The bookmark of the place on screen: the one the reader went to, while
// it has not scrolled since (`wentTo`, the words of the `Text` target of
// the book open: after a change of the text size its progress is not the
// one kept), or else one of the chapter on screen whose place is between
// the top and the bottom of the screen, the first of them in reading
// order. The place of a bookmark is the progress that puts its words at
// the top of the screen (`placeAtTop`)
export const bookmarkOnScreen = (
  bookmarks: Bookmarks,
  chapter: number,
  screen: OnScreen,
  wentTo: string | null,
): string | null => {
  const shown = shownBookmarks(bookmarks).filter(
    ({ bookmark }) => bookmark.chapter === chapter,
  )
  const goneTo =
    wentTo === null
      ? undefined
      : shown.find(({ bookmark }) => bookmark.words === wentTo)
  if (goneTo !== undefined) {
    return goneTo.id
  }
  // The screen in the units of a progress: the room scrolled is the
  // chapter less one screen
  const height = screen.span >= 1 ? Infinity : screen.span / (1 - screen.span)
  // A little before the top: a bookmark made here, then the screen
  // scrolled back by a rounding of the browser, is still here
  const from = screen.progress - Math.min(height, 1) * 0.02
  return (
    shown.find(
      ({ bookmark }) =>
        bookmark.progress >= from &&
        bookmark.progress < screen.progress + height,
    )?.id ?? null
  )
}

// How many bookmarks show, in every book of a list of them (a backup file)
export const bookmarkCount = (bookmarks: Bookmarks): number =>
  shownBookmarks(bookmarks).length

// --- The time left in a chapter

// The words a reader reads in a minute, a common figure for reading prose
export const WORDS_PER_MINUTE = 250

// The words of the text of a chapter, from its HTML: what a reader reads,
// not its markup. Counted once per chapter shown (by its content, kept as
// long as the chapter is), as the reader scrolls often
const counted = new WeakMap<object, number>()

export const wordsOf = (content: { html: string }): number => {
  const known = counted.get(content)
  if (known !== undefined) {
    return known
  }
  const text = content.html
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(nbsp|#160|#x0*a0);/gi, ' ')
    .replace(/&[#\w]+;/g, '')
  const words = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0
  counted.set(content, words)
  return words
}

// The minutes left to read from the bottom of the screen to the end of the
// chapter, at least one while any word is left
export const minutesLeft = (words: number, screen: OnScreen): number => {
  const left = Math.round(words * (1 - shownTo(screen)))
  return left <= 0 ? 0 : Math.max(1, Math.round(left / WORDS_PER_MINUTE))
}
