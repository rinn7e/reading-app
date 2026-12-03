/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type Store } from 'reader-ui/store'
import { describe, expect, it } from 'vitest'

import { type Epub, type TocEntry } from '../src/renderer/epub/epub'
import {
  type Book,
  CONTENTS_TOP,
  START,
  contentsTargetOf,
  countedChapters,
  entryOfPlace,
  hasPlace,
  isEntryUnread,
  lastReadEntryOf,
  lastReadOf,
  loadLibrary,
  mergeBook,
  saveLibrary,
  unreadCount,
  withBookRead,
  withChapterRead,
  withContentsScroll,
  withPlace,
} from '../src/renderer/library'

const bookWith = (
  read: number[],
  chapters: number[] | null = [0, 1, 2, 3],
): Book => ({
  id: 'a',
  title: 'A',
  author: null,
  addedAt: 0,
  position: START,
  read,
  marks: {},
  chapters,
  contentsScroll: CONTENTS_TOP,
  bookmarks: { kept: {}, removed: {} },
})

const epub: Epub = {
  title: 'A',
  author: null,
  chapters: ['one.xhtml', 'two.xhtml', 'three.xhtml', 'four.xhtml'],
  toc: [],
  names: [],
  mediaTypes: {},
}

const entry = (
  path: string | null,
  children: TocEntry[] = [],
  fragment: string | null = null,
): TocEntry => ({
  label: path ?? 'Part',
  runs: [{ text: path ?? 'Part', bold: false, italic: false }],
  path,
  fragment,
  children,
  added: false,
})

describe('the chapters read', () => {
  it('marks a chapter read or not read, in order and once', () => {
    const read = withChapterRead(
      withChapterRead(bookWith([]), 2, true, 10),
      0,
      true,
      20,
    )
    expect(read.read).toEqual([0, 2])
    expect(withChapterRead(read, 2, true, 30)).toBe(read)
    expect(withChapterRead(read, 2, false, 30).read).toEqual([0])
  })

  it('keeps when each chapter was last marked, read or not read', () => {
    const read = withChapterRead(bookWith([]), 2, true, 10)
    expect(read.marks).toEqual({ 2: 10 })
    // The same mark again changes nothing, its time neither
    expect(withChapterRead(read, 2, true, 20).marks).toEqual({ 2: 10 })
    expect(withChapterRead(read, 2, false, 30).marks).toEqual({ 2: 30 })
  })

  it('marks every chapter of a book, the ones not counted too', () => {
    const all = withBookRead(bookWith([1], [1, 2]), 4, true, 10)
    expect(all.read).toEqual([0, 1, 2, 3])
    // Chapter 1 was read already: its mark keeps its time
    expect(all.marks).toEqual({ 0: 10, 2: 10, 3: 10 })
    const none = withBookRead(all, 4, false, 20)
    expect(none.read).toEqual([])
    expect(none.marks).toEqual({ 0: 20, 1: 20, 2: 20, 3: 20 })
  })

  it('keeps when a place was reached, unless it is the same place', () => {
    const moved = withPlace(bookWith([]), { chapter: 2, progress: 0.5 }, 10)
    expect(moved.position).toEqual({ chapter: 2, progress: 0.5, at: 10 })
    expect(withPlace(moved, { chapter: 2, progress: 0.5 }, 20)).toBe(moved)
  })

  it('counts the chapters not read yet, once they are counted', () => {
    expect(unreadCount(bookWith([0, 2]), true)).toBe(2)
    expect(unreadCount(bookWith([0, 1, 2, 3]), true)).toBe(0)
    expect(unreadCount(bookWith([0], null), true)).toBeNull()
  })

  it('counts only the chapters counted, whatever else was read', () => {
    // A cover before the contents and a chapter in two files: the files
    // the contents skip never keep a finished book from showing finished
    expect(unreadCount(bookWith([1, 3], [1, 3]), true)).toBe(0)
    expect(unreadCount(bookWith([0, 2, 9], [1, 3]), true)).toBe(2)
  })

  it('counts over the chapters the contents of the book name while the app adds none', () => {
    const counted = { ...bookWith([1]), ownChapters: [0, 2] }
    expect(unreadCount(counted, true)).toBe(3)
    expect(unreadCount(counted, false)).toBe(2)
    // Kept before the setting: over every chapter until read again
    expect(unreadCount(bookWith([1]), false)).toBe(3)
  })
})

describe('a book kept by two tabs', () => {
  it('keeps the chapters its own contents name, counted by either tab', () => {
    const counted = { ...bookWith([0]), ownChapters: [1, 3] }
    expect(mergeBook(counted, bookWith([1])).ownChapters).toEqual([1, 3])
    expect(mergeBook(bookWith([1]), counted).ownChapters).toEqual([1, 3])
    expect(mergeBook(bookWith([1]), bookWith([0])).ownChapters).toBeUndefined()
  })
})

describe('the chapters counted', () => {
  it('are the ones the contents name, once each and in order', () => {
    const named: Epub = {
      ...epub,
      toc: [
        entry(null, [entry('four.xhtml'), entry('two.xhtml')]),
        entry('two.xhtml', [], 'part-2'),
        entry('notes.xhtml'),
      ],
    }
    expect(countedChapters(named)).toEqual([1, 3])
  })

  it('are every chapter of a book whose contents name none', () => {
    expect(countedChapters(epub)).toEqual([0, 1, 2, 3])
    expect(countedChapters({ ...epub, toc: [entry('notes.xhtml')] })).toEqual([
      0, 1, 2, 3,
    ])
  })
})

