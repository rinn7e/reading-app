/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type Store } from 'reader-ui/store'
import { describe, expect, it } from 'vitest'

import { type Epub, type TocEntry } from '../src/renderer/epub/epub'
import {
  type Book,
  START,
  countedChapters,
  isEntryUnread,
  loadLibrary,
  saveLibrary,
  unreadCount,
  withBookRead,
  withChapterRead,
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
  chapters,
})

const epub: Epub = {
  title: 'A',
  author: null,
  chapters: ['one.xhtml', 'two.xhtml', 'three.xhtml', 'four.xhtml'],
  toc: [],
  files: {},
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
})

describe('the chapters read', () => {
  it('marks a chapter read or not read, in order and once', () => {
    const read = withChapterRead(
      withChapterRead(bookWith([]), 2, true),
      0,
      true,
    )
    expect(read.read).toEqual([0, 2])
    expect(withChapterRead(read, 2, true)).toBe(read)
    expect(withChapterRead(read, 2, false).read).toEqual([0])
  })

  it('marks every chapter of a book, the ones not counted too', () => {
    const all = withBookRead(bookWith([1], [1, 2]), 4, true)
    expect(all.read).toEqual([0, 1, 2, 3])
    expect(withBookRead(all, 4, false).read).toEqual([])
  })

  it('counts the chapters not read yet, once they are counted', () => {
    expect(unreadCount(bookWith([0, 2]))).toBe(2)
    expect(unreadCount(bookWith([0, 1, 2, 3]))).toBe(0)
    expect(unreadCount(bookWith([0], null))).toBeNull()
  })

  it('counts only the chapters counted, whatever else was read', () => {
    // A cover before the contents and a chapter in two files: the files
    // the contents skip never keep a finished book from showing finished
    expect(unreadCount(bookWith([1, 3], [1, 3]))).toBe(0)
    expect(unreadCount(bookWith([0, 2, 9], [1, 3]))).toBe(2)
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
