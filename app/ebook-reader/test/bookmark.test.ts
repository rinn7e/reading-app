/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import {
  type Bookmark,
  NO_BOOKMARKS,
  bookmarkOf,
  bookmarkOnScreen,
  mergeBookmarks,
  minutesLeft,
  shownBookmarks,
  shownTo,
  withBookmark,
  withBookmarkName,
  withoutBookmark,
  wordsOf,
} from '../src/renderer/bookmark'
import { minutesText } from '../src/renderer/progress'

const mark = (change: Partial<Bookmark> = {}): Bookmark => ({
  chapter: 1,
  progress: 0.4,
  words: 'It was a dark and stormy night',
  name: null,
  at: 10,
  ...change,
})

describe('the bookmarks of a book', () => {
  it('show in reading order, and a removed one no more', () => {
    const marks = withBookmark(
      withBookmark(
        withBookmark(NO_BOOKMARKS, 'c', mark({ chapter: 2, progress: 0 })),
        'b',
        mark({ progress: 0.7 }),
      ),
      'a',
      mark(),
    )
    expect(shownBookmarks(marks).map(({ id }) => id)).toEqual(['a', 'b', 'c'])
    const removed = withoutBookmark(marks, 'b', 20)
    expect(shownBookmarks(removed).map(({ id }) => id)).toEqual(['a', 'c'])
    expect(bookmarkOf(removed, 'b')).toBeNull()
    expect(removed.removed).toEqual({ b: 20 })
  })

  it('are renamed with a trimmed name, an empty one showing the words again', () => {
    const marks = withBookmark(NO_BOOKMARKS, 'a', mark())
    const named = withBookmarkName(marks, 'a', '  The storm  ', 30)
    expect(bookmarkOf(named, 'a')).toEqual(mark({ name: 'The storm', at: 30 }))
    expect(bookmarkOf(withBookmarkName(named, 'a', ' ', 40), 'a')?.name).toBe(
      null,
    )
    // One removed is not renamed back
    expect(withBookmarkName(NO_BOOKMARKS, 'a', 'X', 50)).toEqual(NO_BOOKMARKS)
  })

  it('merge the same whichever side merges, the later change winning', () => {
    const here = withBookmark(NO_BOOKMARKS, 'a', mark())
    const renamed = withBookmarkName(here, 'a', 'Later', 30)
    const removed = withoutBookmark(here, 'a', 20)
    const merge = (x: typeof here, y: typeof here) => {
      const xy = mergeBookmarks(x, y)
      expect(mergeBookmarks(y, x)).toEqual(xy)
      return xy
    }
    expect(merge(here, renamed)).toEqual(renamed)
    // Removed after it was made: gone, its removal kept
    expect(merge(here, removed)).toEqual({ kept: {}, removed: { a: 20 } })
    // Renamed after its removal: back, as the later change
    expect(shownBookmarks(merge(renamed, removed))).toEqual([
      { id: 'a', bookmark: mark({ name: 'Later', at: 30 }) },
    ])
    // Two changes at one time: the same one on both sides
    const other = withBookmarkName(here, 'a', 'Other', 30)
    expect(merge(renamed, other)).toEqual(merge(other, renamed))
  })
})

describe('the place on screen', () => {
  it('has the bookmark whose place is on the screen', () => {
    const marks = withBookmark(NO_BOOKMARKS, 'a', mark())
    // The screen shows a tenth of the chapter: 0.111 of its room
    expect(bookmarkOnScreen(marks, 1, { progress: 0.4, span: 0.1 }, null)).toBe(
      'a',
    )
    expect(
      bookmarkOnScreen(marks, 1, { progress: 0.35, span: 0.1 }, null),
    ).toBe('a')
    expect(
      bookmarkOnScreen(marks, 1, { progress: 0.25, span: 0.1 }, null),
    ).toBe(null)
    // Scrolled back a little past it, by a rounding of the browser
    expect(
      bookmarkOnScreen(marks, 1, { progress: 0.401, span: 0.1 }, null),
    ).toBe('a')
    expect(
      bookmarkOnScreen(marks, 1, { progress: 0.45, span: 0.1 }, null),
    ).toBe(null)
    expect(bookmarkOnScreen(marks, 2, { progress: 0.4, span: 0.1 }, null)).toBe(
      null,
    )
    // The one the reader went to, while it has not scrolled since, though
    // a bigger text moved its progress
    expect(
      bookmarkOnScreen(
        marks,
        1,
        { progress: 0.7, span: 0.1 },
        'It was a dark and stormy night',
      ),
    ).toBe('a')
    expect(
      bookmarkOnScreen(marks, 2, { progress: 0.7, span: 0.1 }, mark().words),
    ).toBe(null)
    // A chapter that fits shows each of its bookmarks
    expect(bookmarkOnScreen(marks, 1, { progress: 0, span: 1 }, null)).toBe('a')
  })

  it('is as far down as the bottom of the screen', () => {
    expect(shownTo({ progress: 0, span: 0.1 })).toBe(0.1)
    expect(shownTo({ progress: 1, span: 0.1 })).toBe(1)
    expect(shownTo({ progress: 0.5, span: 0.2 })).toBeCloseTo(0.6)
    expect(shownTo({ progress: 0, span: 1 })).toBe(1)
  })
})

describe('the time left in a chapter', () => {
  it('counts the words of its text, not its markup', () => {
    expect(
      wordsOf({
        html: '<style>p { color: red }</style><p class="x">It&apos;s one, <em>two</em> — three&nbsp;four.</p>',
      }),
    ).toBe(5)
  })

  it('is the words below the screen at 250 a minute, at least one while any is left', () => {
    expect(minutesLeft(2500, { progress: 0, span: 0 })).toBe(10)
    expect(minutesLeft(2500, { progress: 0.5, span: 0 })).toBe(5)
    expect(minutesLeft(2500, { progress: 0.99, span: 0.01 })).toBe(1)
    expect(minutesLeft(2500, { progress: 1, span: 0.1 })).toBe(0)
    expect(minutesText(8)).toBe('8 min left in chapter')
    expect(minutesText(0)).toBe('End of chapter')
  })
})
