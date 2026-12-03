/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as EqClass from 'fp-ts/Eq'
import * as R from 'fp-ts/Record'
import * as N from 'fp-ts/number'
import { foldText } from 'reader-ui/search/match'

import { BARS_HEIGHT } from './bars'

// A chapter read in pages (Swipe mode): its text laid out in CSS columns,
// one column of text per page and a page as wide as the reader, the page
// shown moved into view (`PagedChapterMemo`). The place reached stays a
// progress (`Position`), the page over the pages before the last, so it
// holds across devices, sizes and both modes

// The box the text of a page is laid out in, in CSS pixels: what the reader
// has room for, less its margins, the bars of a phone and the footer
export interface PageBox {
  width: number
  height: number
}

export const PageBoxEq: EqClass.Eq<PageBox> = EqClass.struct<PageBox>({
  width: N.Eq,
  height: N.Eq,
})

// The chapter on screen in pages, Swipe mode, as the reader measured it:
// its count of pages, the page shown and the page of each of its
// bookmarks, by id
export interface Pagination {
  count: number
  page: number
  marks: Record<string, number>
}

export const PaginationEq: EqClass.Eq<Pagination> = EqClass.struct<Pagination>({
  count: N.Eq,
  page: N.Eq,
  marks: R.getEq(N.Eq),
})

// A page as a progress through its chapter: 0 on its first page, 1 on its
// last, as a scroll keeps it
export const progressOfPage = (page: number, count: number): number =>
  count <= 1 ? 0 : Math.min(1, Math.max(0, page / (count - 1)))

// The page of a progress, the nearest one: a progress made from a page of
// the same count gives that page back
export const pageOfProgress = (progress: number, count: number): number =>
  count <= 1
    ? 0
    : Math.min(count - 1, Math.max(0, Math.round(progress * (count - 1))))

// --- The text of a page, in the page

// The words a bookmark keeps: enough to tell one place from another, and
// to show in the list
export const BOOKMARK_WORDS = 12

// The scrolling area of the chapter on screen in Scroll mode, marked by
// `ChapterMemo`, for a command that reads the text at its top
export const SCROLL_AREA = 'data-scroll-area'

// The area of the chapter on screen, marked by the reader, and the columns
// in it, which carry the width of a page (`data-stride`) and the page
// shown (`data-page`), for a command that reads the page shown
export const CHAPTER_AREA = 'data-chapter-area'
export const PAGE_COLUMNS = 'data-page-columns'
// The slot of the chapter on screen, among the chapters beside it laid out
// for a turn across chapters, which carry the columns too
export const PAGE_SHOWN = 'data-page-shown'

// A word of the text, and where it is
interface Word {
  node: Text
  start: number
  end: number
}

const WORD = /[^\s]+/g

const wordsIn = (root: Element): Word[] => {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const words: Word[] = []
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (!(node instanceof Text)) {
      continue
    }
    for (const match of node.data.matchAll(WORD)) {
      words.push({
        node,
        start: match.index,
        end: match.index + match[0].length,
      })
    }
  }
  return words
}

const rangeOf = (word: Word): Range => {
  const range = word.node.ownerDocument.createRange()
  range.setStart(word.node, word.start)
  range.setEnd(word.node, word.end)
  return range
}

const textOf = (word: Word): string =>
  word.node.data.slice(word.start, word.end)

// The text of the chapter (its `.article-content`), not what the reader
// shows around it (the title of the book)
const textRootOf = (columns: Element): Element | null =>
  columns.querySelector('.article-content')

// The page a point of the columns is on: the columns move with the page
// shown, so a point is measured from their own left edge. A word at the
// very edge of a page, by a rounding of the browser, is on that page
export const pageAt = (
  columns: Element,
  stride: number,
  left: number,
): number =>
  stride <= 0
    ? 0
    : Math.max(
        0,
        Math.floor((left - columns.getBoundingClientRect().left + 1) / stride),
      )

