/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import {
  asksTheLinkItself,
  downloadUrlOf,
  driveRefusalOf,
  linkRefusalOf,
  refusedBy,
} from '../src/web/source'
// The cases the apps hold too (`web.rs`)
import cases from './fixture/book-sources.json'

describe('the sources of books', () => {
  it('downloads a book of Gutenberg from its mirror, asks Standard Ebooks as its button does, and a file of Google Drive at its direct download', () => {
    for (const { from, to, linkItself } of cases.downloads) {
      expect(downloadUrlOf(new URL(from)).href, from).toBe(to)
      expect(asksTheLinkItself(new URL(from)), from).toBe(linkItself)
    }
  })

  it('refuses a link of a folder of Google Drive before asking it', () => {
    for (const { url, refusal } of cases.links) {
      expect(linkRefusalOf(new URL(url)), url).toBe(refusal)
    }
  })

  it('says why Google Drive did not give a file', () => {
    for (const { at, status, page, refusal } of cases.drive) {
      expect(driveRefusalOf(new URL(at), status, page), at).toBe(refusal)
    }
  })

  it('names the site that refused, and says when the apps may still get the book', () => {
    for (const { host, status, server, text } of cases.refusals) {
      expect(refusedBy(host, status, server)).toBe(text)
    }
  })
})
