/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import * as EqClass from 'fp-ts/Eq'
import * as N from 'fp-ts/number'
import * as t from 'io-ts'
import { type Reading } from 'reader-ui/reading/reading'
import { type Store } from 'reader-ui/store'

import { type PageBox } from './pages'

// The pages of the whole book, Swipe mode: each chapter laid out off
// screen at the size of the reader and with the reading settings in use,
// one at a time while the reader is idle (`PageCounterMemo`), and its pages
// counted. The counts are kept on this device by book and by layout, never
// in the sync key: a phone and a computer have pages of their own, and the
// place reached stays `Position`

// A book of more chapters than this is a big book (an archive of articles
// may hold a thousand): it is never counted, as its count would take long
// and start again with each layout, and its footer says only the pages
// left in the chapter. Told by the size of its spine, the cost of the
// count, never by its title
export const BIG_BOOK_CHAPTERS = 200

export const isBigBook = (chapters: number): boolean =>
  chapters > BIG_BOOK_CHAPTERS

// The layout the pages of a chapter are counted in: the box of a page and
// every reading setting that moves the text. Two chapters counted in one
// layout are counted alike, so the pages of a book never mix two layouts
export const layoutKeyOf = (
  box: PageBox,
  reading: Reading,
  focused: boolean,
): string =>
  JSON.stringify([
    Math.round(box.width),
    Math.round(box.height),
    reading.fontSize,
    reading.lineHeight,
    reading.width,
    reading.font,
    reading.sentenceLines,
    focused ? reading.focusPosition : reading.position,
  ])

// The pages of each chapter of a book in one layout, by the index of the
// chapter in the spine: none for a chapter not counted yet
const LayoutCountsCodec = t.type({
  layout: t.string,
  counts: t.array(t.union([t.number, t.null])),
})
export type LayoutCounts = t.TypeOf<typeof LayoutCountsCodec>

// The counts of the books, each with its layouts, the one used last first;
// the book read last first
const PageCountsCodec = t.array(
  t.type({ book: t.string, layouts: t.array(LayoutCountsCodec) }),
)
export type PageCounts = t.TypeOf<typeof PageCountsCodec>

// The layouts kept of a book (a window resized, a phone, a setting tried),
// and the books kept, so the counts stay small
export const KEPT_LAYOUTS = 3
export const KEPT_BOOKS = 50

// The counts of a book in a layout, none counted for a layout not kept or
// for a book whose chapters changed since (its file updated)
export const countsOf = (
  counts: PageCounts,
  book: string,
  layout: string,
  chapters: number,
): (number | null)[] => {
  const kept = counts
    .find((each) => each.book === book)
    ?.layouts.find((each) => each.layout === layout)
  return kept !== undefined && kept.counts.length === chapters
    ? kept.counts
    : Array.from({ length: chapters }, () => null)
}

// How far a layout is counted, to let go of the least counted first
const countedShare = (layout: LayoutCounts): number =>
  layout.counts.length === 0
    ? 1
    : layout.counts.filter((count) => count !== null).length /
      layout.counts.length

// The pages of a chapter counted in a layout, which becomes the one of the
// book used last, and the book the one read last. Past `KEPT_LAYOUTS` the
// layout least counted goes (the sizes a window went through while it was
// resized), the one used longest ago of those; past `KEPT_BOOKS` the book
// read longest ago. The same counts give back the same value
export const withCount = (
  counts: PageCounts,
  book: string,
  layout: string,
  chapters: number,
  chapter: number,
  count: number,
): PageCounts => {
  const before = countsOf(counts, book, layout, chapters)
  const kept = counts.find((each) => each.book === book)
  if (
    before[chapter] === count &&
    counts[0] === kept &&
    kept?.layouts[0]?.layout === layout
  ) {
    return counts
  }
  const changed: LayoutCounts = {
    layout,
    counts: before.map((each, index) => (index === chapter ? count : each)),
  }
  const others = (kept?.layouts ?? []).filter((each) => each.layout !== layout)
  while (others.length > KEPT_LAYOUTS - 1) {
    // The least counted, the last of them in the order of use
    const least = others.reduce(
      (worst, each, index) =>
        countedShare(each) <= countedShare(others[worst] ?? each)
          ? index
          : worst,
      0,
    )
    others.splice(least, 1)
  }
  return [
    { book, layouts: [changed, ...others] },
    ...counts.filter((each) => each.book !== book),
  ].slice(0, KEPT_BOOKS)
}

// The next chapter whose pages are not counted yet, in reading order
export const uncountedChapter = (counts: (number | null)[]): number | null => {
  const index = counts.findIndex((count) => count === null)
  return index < 0 ? null : index
}

// A page of the whole book: its number from 1, the pages of the book, and
// the pages left in its chapter after it
export interface BookPage {
  page: number
  count: number
  left: number
}

export const BookPageEq: EqClass.Eq<BookPage> = EqClass.struct<BookPage>({
  page: N.Eq,
  count: N.Eq,
  left: N.Eq,
})

// The page of the book of a page of a chapter: the pages of the chapters
// before plus the page in this one. None until every chapter is counted
export const bookPageOf = (
  counts: (number | null)[],
  chapter: number,
  page: number,
): BookPage | null => {
  const known = counts.filter((count): count is number => count !== null)
  const inChapter = counts[chapter]
  if (known.length !== counts.length || inChapter == null) {
    return null
  }
  const before = known.slice(0, chapter).reduce((sum, each) => sum + each, 0)
  const shown = Math.min(Math.max(0, page), Math.max(0, inChapter - 1))
  return {
    page: before + shown + 1,
    count: known.reduce((sum, each) => sum + each, 0),
    left: Math.max(0, inChapter - shown - 1),
  }
}

// What the footer of a page says of the book
export const bookPageText = ({ page, count, left }: BookPage): string =>
  `Page ${page} of ${count}` + (left === 0 ? '' : ` · ${leftText(left)}`)

const leftText = (left: number): string =>
  left === 1 ? '1 page left in chapter' : `${left} pages left in chapter`

// What the footer of a page says before the book is counted, and always in
// a big book: the pages left in the chapter, never the page of the chapter
// alone
export const chapterLeftText = (left: number): string =>
  left <= 0 ? 'Last page of chapter' : leftText(left)

// --- Kept on this device (`ebook-reader:pages:v1`): a key missing reads as
// nothing counted, so it needs no step of the app data format

const PAGES_KEY = 'pages:v1'

export const decodePageCounts = (raw: string | null): PageCounts => {
  if (raw === null) {
    return []
  }
  try {
    const decoded = PageCountsCodec.decode(JSON.parse(raw))
    return isRight(decoded) ? decoded.right : []
  } catch {
    return []
  }
}

export const loadPageCounts = (store: Store): PageCounts =>
  decodePageCounts(store.read(PAGES_KEY))

export const savePageCounts = (store: Store, counts: PageCounts): void =>
  store.write(PAGES_KEY, counts)
