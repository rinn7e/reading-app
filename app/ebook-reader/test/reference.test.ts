/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { type Epub, type TocEntry } from '../src/renderer/epub/epub'
import { referenceKey, referenceText } from '../src/renderer/reference'

const entry = (
  label: string,
  path: string | null,
  children: TocEntry[] = [],
): TocEntry => ({
  label,
  runs: [{ text: label, bold: false, italic: false }],
  path,
  fragment: null,
  children,
  added: false,
})

const epub: Epub = {
  title: 'A Short Book',
  author: 'Ann Author',
  chapters: ['OEBPS/title.xhtml', 'OEBPS/text/one.xhtml', 'OEBPS/notes.xhtml'],
  toc: [
    entry('Title page', 'OEBPS/title.xhtml'),
    entry('Part one', null, [entry('One', 'OEBPS/text/one.xhtml')]),
  ],
  names: [],
  mediaTypes: {},
}

describe('a reference to the chapter on screen', () => {
  it('names the book, the chapter by its entry, both files and how to read the chapter from the zip', () => {
    expect(
      referenceText({
        epub,
        chapter: 1,
        target: { _tag: 'Progress', progress: 0.42 },
        path: '/Users/reader/Books/A Short Book.epub',
        isFolder: false,
      }),
    ).toBe(
      [
        'Book: A Short Book by Ann Author',
        'Chapter 2 of 3: One, about 42% down',
        'Book file: /Users/reader/Books/A Short Book.epub (an EPUB, a zip)',
        'Chapter file in the book: OEBPS/text/one.xhtml',
        "Read it with: unzip -p '/Users/reader/Books/A Short Book.epub' 'OEBPS/text/one.xhtml'",
      ].join('\n'),
    )
  })

  it('reads a book kept as a folder where it is, with the place a link went to', () => {
    const text = referenceText({
      epub: { ...epub, author: null },
      chapter: 1,
      target: { _tag: 'Fragment', id: 'later' },
      path: "/Users/reader/Apple Books/Reader's Notes.epub",
      isFolder: true,
    })
    expect(text).toContain('Book: A Short Book\n')
    expect(text).toContain('(an EPUB kept as a folder)')
    expect(text).toContain(
      'Chapter file in the book: OEBPS/text/one.xhtml#later',
    )
    // An apostrophe in the path stays quoted for the shell
    expect(text).toContain(
      "Read it with: cat '/Users/reader/Apple Books/Reader'\\''s Notes.epub/OEBPS/text/one.xhtml'",
    )
  })

  it('leaves out the label of a chapter no entry opens, and the place at its top', () => {
    const text = referenceText({
      epub,
      chapter: 2,
      target: { _tag: 'Top' },
      path: '/b.epub',
      isFolder: false,
    })
    expect(text).toContain('Chapter 3 of 3\n')
  })

  it('is keyed by the book and its chapter', () => {
    expect(referenceKey({ id: 'a', chapter: 2 })).toBe('a:2')
  })
})