// The page an element or a word of the text is on
export const pageOfRect = (
  columns: Element,
  stride: number,
  rect: { left: number; width: number; height: number },
): number | null =>
  rect.width === 0 && rect.height === 0
    ? null
    : pageAt(columns, stride, rect.left)

// The first word of a page: the words go through the pages in their order,
// so it is found by halves, a few measures for a long chapter
const firstWordOn = (
  columns: Element,
  stride: number,
  words: Word[],
  page: number,
): number => {
  let low = 0
  let high = words.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    const word = words[middle]
    if (
      word !== undefined &&
      pageAt(columns, stride, rangeOf(word).getBoundingClientRect().left) < page
    ) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  return low
}

// The first words of a page, which a bookmark keeps and which the reader
// finds again after a new layout; none when the page has no text (an
// image alone)
export const wordsOfPage = (
  columns: Element,
  stride: number,
  page: number,
): string | null => {
  const root = textRootOf(columns)
  if (root === null) {
    return null
  }
  const words = wordsIn(root)
  const first = firstWordOn(columns, stride, words, page)
  const word = words[first]
  if (
    word === undefined ||
    pageAt(columns, stride, rangeOf(word).getBoundingClientRect().left) !== page
  ) {
    return null
  }
  return words
    .slice(first, first + BOOKMARK_WORDS)
    .map(textOf)
    .join(' ')
}

// The first word of a page, as a range, to find the same text again once
// the pages are laid out anew (a new size, text size or font)
export const anchorOfPage = (
  columns: Element,
  stride: number,
  page: number,
): Range | null => {
  const root = textRootOf(columns)
  if (root === null) {
    return null
  }
  const words = wordsIn(root)
  const word = words[firstWordOn(columns, stride, words, page)]
  return word === undefined ? null : rangeOf(word)
}

// A word as it is compared: case, accents and punctuation left out, so a
// quote or a stop the words were cut at still finds them
const keyOf = (word: string): string =>
  foldText(word).replace(/[^\p{L}\p{N}]/gu, '')

const keysOf = (text: string): string[] =>
  (text.match(WORD) ?? []).map(keyOf).filter((key) => key !== '')

// The words of the text of a chapter as they are compared, read once for
// every bookmark looked for in it; none with no text
interface TextIndex {
  words: Word[]
  keys: string[]
}

const textIndexOf = (columns: Element): TextIndex | null => {
  const root = textRootOf(columns)
  if (root === null) {
    return null
  }
  // A dash or a mark alone is no word to compare
  const words = wordsIn(root).filter((word) => keyOf(textOf(word)) !== '')
  return { words, keys: words.map((word) => keyOf(textOf(word))) }
}

const findIn = (
  { words, keys }: TextIndex,
  text: string,
  progress: number,
): Range | null => {
  const wanted = keysOf(text)
  if (wanted.length === 0) {
    return null
  }
  const found = keys.flatMap((_, index) =>
    wanted.every((key, offset) => keys[index + offset] === key) ? [index] : [],
  )
  const nearest = found.reduce<number | null>(
    (best, index) =>
      best === null ||
      Math.abs(index / words.length - progress) <
        Math.abs(best / words.length - progress)
        ? index
        : best,
    null,
  )
  const word = nearest === null ? undefined : words[nearest]
  return word === undefined ? null : rangeOf(word)
}

// Where the words of a bookmark are in the text of the chapter: of the
// places that hold them all in their order, the one nearest to the
// progress of the bookmark (a phrase may come back in a chapter). A word
// changed since (the book updated) leaves it: the reader goes to the
// progress then
export const findText = (
  columns: Element,
  text: string,
  progress: number,
): Range | null => {
  const index = textIndexOf(columns)
  return index === null ? null : findIn(index, text, progress)
}

// The page shown and its first words, read from the reader on screen for a
// bookmark made there; none with no chapter in pages on screen or no text
// on its page
export const pageOnScreen = (): { page: number; words: string } | null => {
  const columns = document.querySelector(
    `[${CHAPTER_AREA}] [${PAGE_SHOWN}] [${PAGE_COLUMNS}]`,
  )
  if (!(columns instanceof HTMLElement)) {
    return null
  }
  const stride = Number(columns.dataset.stride)
  const page = Number(columns.dataset.page)
  const words =
    Number.isFinite(stride) && Number.isFinite(page)
      ? wordsOfPage(columns, stride, page)
      : null
  return words === null ? null : { page, words }
}

