/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */

// One sentence per line in the reader: in a paragraph each sentence starts
// a line of its own behind a dot (`.sentence-mark`, hanging in the margin),
// so the eye sees at a glance where a sentence starts and ends, and
// paragraphs keep a wider gap (`.sentence-lines` in `index.css`). Outside a
// paragraph a sentence only starts a new line. Code is left as it is

// The end of a sentence: its stop, any closing quote or bracket, then the
// space before the next sentence, which starts with a capital, a digit or an
// opening quote
const BOUNDARY = /([.!?…]+["'”’)\]]*)(\s+)(?=["'“‘([]?[\p{Lu}\p{N}])/gu

// Words whose stop does not end a sentence (`Dr. Phil`), in lower case
// and without the stop
const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'st',
  'mt',
  'ft',
  'gen',
  'gov',
  'sen',
  'rep',
  'rev',
  'hon',
  'capt',
  'col',
  'lt',
  'sgt',
  'vs',
  'etc',
  'eg',
  'ie',
  'cf',
  'al',
  'inc',
  'ltd',
  'co',
  'corp',
  'no',
  'vol',
  'fig',
  'approx',
  'jan',
  'feb',
  'mar',
  'apr',
  'jun',
  'jul',
  'aug',
  'sep',
  'sept',
  'oct',
  'nov',
  'dec',
  'us',
  'uk',
  'eu',
])

// Whether the stop at the end of this text is part of a word that does
// not end a sentence: an abbreviation, or an initial (`J. K. Rowling`)
const endsWithAbbreviation = (before: string): boolean => {
  const word = /([\p{L}.]+)\.$/u.exec(before)?.[1]
  if (word === undefined) {
    return false
  }
  return (
    /^\p{Lu}$/u.test(word) ||
    ABBREVIATIONS.has(word.replace(/\./g, '').toLowerCase())
  )
}

// The sentences of a text: each but the last ends with its stop, and each
// but the first starts with the space that came before it
export const splitSentences = (text: string): string[] => {
  const parts: string[] = []
  let start = 0
  for (const match of text.matchAll(BOUNDARY)) {
    const stop = match[1] ?? ''
    const at = match.index ?? 0
    if (stop === '.' && endsWithAbbreviation(text.slice(start, at + 1))) {
      continue
    }
    const end = at + stop.length
    parts.push(text.slice(start, end))
    start = end
  }
  parts.push(text.slice(start))
  return parts
}

const markOf = (doc: Document) => {
  const mark = doc.createElement('span')
  mark.className = 'sentence-mark'
  mark.setAttribute('aria-hidden', 'true')
  mark.textContent = '•'
  return mark
}

const inParagraph = (node: Node) =>
  (node.parentElement?.closest('p') ?? null) !== null

// The HTML with each sentence that another follows on a line of its own,
// and in a paragraph each sentence behind a dot
export const breakSentences = (html: string): string => {
  const doc = new DOMParser().parseFromString(
    `<body>${html}</body>`,
    'text/html',
  )
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if ((node.parentElement?.closest('pre, code') ?? null) === null) {
      texts.push(node as Text)
    }
  }
  for (const text of texts) {
    const parts = splitSentences(text.data)
    if (parts.length > 1) {
      const fragment = doc.createDocumentFragment()
      parts.forEach((part, index) => {
        // The space before a sentence gives way to the line break
        fragment.append(index === 0 ? part : part.replace(/^\s+/, ''))
        if (index < parts.length - 1) {
          fragment.append(doc.createElement('br'))
          if (inParagraph(text)) {
            fragment.append(markOf(doc))
          }
        }
      })
      text.replaceWith(fragment)
    }
  }
  // The first sentence of each paragraph gets its dot too
  for (const paragraph of Array.from(doc.body.querySelectorAll('p'))) {
    if ((paragraph.textContent ?? '').trim() !== '') {
      paragraph.prepend(markOf(doc))
    }
  }
  return doc.body.innerHTML
}
