/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { describe, expect, it } from 'vitest'

import { breakSentences, splitSentences } from '../src/common/html/sentences'

describe('one sentence per line', () => {
  it('splits a text at the end of each sentence', () => {
    expect(splitSentences('One. Two! "Three?" Four')).toEqual([
      'One.',
      ' Two!',
      ' "Three?"',
      ' Four',
    ])
    // No split before a word in lower case (an abbreviation, a list)
    expect(splitSentences('Use e.g. this one. Then')).toEqual([
      'Use e.g. this one.',
      ' Then',
    ])
  })

  it('breaks the line after each sentence, the space giving way', () => {
    expect(breakSentences('<p>One. Two. Three.</p>')).toBe(
      '<p>One.<br>Two.<br>Three.</p>',
    )
  })

  it('keeps a sentence whole across its italics and links', () => {
    expect(
      breakSentences('<p>One. Two <em>has italics</em> in it. Three.</p>'),
    ).toBe('<p>One.<br>Two <em>has italics</em> in it.<br>Three.</p>')
  })

  it('leaves the paragraphs and code as they are', () => {
    expect(breakSentences('<p>A. B.</p><p>C.</p><pre>x. Y.</pre>')).toBe(
      '<p>A.<br>B.</p><p>C.</p><pre>x. Y.</pre>',
    )
  })
})
