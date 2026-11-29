/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */

// The sentence guide of the reader: every other sentence of an article is
// marked (`<span class="sentence-alt">`), so the eye sees at a glance where
// a sentence starts and ends. A sentence may run across italics and links:
// its text nodes are walked in order, and each block (a paragraph, an item,
// a quote) starts again with a plain sentence

const BLOCKS = new Set([
  'p',
  'li',
  'blockquote',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'figcaption',
  'dd',
  'dt',
  'td',
  'th',
  'div',
  'section',
  'article',
])

// The end of a sentence: its stop, any closing quote or bracket, then the
// space before the next sentence, which starts with a capital, a digit or an
// opening quote
const BOUNDARY = /([.!?…]+["'”’)\]]*)(\s+)(?=["'“‘([]?[\p{Lu}\p{N}])/gu

// The parts of a text between sentence ends: each but the last ends a
// sentence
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

const blockOf = (node: Node): Node | null => {
  for (
    let parent = node.parentNode;
    parent !== null;
    parent = parent.parentNode
  ) {
    if (
      parent.nodeType === Node.ELEMENT_NODE &&
      BLOCKS.has((parent as Element).localName)
    ) {
      return parent
    }
  }
  return null
}

// The HTML with every other sentence of each block marked. Code is left as
// it is
export const markSentences = (html: string): string => {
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
  let block: Node | null = null
  let odd = false
  // Whether the next text starts a sentence (the start of a block, or after
  // the end of one), so the spaces before it stay out of its mark
  let atStart = true
  for (const text of texts) {
    const here = blockOf(text)
    if (here !== block) {
      block = here
      odd = false
      atStart = true
    }
    const parts = splitSentences(text.data)
    const fragment = doc.createDocumentFragment()
    parts.forEach((part, index) => {
      if (part !== '') {
        if (odd) {
          // The spaces before and after a sentence stay out of its mark;
          // the spaces inside it, next to italics or a link, keep it whole
          const ends = index < parts.length - 1
          const [, before = '', words = '', after = ''] =
            /^(\s*)([\s\S]*?)(\s*)$/.exec(part) ?? []
          const lead = atStart ? before : ''
          const trail = ends ? after : ''
          const marked = `${atStart ? '' : before}${words}${ends ? '' : after}`
          const span = doc.createElement('span')
          span.className = 'sentence-alt'
          span.textContent = marked
          fragment.append(
            ...[lead, span, trail].filter((piece) => piece !== ''),
          )
        } else {
          fragment.append(doc.createTextNode(part))
        }
      }
      // A part that ends a sentence hands the next one the other look
      if (index < parts.length - 1) {
        odd = !odd
        atStart = true
      } else if (part.trim() !== '') {
        atStart = false
      }
    })
    text.replaceWith(fragment)
  }
  return doc.body.innerHTML
}
