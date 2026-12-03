/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { READING_DEFAULTS } from 'reader-ui/reading/reading'
import { memoryStore } from 'reader-ui/store'
import { describe, expect, it } from 'vitest'

import {
  BIG_BOOK_CHAPTERS,
  KEPT_BOOKS,
  KEPT_LAYOUTS,
  type PageCounts,
  bookPageOf,
  bookPageText,
  chapterLeftText,
  countsOf,
  decodePageCounts,
  isBigBook,
  layoutKeyOf,
  loadPageCounts,
  savePageCounts,
  uncountedChapter,
  withCount,
} from '../src/renderer/book-pages'

const BOX = { width: 300, height: 500 }

describe('a big book', () => {
  it('is one of more than BIG_BOOK_CHAPTERS chapters', () => {
    expect(BIG_BOOK_CHAPTERS).toBe(200)
    expect(isBigBook(1)).toBe(false)
    expect(isBigBook(BIG_BOOK_CHAPTERS)).toBe(false)
    expect(isBigBook(BIG_BOOK_CHAPTERS + 1)).toBe(true)
    expect(isBigBook(1108)).toBe(true)
  })
})

describe('the footer texts', () => {
  it('say the pages left in the chapter, and its last page', () => {
    expect(chapterLeftText(5)).toBe('5 pages left in chapter')
    expect(chapterLeftText(1)).toBe('1 page left in chapter')
    expect(chapterLeftText(0)).toBe('Last page of chapter')
  })

  it('say the page of the book once counted, with the pages left in the chapter', () => {
    expect(bookPageText({ page: 118, count: 232, left: 5 })).toBe(
      'Page 118 of 232 · 5 pages left in chapter',
    )
    expect(bookPageText({ page: 122, count: 232, left: 1 })).toBe(
      'Page 122 of 232 · 1 page left in chapter',
    )
    expect(bookPageText({ page: 123, count: 232, left: 0 })).toBe(
      'Page 123 of 232',
    )
  })
})

describe('the layout the pages are counted in', () => {
  it('is new for a new size or a setting that moves the text, not for another', () => {
    const reading = READING_DEFAULTS.computer
    const key = layoutKeyOf(BOX, reading, false)
    expect(layoutKeyOf({ ...BOX }, { ...reading }, false)).toBe(key)
    // The mode and a position of focus mode not in use move no text
    expect(layoutKeyOf(BOX, { ...reading, mode: 'scroll' }, false)).toBe(key)
    expect(layoutKeyOf(BOX, { ...reading, focusPosition: 0.9 }, false)).toBe(
      key,
    )
    for (const other of [
      layoutKeyOf({ ...BOX, width: 301 }, reading, false),
      layoutKeyOf({ ...BOX, height: 499 }, reading, false),
      layoutKeyOf(BOX, { ...reading, fontSize: 21 }, false),
      layoutKeyOf(BOX, { ...reading, lineHeight: 2 }, false),
      layoutKeyOf(BOX, { ...reading, font: 'sans' }, false),
      layoutKeyOf(BOX, { ...reading, width: 'wide' }, false),
      layoutKeyOf(BOX, { ...reading, sentenceLines: true }, false),
      layoutKeyOf(BOX, { ...reading, position: 0.5 }, false),
      layoutKeyOf(BOX, reading, true),
    ]) {
      expect(other).not.toBe(key)
    }
  })
})

describe('the counts of the pages', () => {
  it('start with no chapter counted, and keep each chapter counted', () => {
    expect(countsOf([], 'a', 'L', 3)).toEqual([null, null, null])
    const counted = withCount([], 'a', 'L', 3, 1, 5)
    expect(countsOf(counted, 'a', 'L', 3)).toEqual([null, 5, null])
    expect(countsOf(counted, 'a', 'M', 3)).toEqual([null, null, null])
    expect(countsOf(counted, 'b', 'L', 3)).toEqual([null, null, null])
    // A book whose chapters changed since is counted again
    expect(countsOf(counted, 'a', 'L', 4)).toEqual([null, null, null, null])
  })

  it('give back the same value when nothing changed', () => {
    const counted = withCount([], 'a', 'L', 3, 1, 5)
    expect(withCount(counted, 'a', 'L', 3, 1, 5)).toBe(counted)
    expect(withCount(counted, 'a', 'L', 3, 1, 6)).not.toBe(counted)
  })

  it('keep a few layouts of a book, letting go of the least counted first', () => {
    // A layout counted whole, then the sizes a window went through
    const whole = [0, 1].reduce<PageCounts>(
      (counts, chapter) => withCount(counts, 'a', 'whole', 2, chapter, 3),
      [],
    )
    const resized = ['w1', 'w2', 'w3'].reduce<PageCounts>(
      (counts, layout) => withCount(counts, 'a', layout, 2, 0, 4),
      whole,
    )
    const layouts = resized[0]?.layouts.map((each) => each.layout)
    expect(layouts).toHaveLength(KEPT_LAYOUTS)
    expect(layouts).toEqual(['w3', 'w2', 'whole'])
  })

  it('keep the books read last', () => {
    const many = Array.from({ length: KEPT_BOOKS + 1 }, (_, index) => index)
    const counts = many.reduce<PageCounts>(
      (kept, index) => withCount(kept, `b${index}`, 'L', 1, 0, 1),
      [],
    )
    expect(counts).toHaveLength(KEPT_BOOKS)
    expect(counts[0]?.book).toBe(`b${KEPT_BOOKS}`)
    expect(counts.some((each) => each.book === 'b0')).toBe(false)
  })

  it('name the next chapter to count in reading order', () => {
    expect(uncountedChapter([3, null, 5, null])).toBe(1)
    expect(uncountedChapter([3, 1, 5, 0])).toBeNull()
  })

  it('are kept on this device and read back, nothing read from what cannot be', () => {
    const store = memoryStore()
    expect(loadPageCounts(store)).toEqual([])
    const counted = withCount([], 'a', 'L', 2, 0, 7)
    savePageCounts(store, counted)
    expect(loadPageCounts(store)).toEqual(counted)
    expect(decodePageCounts('not json')).toEqual([])
    expect(decodePageCounts('[{"book":1}]')).toEqual([])
  })
})

describe('the page of the book', () => {
  it('adds the pages of the chapters before, once every chapter is counted', () => {
    expect(bookPageOf([3, 5, 4], 1, 2)).toEqual({ page: 6, count: 12, left: 2 })
    expect(bookPageOf([3, 5, 4], 0, 0)).toEqual({ page: 1, count: 12, left: 2 })
    expect(bookPageOf([3, 5, 4], 2, 3)).toEqual({
      page: 12,
      count: 12,
      left: 0,
    })
    expect(bookPageOf([3, null, 4], 0, 0)).toBeNull()
  })
})
