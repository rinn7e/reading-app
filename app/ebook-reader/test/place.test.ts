/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  NO_BOOKMARKS,
  bookmarkOnScreen,
  withBookmark,
} from '../src/renderer/bookmark'
import { findText, placeAtTop } from '../src/renderer/place'

const wordsAtTop = (area: Element, barsHeight: number): string =>
  placeAtTop(area, barsHeight)?.words ?? ''

// A chapter on screen, each paragraph 20 px tall, laid out from the top of
// the window: jsdom lays out nothing, so each word is placed by the
// paragraph it is in
const chapter = (paragraphs: string[], top: number): HTMLElement => {
  const area = document.createElement('div')
  area.innerHTML = `<span>The title</span><div class="article-content">${paragraphs
    .map((text) => `<p>${text}</p>`)
    .join('')}</div>`
  area.getBoundingClientRect = () => new DOMRect(0, top, 300, 600)
  document.body.append(area)
  return area
}

beforeEach(() => {
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value(this: Range) {
      const paragraph = this.startContainer.parentElement
      const index = Array.from(
        paragraph?.parentElement?.children ?? [],
      ).indexOf(paragraph ?? document.body)
      return new DOMRect(0, index * 20, 10, 20)
    },
  })
})

afterEach(() => {
  Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
  document.body.replaceChildren()
})

describe('the place of a bookmark', () => {
  const text = [
    'One two three.',
    'Four five six seven eight nine ten eleven twelve thirteen fourteen.',
    'Under the bars.',
  ]

  it('keeps the first words of the text at the top of the screen', () => {
    // The first paragraph scrolled out above the screen, the second at its
    // top: its next twelve words
    expect(wordsAtTop(chapter(text, 20), 0)).toBe(
      'Four five six seven eight nine ten eleven twelve thirteen fourteen. Under',
    )
    // A line half cut off by the top is not the place: the next line is
    expect(wordsAtTop(chapter(text, 25), 0)).toBe('Under the bars.')
    // From the top, the first words of the chapter, not its title
    expect(wordsAtTop(chapter(text, 0), 0).split(' ').slice(0, 4)).toEqual([
      'One',
      'two',
      'three.',
      'Four',
    ])
    // Under the bars of a phone
    expect(wordsAtTop(chapter(text, 5), 20)).toBe('Under the bars.')
    // Past the end, none
    expect(placeAtTop(chapter(text, 100), 0)).toBeNull()
  })

  it('is kept at the progress that puts its first word at the top, as a jump does', () => {
    const area = chapter(text, 15)
    Object.defineProperty(area, 'scrollHeight', { get: () => 1600 })
    Object.defineProperty(area, 'clientHeight', { get: () => 600 })
    Object.defineProperty(area, 'scrollTop', { get: () => 500 })
    // The second paragraph is 20 px down the window, 5 px under the top of
    // the area: the progress that puts it there
    expect(placeAtTop(area, 0)?.progress).toBe((20 - 15 + 500) / 1000)
    // Under bars 20 px tall, the third paragraph at 40 px
    expect(placeAtTop(area, 20)?.progress).toBe((40 - 15 + 500 - 20) / 1000)
  })

  it('makes a bookmark the place on screen shows, with the top line half cut off', () => {
    // The first paragraph cut off by the top of the area at 10 px
    const area = chapter(text, 10)
    Object.defineProperty(area, 'scrollHeight', { get: () => 1600 })
    Object.defineProperty(area, 'clientHeight', { get: () => 600 })
    Object.defineProperty(area, 'scrollTop', { get: () => 500 })
    const place = placeAtTop(area, 0)
    expect(place?.words.startsWith('Four')).toBe(true)
    const marks = withBookmark(NO_BOOKMARKS, 'a', {
      chapter: 1,
      progress: place?.progress ?? -1,
      words: place?.words ?? '',
      name: null,
      at: 1,
    })
    // Where the screen is, as the reader measures it at that scroll
    expect(
      bookmarkOnScreen(
        marks,
        1,
        { progress: 500 / 1000, span: 600 / 1600 },
        null,
      ),
    ).toBe('a')
  })

  it('finds its words again, whatever their case and accents, nearest to its progress', () => {
    const area = chapter(
      ['Café au lait.', 'Then nothing.', 'Café au lait again.', 'The end.'],
      0,
    )
    const placeOf = (found: Range | null) =>
      found?.startContainer.parentElement?.textContent
    expect(placeOf(findText(area, 'cafe AU lait', 0))).toBe('Café au lait.')
    expect(placeOf(findText(area, 'cafe AU lait', 0.8))).toBe(
      'Café au lait again.',
    )
    expect(findText(area, 'not in the book', 0)).toBeNull()
    expect(findText(area, '', 0)).toBeNull()
  })
})
