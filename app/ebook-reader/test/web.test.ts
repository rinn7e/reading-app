/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

// The cases the Worker and the app hold too
import cases from '../../../package/reader-ui/test/fixture/book-sources.json'
import {
  EMPTY_WEB,
  bookIdOf,
  checkBookUrl,
  decodeWeb,
  fileNameOf,
  isDeadLink,
  isDeadLinkError,
  urlOf,
  webBooksOf,
  withLink,
  withWebBook,
  withoutWebBook,
} from '../src/renderer/web'
import { DEAD_LINK } from '../src/shared/api'

const ID = 'url:0123456789abcdef'
const BOOK = { id: ID, url: 'https://example.org/a.epub', size: null }

describe('a book of the web', () => {
  it('is taken only from an https address of a public host', () => {
    expect(checkBookUrl(' https://example.org/a.epub ')).toEqual({
      _tag: 'Url',
      url: 'https://example.org/a.epub',
    })
    for (const refused of [
      'http://example.org/a.epub',
      'https://localhost/a.epub',
      'https://nas/a.epub',
      'https://192.168.1.2/a.epub',
      'https://[::1]/a.epub',
      'ftp://example.org/a.epub',
      'example.org/a.epub',
      // As the Worker refuses them, so it downloads on the web too
      'https://example.org:8443/a.epub',
      'https://me:secret@example.org/a.epub',
    ]) {
      expect(checkBookUrl(refused)._tag, refused).toBe('Refused')
    }
    // The usual port, written out, is the usual port
    expect(checkBookUrl('https://example.org:443/a.epub')._tag).toBe('Url')
    const plain = checkBookUrl('http://example.org/a.epub')
    expect(plain._tag === 'Refused' && plain.error).toMatch(/https/)
  })

  it('is refused with why for a link that names no book, a folder of Google Drive', () => {
    for (const { url, refusal } of cases.links) {
      const checked = checkBookUrl(url)
      expect(checked._tag === 'Refused' ? checked.error : null, url).toBe(
        refusal,
      )
    }
  })

  it('is in the library from its adding to its removal', () => {
    const added = withWebBook(EMPTY_WEB, BOOK, 10)
    expect(webBooksOf(added)).toEqual([BOOK])
    expect(urlOf(added, ID)).toBe(BOOK.url)
    const removed = withoutWebBook(added, ID, 20)
    expect(webBooksOf(removed)).toEqual([])
    expect(urlOf(removed, ID)).toBeNull()
    // A book not of the web is left as it is
    expect(withoutWebBook(added, 'drive:x', 30)).toBe(added)
  })

  it('shows a dead link once a download found it, until one works again', () => {
    const added = withWebBook(EMPTY_WEB, BOOK, 10)
    expect(isDeadLink(added, ID)).toBe(false)
    const dead = withLink(added, ID, true, 20)
    expect(isDeadLink(dead, ID)).toBe(true)
    expect(isDeadLink(withLink(dead, ID, false, 30), ID)).toBe(false)
    expect(isDeadLinkError(`${DEAD_LINK} (the server answered 404)`)).toBe(true)
    expect(isDeadLinkError('Cannot reach example.org')).toBe(false)
  })

  it('reads none from what it cannot read', () => {
    expect(decodeWeb(null)).toEqual(EMPTY_WEB)
    expect(decodeWeb('{')).toEqual(EMPTY_WEB)
    expect(decodeWeb('{"books":1}')).toEqual(EMPTY_WEB)
  })
})

describe('the name of a book of the web', () => {
  const URL = 'https://books.example.org/frankenstein.epub'

  it('is its id from its URL, as the app makes it', async () => {
    // `book_id` of `web.rs` gives this id to this URL
    expect(await bookIdOf(URL)).toBe('url:fe7767be77afd8d4')
  })

  it('is the file name of its URL, or its host', () => {
    expect(fileNameOf(URL)).toBe('frankenstein.epub')
    expect(fileNameOf('https://example.org/books/Le%20Rouge.epub?x=1')).toBe(
      'Le Rouge.epub',
    )
    expect(fileNameOf('https://example.org/')).toBe('example.org')
    // As the app names them, a link of Google Drive naming no file
    for (const { url, name } of cases.names) {
      expect(fileNameOf(url), url).toBe(name)
    }
  })
})
