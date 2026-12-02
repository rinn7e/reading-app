/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { foldText, hasEveryWord } from 'reader-ui/search/match'

import { type ChapterFound } from '../../shared/api'
import { type Zip } from './zip'

// The search of the text of a book in the browser, as the app searches it
// (`src-tauri/src/search.rs`): the chapters asked read one after the other,
// each made text, searched and dropped, so the page never holds a book

// The elements whose text is not read, and the ones that part their text
// from the text around them (`SKIPPED` and `BLOCKS` of `search.rs`)
const SKIPPED = new Set(['head', 'script', 'style'])
const BLOCKS = new Set([
  'p',
  'div',
  'br',
  'hr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'li',
  'ul',
  'ol',
  'tr',
  'td',
  'th',
  'blockquote',
  'pre',
  'section',
  'article',
  'aside',
  'figcaption',
  'dt',
  'dd',
])

// How much text an excerpt shows before the first word found, and after it
// (`EXCERPT_BEFORE` and `EXCERPT_AFTER` of `search.rs`), which the window
// cuts again and marks
const EXCERPT_BEFORE = 120
const EXCERPT_AFTER = 300

// The text of the XHTML of a chapter, its spaces collapsed, with a space
// where a block ends
export const chapterText = (html: string): string => {
  const document = new DOMParser().parseFromString(html, 'text/html')
  const parts: string[] = []
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.nodeValue ?? '')
      return
    }
    if (!(node instanceof Element)) {
      return
    }
    const name = node.localName
    if (SKIPPED.has(name)) {
      return
    }
    if (BLOCKS.has(name)) {
      parts.push(' ')
    }
    for (const child of node.childNodes) {
      walk(child)
    }
    if (BLOCKS.has(name)) {
      parts.push(' ')
    }
  }
  walk(document.documentElement)
  return parts.join('').replace(/\s+/g, ' ').trim()
}

// A piece of a text around the first word found, letter by letter: the
// place is found in the text folded whole, then the letters are folded one
// at a time only up to it, so a place maps back to its letter even where
// folding changes the length, and a long chapter is not folded twice
const excerptAround = (
  text: string,
  folded: string,
  words: string[],
): string => {
  const first = Math.min(
    ...words.map((word) => folded.indexOf(word)).filter((at) => at >= 0),
  )
  const letters = [...text]
  let at = 0
  let length = 0
  while (at < letters.length) {
    length += foldText(letters[at] ?? '').length
    if (length > first) {
      break
    }
    at += 1
  }
  return letters
    .slice(Math.max(0, at - EXCERPT_BEFORE), at + EXCERPT_AFTER)
    .join('')
}

// The chapters asked (their files, in reading order) with every word in
// their text, each with a piece of it around the first word found
export const searchChapters = async (
  zip: Zip,
  chapters: string[],
  words: string[],
): Promise<ChapterFound[]> => {
  const found: ChapterFound[] = []
  const decoder = new TextDecoder()
  for (const [chapter, name] of chapters.entries()) {
    if (!zip.names.includes(name)) {
      continue
    }
    const text = chapterText(decoder.decode(await zip.read(name)))
    const folded = foldText(text)
    if (hasEveryWord(folded, words)) {
      found.push({ chapter, excerpt: excerptAround(text, folded, words) })
    }
  }
  return found
}
