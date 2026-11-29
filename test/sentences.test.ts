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

  it('does not end a sentence at an abbreviation or an initial', () => {
    expect(splitSentences('When Dr. Phil sells it. We laugh.')).toEqual([
      'When Dr. Phil sells it.',
      ' We laugh.',
    ])
    expect(splitSentences('By J. K. Rowling, in the U.S. Army. Then.')).toEqual(
      ['By J. K. Rowling, in the U.S. Army.', ' Then.'],
    )
    // A sentence that ends with a long word still ends
    expect(splitSentences('It was Rome. Then')).toEqual([
      'It was Rome.',
      ' Then',
    ])
  })

  it('puts each sentence of a paragraph on its own line, behind a dot', () => {
    expect(breakSentences('<p>One. Two. Three.</p>')).toBe(
      '<p><span class="sentence-mark" aria-hidden="true">•</span>One.<br><span class="sentence-mark" aria-hidden="true">•</span>Two.<br><span class="sentence-mark" aria-hidden="true">•</span>Three.</p>',
    )
  })

  it('keeps a sentence whole across its italics and links', () => {
    expect(
      breakSentences('<p>One. Two <em>has italics</em> in it. Three.</p>'),
    ).toBe(
      '<p><span class="sentence-mark" aria-hidden="true">•</span>One.<br><span class="sentence-mark" aria-hidden="true">•</span>Two <em>has italics</em> in it.<br><span class="sentence-mark" aria-hidden="true">•</span>Three.</p>',
    )
  })

  it('gives each paragraph its dots, lines alone outside one, code as it is', () => {
    expect(
      breakSentences(
        '<p>Ann. Bob.</p><p>Cat.</p><li>Dan. Eve.</li><pre>x. Y.</pre>',
      ),
    ).toBe(
      '<p><span class="sentence-mark" aria-hidden="true">•</span>Ann.<br><span class="sentence-mark" aria-hidden="true">•</span>Bob.</p><p><span class="sentence-mark" aria-hidden="true">•</span>Cat.</p><li>Dan.<br>Eve.</li><pre>x. Y.</pre>',
    )
  })
})
