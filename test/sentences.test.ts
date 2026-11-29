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

  it('puts each sentence of a paragraph on its own line, behind a dash', () => {
    expect(breakSentences('<p>One. Two. Three.</p>')).toBe(
      '<p><span class="sentence-mark" aria-hidden="true">–</span>One.<br><span class="sentence-mark" aria-hidden="true">–</span>Two.<br><span class="sentence-mark" aria-hidden="true">–</span>Three.</p>',
    )
  })

  it('keeps a sentence whole across its italics and links', () => {
    expect(
      breakSentences('<p>One. Two <em>has italics</em> in it. Three.</p>'),
    ).toBe(
      '<p><span class="sentence-mark" aria-hidden="true">–</span>One.<br><span class="sentence-mark" aria-hidden="true">–</span>Two <em>has italics</em> in it.<br><span class="sentence-mark" aria-hidden="true">–</span>Three.</p>',
    )
  })

  it('gives each paragraph its dashes, lines alone outside one, code as it is', () => {
    expect(
      breakSentences('<p>A. B.</p><p>C.</p><li>D. E.</li><pre>x. Y.</pre>'),
    ).toBe(
      '<p><span class="sentence-mark" aria-hidden="true">–</span>A.<br><span class="sentence-mark" aria-hidden="true">–</span>B.</p><p><span class="sentence-mark" aria-hidden="true">–</span>C.</p><li>D.<br>E.</li><pre>x. Y.</pre>',
    )
  })
})