describe('an entry of the contents not read yet', () => {
  it('follows its chapter, shared by the places in it', () => {
    expect(isEntryUnread(epub, [1], entry('two.xhtml'))).toBe(false)
    expect(isEntryUnread(epub, [1], entry('two.xhtml', [], 'part-2'))).toBe(
      false,
    )
    expect(isEntryUnread(epub, [1], entry('three.xhtml'))).toBe(true)
  })

  it('is a heading with any entry under it not read', () => {
    const part = entry(null, [
      entry('one.xhtml'),
      entry(null, [entry('three.xhtml')]),
    ])
    expect(isEntryUnread(epub, [0], part)).toBe(true)
    expect(isEntryUnread(epub, [0, 2], part)).toBe(false)
    // A heading with nothing to read under it
    expect(isEntryUnread(epub, [], entry(null))).toBe(false)
  })

  it('is never a file that is not a chapter', () => {
    expect(isEntryUnread(epub, [], entry('notes.xhtml'))).toBe(false)
  })
})

describe('the library kept', () => {
  it('comes back with the chapters read and counted', () => {
    const kept = new Map<string, string>()
    const store: Store = {
      read: (key) => kept.get(key) ?? null,
      write: (key, value) => {
        kept.set(key, JSON.stringify(value))
      },
      remove: (key) => {
        kept.delete(key)
      },
    }
    const books = [bookWith([0, 2], [0, 1, 2]), { ...bookWith([]), id: 'b' }]
    saveLibrary(store, books)
    expect(loadLibrary(store)).toEqual(books)
  })
})

describe('what was read last', () => {
  const placed = (id: string, chapter: number, at: number): Book => ({
    ...bookWith([]),
    id,
    position: { chapter, progress: 0.5, at },
  })

  it('is the book of the latest place reached', () => {
    expect(lastReadOf([placed('a', 1, 5), placed('b', 0, 9)])).toBe('b')
    expect(lastReadOf([placed('a', 1, 5), placed('b', 0, 0)])).toBe('a')
    // No place reached at a known time: none
    expect(lastReadOf([placed('a', 1, 0), bookWith([])])).toBeNull()
    expect(lastReadOf([])).toBeNull()
  })

  it('is a place for a book the reader moved in, also before places had a time', () => {
    expect(hasPlace(bookWith([]))).toBe(false)
    expect(hasPlace(placed('a', 0, 5))).toBe(true)
    expect(hasPlace(placed('a', 2, 0))).toBe(true)
  })

  it('is the deepest entry of the chapter of the place, or the entry before a chapter the contents skip', () => {
    const toc = [
      entry('one.xhtml'),
      entry(null, [
        entry('two.xhtml', [
          entry('two.xhtml', [], 'a'),
          entry('two.xhtml', [], 'b'),
        ]),
      ]),
      entry('four.xhtml'),
    ]
    expect(entryOfPlace(epub, toc, 0)).toEqual([0])
    // The first of the deepest entries of the chapter
    expect(entryOfPlace(epub, toc, 1)).toEqual([1, 0, 0])
    // The third file is not named: it belongs to the entries of the second
    expect(entryOfPlace(epub, toc, 2)).toEqual([1, 0, 0])
    expect(entryOfPlace(epub, toc, 3)).toEqual([2])
    // Before every entry, or contents that name no chapter: none
    expect(entryOfPlace(epub, [entry('three.xhtml')], 0)).toBeNull()
    expect(entryOfPlace(epub, [entry(null), entry('gone.xhtml')], 1)).toBeNull()
  })

  it('is the entry of the place reached, none for a book not moved in or not kept', () => {
    const shown = { ...epub, toc: [entry('one.xhtml'), entry('three.xhtml')] }
    expect(lastReadEntryOf(shown, placed('a', 2, 5))).toEqual([1])
    expect(lastReadEntryOf(shown, bookWith([]))).toBeNull()
    expect(lastReadEntryOf(shown, undefined)).toBeNull()
  })

  it('keeps the scroll of the contents with when it was made, the same scroll as it was', () => {
    const scrolled = withContentsScroll(bookWith([]), 0.4, 10)
    expect(scrolled.contentsScroll).toEqual({ progress: 0.4, at: 10 })
    expect(withContentsScroll(scrolled, 0.4, 20)).toBe(scrolled)
  })
})

describe('the entry the contents scroll to', () => {
  // The second chapter is named by a heading and by an entry under it
  const toc = [
    entry('one.xhtml'),
    entry('two.xhtml', [entry('two.xhtml', [], 'a'), entry('three.xhtml')]),
    entry('four.xhtml'),
  ]
  const shown = { ...epub, toc }

  it('is the first entry of the chapter on screen, in reading order', () => {
    expect(contentsTargetOf(shown, 1, null)).toEqual([1])
    expect(contentsTargetOf(shown, 2, null)).toEqual([1, 1])
  })

  it('wins over the Last read entry when they differ', () => {
    // A place reached elsewhere, before the place of the chapter on screen
    // is saved, or synced from another device
    expect(contentsTargetOf(shown, 3, [0])).toEqual([2])
  })

  it('is the entry a chapter the contents skip belongs to', () => {
    // The contents of the book alone (`shownContents`): the entry before
    const skipped = { ...shown, chapters: [...shown.chapters, 'five.xhtml'] }
    expect(contentsTargetOf(skipped, 4, [1, 1])).toEqual([2])
    // A chapter before every entry belongs to none
    const before = { ...shown, chapters: ['zero.xhtml', ...shown.chapters] }
    expect(contentsTargetOf(before, 0, [1, 1])).toEqual([1, 1])
    expect(contentsTargetOf(before, 0, null)).toBeNull()
  })

  it('falls back to the Last read entry when no chapter is shown yet', () => {
    expect(contentsTargetOf(shown, -1, [0])).toEqual([0])
    expect(contentsTargetOf(shown, -1, null)).toBeNull()
  })
})
