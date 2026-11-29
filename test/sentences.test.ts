/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { describe, expect, it } from 'vitest'

import { markSentences, splitSentences } from '../src/common/html/sentences'

describe('the sentence guide', () => {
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

  it('marks every other sentence, spaces left out of the mark', () => {
    expect(markSentences('<p>One. Two. Three. Four.</p>')).toBe(
      '<p>One. <span class="sentence-alt">Two.</span> Three. <span class="sentence-alt">Four.</span></p>',
    )
  })

  it('carries a sentence across italics and links', () => {
    expect(
      markSentences('<p>One. Two <em>has italics</em> in it. Three.</p>'),
    ).toBe(
      '<p>One. <span class="sentence-alt">Two </span><em><span class="sentence-alt">has italics</span></em><span class="sentence-alt"> in it.</span> Three.</p>',
    )
  })

  it('starts each paragraph plain, and leaves code alone', () => {
    expect(markSentences('<p>A. B.</p><p>C. D.</p><pre>x. Y.</pre>')).toBe(
      '<p>A. <span class="sentence-alt">B.</span></p><p>C. <span class="sentence-alt">D.</span></p><pre>x. Y.</pre>',
    )
  })
})
