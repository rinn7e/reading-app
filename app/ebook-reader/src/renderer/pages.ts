/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as EqClass from 'fp-ts/Eq'
import * as R from 'fp-ts/Record'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { type Reading } from 'reader-ui/reading/reading'
import { foldText } from 'reader-ui/search/match'

// A chapter read in pages (Swipe mode): its text laid out in CSS columns,
// one column of text per page and a page as wide as the reader, the page
// shown moved into view (`ChapterMemo`). The place reached stays a progress
// (`Position`), the page over the pages before the last, so it holds across
// devices, sizes and both modes. The pages of the other chapters are
// counted in the same layout by a hidden copy of the reader
// (`PageCounterMemo`), for the table of contents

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

// The layout the pages of a chapter are counted in: the box and every
// reading setting that moves the text. Two chapters counted in one layout
// are counted alike, so the contents never mix counts of two sizes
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

// The pages of the book open, in Swipe mode, as the reader measured them:
// the layout they are of and its box, the count of each chapter counted in it (the
// chapter on screen, and the others as the counter gets to them), the page
// on screen and the page of each bookmark of the chapter on screen, by id
export interface Pagination {
  layout: string
  // The box of the layout, which the counter lays the other chapters out in
  box: PageBox
  counts: Record<number, number>
  page: number
  marks: Record<string, number>
}

export const PaginationEq: EqClass.Eq<Pagination> = EqClass.struct<Pagination>({
  layout: S.Eq,
  box: PageBoxEq,
  counts: R.getEq(N.Eq),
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

// The chapters whose pages the counter still has to count, in reading order
export const uncountedChapter = (
  counts: Record<number, number>,
  chapters: number,
): number | null => {
  for (let chapter = 0; chapter < chapters; chapter++) {
    if (!(chapter in counts)) {
      return chapter
    }
  }
  return null
}

// --- The text of a page, in the page

// The words a bookmark keeps: enough to tell one place from another, and
// to show in the list
export const BOOKMARK_WORDS = 12

// The area of the chapter on screen, marked by the reader, and the columns
// in it, which carry the width of a page (`data-stride`) and the page
// shown (`data-page`), for a command that reads the page shown
export const CHAPTER_AREA = 'data-chapter-area'
export const PAGE_COLUMNS = 'data-page-columns'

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
  const root = textRootOf(columns)
  const wanted = keysOf(text)
  if (root === null || wanted.length === 0) {
    return null
  }
  // A dash or a mark alone is no word to compare
  const words = wordsIn(root).filter((word) => keyOf(textOf(word)) !== '')
  const keys = words.map((word) => keyOf(textOf(word)))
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

// The page shown and its first words, read from the reader on screen for a
// bookmark made there; none with no chapter in pages on screen or no text
// on its page
export const pageOnScreen = (): { page: number; words: string } | null => {
  const columns = document.querySelector(`[${CHAPTER_AREA}] [${PAGE_COLUMNS}]`)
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