// --- The text of a scroll, Scroll mode

// The part of a scrolling area the text shows in, in the coordinates of the
// window: under the bars of a phone that float over its top (`barsHeight`)
export interface Shown {
  top: number
  bottom: number
}

// A word is within the text shown while most of it is: a line cut in half
// at the top is still read there, and the jump to a bookmark, which puts
// its first word at the top, finds it within
const isWithin = (
  rect: { top: number; bottom: number },
  shown: Shown,
): boolean =>
  (rect.top + rect.bottom) / 2 > shown.top && rect.top < shown.bottom

// The first words of the first line shown at the top of a scroll, which a
// bookmark of Scroll mode keeps; none when no word of the text is shown
// (an image alone). The words go down the column in their order, so the
// first one below the top is found by halves
export const wordsAtTop = (area: Element, shown: Shown): string | null => {
  const root = textRootOf(area)
  if (root === null) {
    return null
  }
  const words = wordsIn(root)
  let low = 0
  let high = words.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    const word = words[middle]
    const rect =
      word === undefined ? null : rangeOf(word).getBoundingClientRect()
    if (rect !== null && (rect.top + rect.bottom) / 2 <= shown.top) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  const word = words[low]
  return word === undefined ||
    !isWithin(rangeOf(word).getBoundingClientRect(), shown)
    ? null
    : words
        .slice(low, low + BOOKMARK_WORDS)
        .map(textOf)
        .join(' ')
}

// Where the words of each bookmark are in a scrolling area, from the top
// of its content, so a scroll tells which are shown with no search of the
// text, which is read once for all of them; a bookmark whose words are
// not in the chapter (the book changed) is left out
export interface BookmarkSpot {
  id: string
  top: number
  bottom: number
}

export const bookmarkSpots = (
  area: Element,
  bookmarks: readonly { id: string; words: string; progress: number }[],
): BookmarkSpot[] => {
  const index = textIndexOf(area)
  if (index === null) {
    return []
  }
  const origin = area.getBoundingClientRect().top - area.scrollTop
  return bookmarks.flatMap(({ id, words, progress }) => {
    const found = findIn(index, words, progress)
    if (found === null) {
      return []
    }
    const rect = found.getBoundingClientRect()
    return [{ id, top: rect.top - origin, bottom: rect.bottom - origin }]
  })
}

// The bookmarks within the text shown of a scrolling area, by id
export const spotsWithin = (area: Element, spots: BookmarkSpot[]): string[] => {
  const origin = area.getBoundingClientRect().top - area.scrollTop
  const shown = shownOf(area)
  return spots.flatMap(({ id, top, bottom }) =>
    isWithin({ top: top + origin, bottom: bottom + origin }, shown) ? [id] : [],
  )
}

// The place of the scroll and the first words at its top, read from the
// reader on screen for a bookmark made there; none with no chapter as a
// scroll on screen or no text at its top
export const scrollOnScreen = (): {
  progress: number
  words: string
} | null => {
  const area = document.querySelector(`[${SCROLL_AREA}]`)
  if (!(area instanceof HTMLElement)) {
    return null
  }
  const words = wordsAtTop(area, shownOf(area))
  const room = area.scrollHeight - area.clientHeight
  return words === null
    ? null
    : {
        progress:
          room <= 0 ? 0 : Math.min(1, Math.max(0, area.scrollTop / room)),
        words,
      }
}

// The text shown of a scrolling area: below the bars of a phone that float
// over its top, as tall as `--bars-height` (`BARS_HEIGHT`)
export const shownOf = (area: Element): Shown => {
  const rect = area.getBoundingClientRect()
  const bars =
    parseFloat(getComputedStyle(area).getPropertyValue(BARS_HEIGHT)) || 0
  return { top: rect.top + bars, bottom: rect.bottom }
}
