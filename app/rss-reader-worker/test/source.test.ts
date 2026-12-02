/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { downloadUrlOf, refusedBy } from '../src/source'
// The cases the apps hold too (`web.rs`)
import cases from './fixture/book-sources.json'

describe('the sources of books', () => {
  it('downloads a book of Gutenberg from its mirror, and asks Standard Ebooks as its button does', () => {
    for (const { from, to } of cases.downloads) {
      expect(downloadUrlOf(new URL(from)).href, from).toBe(to)
    }
  })

  it('names the site that refused, and says when the apps may still get the book', () => {
    for (const { host, status, server, text } of cases.refusals) {
      expect(refusedBy(host, status, server)).toBe(text)
    }
  })
})
