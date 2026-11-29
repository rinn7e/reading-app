/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */

// One sentence per line in the reader: a line break after the end of each
// sentence of an article, so the eye sees at a glance where a sentence
// starts and ends. A paragraph keeps a wider gap (`.sentence-lines` in
// `index.css`), so a sentence and a paragraph stay apart. Code is left as
// it is

// The end of a sentence: its stop, any closing quote or bracket, then the
// space before the next sentence, which starts with a capital, a digit or an
// opening quote
const BOUNDARY = /([.!?…]+["'”’)\]]*)(\s+)(?=["'“‘([]?[\p{Lu}\p{N}])/gu

// The sentences of a text: each but the last ends with its stop, and each
// but the first starts with the space that came before it
export const splitSentences = (text: string): string[] => {
  const parts: string[] = []
  let start = 0
  for (const match of text.matchAll(BOUNDARY)) {
    const end = (match.index ?? 0) + (match[1]?.length ?? 0)
    parts.push(text.slice(start, end))
    start = end
  }
  parts.push(text.slice(start))
  return parts
}

// The HTML with a line break after each sentence that another follows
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
        }
      })
      text.replaceWith(fragment)
    }
  }
  return doc.body.innerHTML
}
