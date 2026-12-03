/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import {
  type Bookmark,
  NO_BOOKMARKS,
  bookmarkOf,
  mergeBookmarks,
  shownBookmarks,
  withBookmark,
  withBookmarkName,
  withoutBookmark,
} from '../src/renderer/bookmark'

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
