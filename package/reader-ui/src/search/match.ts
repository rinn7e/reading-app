/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as S from 'fp-ts/string'

// How a search matches text, the same in every app: case and accents are
// ignored (`foldText`), and every word typed must be found somewhere in the
// text, in any order and not as a phrase, a word found inside a longer one
// (`dat` finds "dating"). The ebook reader searches its books in the app
// (`src-tauri/src/search.rs`), with the same folding

// The soft hyphen (a word a book hyphenates, `&shy;`) and the zero-width
// marks of a text: not letters, they go when a text is folded, so a word
// they part is found whole
const INVISIBLE = /[\u00ad\u200b-\u200d\u2060\ufeff]/g

// Lower case first, so a capital that lowers to a letter with a mark (the
// dotted capital I) loses it too, then the marks of the letters taken off.
// The final sigma, which lower case makes only at the end of a word, is the
// plain sigma, so a word folds the same alone and letter by letter. The
// search of the ebook reader folds the same (`src-tauri/src/search.rs`)
export const foldText = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ς/g, 'σ')
    .replace(INVISIBLE, '')

// The words of what was typed, folded, each once: anything but letters and
// digits parts them, so `perfect, dating` is two words
export const queryWords = (query: string): string[] => [
  ...new Set(
    foldText(query)
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word !== ''),
  ),
]

// Whether a folded text holds every word
export const hasEveryWord = (folded: string, words: string[]): boolean =>
  words.length > 0 && words.every((word) => folded.includes(word))

// A piece of text, marked where a word was found
export interface Segment {
  text: string
  marked: boolean
}

export const SegmentEq: EqClass.Eq<Segment> = EqClass.struct<Segment>({
  text: S.Eq,
  marked: B.Eq,
})

// The text folded one character at a time, with where each folded unit
// came from, so a match in the folded text marks the right letters of the
// text, also where folding changes its length
const foldedWithPlaces = (text: string): { folded: string; from: number[] } => {
  const units: string[] = []
  const from: number[] = []
  let at = 0
  for (const char of text) {
    const folded = foldText(char)
    units.push(folded)
    for (let unit = 0; unit < folded.length; unit++) {
      from.push(at)
    }
    at += char.length
  }
  from.push(at)
  return { folded: units.join(''), from }
}

// Where the words are in a text, as ranges of the text, joined where they
// overlap
const rangesOf = (text: string, words: string[]): [number, number][] => {
  const { folded, from } = foldedWithPlaces(text)
  const found: [number, number][] = []
  for (const word of words) {
    for (
      let at = folded.indexOf(word);
      at >= 0;
      at = folded.indexOf(word, at + word.length)
    ) {
      found.push([from[at] ?? 0, from[at + word.length] ?? text.length])
    }
  }
  found.sort((a, b) => a[0] - b[0])
  return found.reduce<[number, number][]>((joined, range) => {
    const last = joined.at(-1)
    if (last !== undefined && range[0] <= last[1]) {
      return [...joined.slice(0, -1), [last[0], Math.max(last[1], range[1])]]
    }
    return [...joined, range]
  }, [])
}

// A text in pieces, the words found in it marked
export const markWords = (text: string, words: string[]): Segment[] => {
  const segments: Segment[] = []
  let at = 0
  for (const [start, end] of rangesOf(text, words)) {
    if (start > at) {
      segments.push({ text: text.slice(at, start), marked: false })
    }
    segments.push({ text: text.slice(start, end), marked: true })
    at = end
  }
  if (at < text.length || segments.length === 0) {
    segments.push({ text: text.slice(at), marked: false })
  }
  return segments
}

// How much text an excerpt shows before the first word found, and after it
export const EXCERPT_BEFORE = 60
export const EXCERPT_AFTER = 140

// A short piece of a text around the first word found, cut at spaces, with
// an ellipsis where it was cut and the words marked; none when no word is
// in it. The text is folded whole to find the place, which keeps its
// length for nearly every text, then the piece is marked letter by letter
export const excerptOf = (text: string, words: string[]): Segment[] | null => {
  // The invisible marks go first: some count as spaces for `\s` (U+FEFF),
  // which would part a word the folding keeps whole
  const clean = text.replace(INVISIBLE, '').replace(/\s+/g, ' ').trim()
  const folded = foldText(clean)
  const firsts = words
    .map((word) => folded.indexOf(word))
    .filter((at) => at >= 0)
  if (firsts.length === 0) {
    return null
  }
  const first = Math.min(...firsts)
  const piece = cutAround(clean, first)
  const marked = markWords(piece, words)
  return marked.some((segment) => segment.marked)
    ? marked
    : // Folding changed the length before the match: the place found
      // letter by letter instead
      markWords(cutAround(clean, placeOf(clean, words)), words)
}

// The first word found, letter by letter
const placeOf = (text: string, words: string[]): number =>
  rangesOf(text, words)[0]?.[0] ?? 0

// The piece of a text around a place, cut at spaces, with an ellipsis where
// it was cut
const cutAround = (text: string, at: number): string => {
  const roughStart = Math.max(0, at - EXCERPT_BEFORE)
  const roughEnd = Math.min(text.length, at + EXCERPT_AFTER)
  const space = text.indexOf(' ', roughStart)
  const start =
    roughStart === 0 || space < 0 || space >= at ? roughStart : space + 1
  const lastSpace = text.lastIndexOf(' ', roughEnd)
  const end = roughEnd === text.length || lastSpace <= at ? roughEnd : lastSpace
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`
}

// --- In the page: the words found in an article or a chapter on screen

// The ranges of the words in the text of an element, in the order of the
// text. A word split by an element (`dat<i>ing</i>`) is not found there
export const matchRanges = (root: Element, words: string[]): Range[] => {
  const document = root.ownerDocument
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const ranges: Range[] = []
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.textContent ?? ''
    if (!hasAnyWord(foldText(text), words)) {
      continue
    }
    for (const [start, end] of rangesOf(text, words)) {
      const range = document.createRange()
      range.setStart(node, start)
      range.setEnd(node, end)
      ranges.push(range)
    }
  }
  return ranges
}

// The first of the words in the text of an article or a chapter on screen
// (its `.article-content`, `ArticleContentMemo`), not in what the reader
// shows around it (the title of the book or the feed, the way on), which
// may hold them too
export const firstMatchOf = (
  area: Element,
  words: string[],
): Range | undefined => {
  const text = area.querySelector('.article-content')
  return text === null ? undefined : matchRanges(text, words)[0]
}

const hasAnyWord = (folded: string, words: string[]): boolean =>
  words.some((word) => folded.includes(word))

// The name of the highlight of the words found (`::highlight(search-match)`
// in `reader.css`)
const HIGHLIGHT = 'search-match'

// Marks the words found on screen with the CSS Custom Highlight API, which
// leaves the HTML of the article as it is; nothing where the browser does
// not have it. Gives back what takes the marks away again
export const highlightRanges = (ranges: Range[]): (() => void) => {
  if (typeof CSS === 'undefined' || !('highlights' in CSS)) {
    return () => undefined
  }
  const highlight = new Highlight(...ranges)
  CSS.highlights.set(HIGHLIGHT, highlight)
  return () => {
    if (CSS.highlights.get(HIGHLIGHT) === highlight) {
      CSS.highlights.delete(HIGHLIGHT)
    }
  }
}
