/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */

// The text of a piece of HTML in paragraphs: one per block (paragraph,
// heading, item, quote, code), a blank line between them, for copying an
// article as plain text
const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, figcaption'

export const htmlToParagraphs = (html: string): string => {
  const body = new DOMParser().parseFromString(html, 'text/html').body
  // The innermost blocks alone, so a quote of paragraphs is read once
  const blocks = Array.from(body.querySelectorAll(BLOCKS)).filter(
    (block) => block.querySelector(BLOCKS) === null,
  )
  const clean = (text: string | null) =>
    (text ?? '').replace(/[ \t\r\n]+/g, ' ').trim()
  const paragraphs = (
    blocks.length > 0
      ? blocks.map((block) =>
          block.localName === 'pre'
            ? (block.textContent ?? '').trim()
            : clean(block.textContent),
        )
      : [clean(body.textContent)]
  ).filter((text) => text !== '')
  return paragraphs.join('\n\n')
}
