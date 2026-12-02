/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { foldText } from 'reader-ui/search/match'

import { BARS_HEIGHT } from './bars'

// The text of a chapter on screen as the place of a bookmark: the first
// words at the top of the screen, read when a bookmark is made, and found
// again when it is opened, so a bookmark goes to the same text after a
// change of the text size or of the width of the column, which move its
// progress

// The words a bookmark keeps: enough to tell one place from another, and
// to show in the list
export const BOOKMARK_WORDS = 12

// The area the chapter scrolls in, marked by the Reader (`ChapterMemo`)
export const CHAPTER_AREA = 'data-chapter-area'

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
// shows around it (the title of the book, the way on)
const textRootOf = (area: Element): Element | null =>
  area.querySelector('.article-content')

// The first word whose line starts at `top` (a point of the window) or
// below it, so a line half cut off by the top is not the place: a bookmark
// is at or a little past the top of its screen, which then shows it
// (`bookmarkOnScreen`). The words go down the page in their order, so it is
// found by halves, a few measures for a long chapter
const firstWordBelow = (words: Word[], top: number): number => {
  let low = 0
  let high = words.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    const word = words[middle]
    if (word !== undefined && rangeOf(word).getBoundingClientRect().top < top) {
      low = middle + 1
    } else {
      high = middle
    }
  }
  return low
}

// The place of a bookmark made at the top of what shows of the chapter,
// under the bars of a phone (`barsHeight`): the first words of the text
// there, and the progress that puts the first of them at that top, as a
// jump to the bookmark does (`Text` of `ChapterMemo`), so making a
// bookmark and going to it agree on where it is. None when the chapter has
// no text there (a chapter that is only an image, the screen past its end)
export interface PlaceAtTop {
  words: string
  progress: number
}

export const placeAtTop = (
  area: Element,
  barsHeight: number,
): PlaceAtTop | null => {
  const root = textRootOf(area)
  if (root === null) {
    return null
  }
  const words = wordsIn(root)
  const areaTop = area.getBoundingClientRect().top
  // A pixel of rounding left to the line at the top
  const first = firstWordBelow(words, areaTop + barsHeight - 1)
  const word = words[first]
  if (word === undefined) {
    return null
  }
  const room = area.scrollHeight - area.clientHeight
  const top =
    rangeOf(word).getBoundingClientRect().top -
    areaTop +
    area.scrollTop -
    barsHeight
  return {
    words: words
      .slice(first, first + BOOKMARK_WORDS)
      .map(textOf)
      .join(' '),
    progress: room <= 0 ? 0 : Math.min(1, Math.max(0, top / room)),
  }
}

// A word as it is compared: case, accents and punctuation left out, so a
// quote or a stop the words were cut at still finds them
const keyOf = (word: string): string =>
  foldText(word).replace(/[^\p{L}\p{N}]/gu, '')

const keysOf = (text: string): string[] =>
  (text.match(WORD) ?? []).map(keyOf).filter((key) => key !== '')

// Where the words of a bookmark are in the text of the chapter on screen:
// of the places that hold them all in their order, the one nearest to the
// progress of the bookmark (a phrase may come back in a chapter). A word
// changed since (the book updated) leaves it: the reader goes to the
// progress then
export const findText = (
  area: Element,
  text: string,
  progress: number,
): Range | null => {
  const root = textRootOf(area)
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

// The place at the top of the chapter on screen, for a bookmark made
// there, under the bars of a phone while they show (`BARS_HEIGHT` stays
// set while they are hidden); none with no chapter or no text on screen
export const placeOnScreen = (barsShown: boolean): PlaceAtTop | null => {
  const area = document.querySelector(`[${CHAPTER_AREA}]`)
  if (area === null) {
    return null
  }
  const barsHeight = barsShown
    ? parseFloat(getComputedStyle(area).getPropertyValue(BARS_HEIGHT)) || 0
    : 0
  return placeAtTop(area, barsHeight)
}
