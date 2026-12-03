/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { READING_DEFAULTS } from 'reader-ui/reading/reading'
import { describe, expect, it, vi } from 'vitest'

import { NO_BOOKMARKS, shownBookmarks } from '../src/renderer/bookmark'
import { type Epub } from '../src/renderer/epub/epub'
import { type Book, START } from '../src/renderer/library'
import {
  layoutKeyOf,
  pageOfProgress,
  progressOfPage,
  uncountedChapter,
} from '../src/renderer/pages'
import { pageKey } from '../src/renderer/subscription'
import {
  type Model,
  type Msg,
  type OpenBook,
  openBookOf,
} from '../src/renderer/type'
import { modelWith, update } from '../src/renderer/update'
import { type LibraryState } from '../src/shared/api'

const step = (model: Model, msg: Msg): Model => update(msg, model)[0]

const state = (ids: string[]): LibraryState => ({
  settings: { folders: ['/books'], addTo: '/books', addToDrive: false },
  files: ids.map((id) => ({
    id,
    fileName: `${id}.epub`,
    folder: '/books',
    subfolder: '',
    modifiedAt: 0,
    source: 'local' as const,
    cached: true,
    imported: false,
    size: null,
  })),
  browser: null,
  drive: {
    available: false,
    connected: false,
    canImport: false,
    error: null,
  },
})

const book = (id: string): Book => ({
  id,
  title: `Title ${id}`,
  author: null,
  addedAt: 0,
  position: START,
  read: [],
  marks: {},
  chapters: [0, 1, 2, 3],
  contentsScroll: { progress: 0, at: 0 },
  bookmarks: NO_BOOKMARKS,
})

const EPUB: Epub = {
  title: 'A',
  author: null,
  chapters: ['c0.xhtml', 'c1.xhtml', 'c2.xhtml', 'c3.xhtml'],
  toc: [],
  names: [],
  mediaTypes: {},
}

const BOX = { width: 300, height: 500 }

const loaded = (chapter: number): Msg => ({
  _tag: 'ChapterLoaded',
  id: 'a',
  chapter,
  content: { html: `<p>Chapter ${chapter}.</p>`, base: 'https://b.invalid/' },
  images: [],
})

type Paginated = Extract<Msg, { _tag: 'Paginated' }>

const paginated = (chapter: number, count: number, page = 0): Paginated => ({
  _tag: 'Paginated',
  id: 'a',
  chapter,
  box: BOX,
  count,
  page,
  marks: {},
})

// The book A open on its first chapter, read in pages (Swipe mode, the
// default) and laid out in `count` pages
const opened = (count = 3, books = [book('a')]): Model => {
  const asked = step(modelWith(books), { _tag: 'Rescan' })
  const scanned = step(asked, {
    _tag: 'Scanned',
    state: state(books.map((each) => each.id)),
    seq: asked.scanSeq,
  })
  const msgs: Msg[] = [
    { _tag: 'OpenBook', id: 'a' },
    { _tag: 'BookOpened', id: 'a', epub: EPUB },
    loaded(0),
    paginated(0, count),
  ]
  return msgs.reduce(step, scanned)
}

const openOf = (model: Model): OpenBook => {
  const open = openBookOf(model)
  if (open === null) {
    throw new Error('No book open')
  }
  return open
}

const kept = (model: Model): Book | undefined =>
  model.books.find((each) => each.id === 'a')

describe('a chapter in pages', () => {
  it('turns a page into a progress and back, the first page 0 and the last 1', () => {
    expect(progressOfPage(0, 5)).toBe(0)
    expect(progressOfPage(4, 5)).toBe(1)
    for (const page of [0, 1, 2, 3, 4]) {
      expect(pageOfProgress(progressOfPage(page, 5), 5)).toBe(page)
    }
    // A chapter of one page is at its start; a progress of a scroll lands
    // on the nearest page
    expect(progressOfPage(0, 1)).toBe(0)
    expect(pageOfProgress(0.6, 5)).toBe(2)
    expect(pageOfProgress(2, 5)).toBe(4)
  })

  it('is counted again for a new size or a setting that moves the text, not for another', () => {
    const reading = READING_DEFAULTS.computer
    const key = layoutKeyOf(BOX, reading, false)
    expect(layoutKeyOf({ ...BOX }, { ...reading }, false)).toBe(key)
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

  it('counts the chapters in reading order, the next one still to count first', () => {
    expect(uncountedChapter({ 0: 3, 2: 5 }, 4)).toBe(1)
    expect(uncountedChapter({ 0: 3, 1: 1, 2: 5, 3: 0 }, 4)).toBeNull()
  })
})

describe('the pages of the book open', () => {
  it('are laid out in Swipe mode, the default of a new reader, and keep the page as the place', () => {
    const model = opened(5)
    expect(model.reading.mode).toBe('swipe')
    const moved = step(model, paginated(0, 5, 2))
    expect(openOf(moved).pages).toMatchObject({ counts: { 0: 5 }, page: 2 })
    expect(kept(moved)?.position).toMatchObject({ chapter: 0, progress: 0.5 })
  })

  it('turn within a chapter, the last page reading it, and the URL following', () => {
    const model = opened(3)
    const next = step(model, { _tag: 'TurnPage', by: 1 })
    expect(openOf(next).pages?.page).toBe(1)
    expect(openOf(next).target).toEqual({ _tag: 'Progress', progress: 0.5 })
    expect(kept(next)?.read).toEqual([])
    const last = step(next, { _tag: 'TurnPage', by: 1 })
    expect(openOf(last).pages?.page).toBe(2)
    expect(kept(last)?.read).toEqual([0])
    // And back
    expect(openOf(step(last, { _tag: 'TurnPage', by: -1 })).pages?.page).toBe(1)
  })

  it('go on past the last page into the next chapter, at its top', () => {
    const last = step(opened(2), { _tag: 'TurnPage', by: 1 })
    const next = step(last, { _tag: 'TurnPage', by: 1 })
    expect(openOf(next).chapter).toBe(1)
    expect(openOf(next).moveTarget).toEqual({ _tag: 'Top' })
    expect(kept(next)?.read).toEqual([0])
    // The counts of the layout stay, the page is found once laid out
    expect(openOf(next).pages).toMatchObject({ counts: { 0: 2 }, page: 0 })
  })

  it('go back before the first page into the end of the chapter before', () => {
    const toSecond: Msg[] = [
      { _tag: 'ShowChapter', chapter: 1, target: { _tag: 'Top' } },
      loaded(1),
      paginated(1, 4),
    ]
    const second = toSecond.reduce(step, opened(2))
    const back = step(second, { _tag: 'TurnPage', by: -1 })
    expect(openOf(back).chapter).toBe(0)
    expect(openOf(back).moveTarget).toEqual({ _tag: 'Progress', progress: 1 })
    // The first chapter of the book has no page before it
    const first = opened(2)
    expect(step(first, { _tag: 'TurnPage', by: -1 })).toBe(first)
  })

  it('turn none before the chapter is laid out, nor in Scroll mode', () => {
    const scroll = step(opened(3), {
      _tag: 'Reading',
      msg: { _tag: 'SetMode', mode: 'scroll' },
    })
    expect(openOf(scroll).pages).toBeNull()
    expect(step(scroll, { _tag: 'TurnPage', by: 1 })).toBe(scroll)
    // A layout told in Scroll mode is not taken
    expect(openOf(step(scroll, paginated(0, 3))).pages).toBeNull()
  })

  it('keep the place across Swipe and Scroll, laid out anew at it', () => {
    const turned = step(step(opened(5), paginated(0, 5, 3)), {
      _tag: 'TurnPage',
      by: 1,
    })
    expect(kept(turned)?.position.progress).toBe(1)
    const scroll = step(turned, {
      _tag: 'Reading',
      msg: { _tag: 'SetMode', mode: 'scroll' },
    })
    expect(openOf(scroll).moveTarget).toEqual({
      _tag: 'Progress',
      progress: 1,
    })
    expect(openOf(scroll).moveSeq).toBeGreaterThan(openOf(turned).moveSeq)
    const swipe = step(scroll, {
      _tag: 'Reading',
      msg: { _tag: 'SetMode', mode: 'swipe' },
    })
    expect(openOf(swipe).moveTarget).toEqual({ _tag: 'Progress', progress: 1 })
  })

  it('keep the counts of one layout, and count them all again in a new one', () => {
    const counted = step(opened(3), {
      _tag: 'PagesCounted',
      id: 'a',
      chapter: 1,
      layout: openOf(opened(3)).pages?.layout ?? '',
      count: 7,
    })
    expect(openOf(counted).pages?.counts).toEqual({ 0: 3, 1: 7 })
    // The next chapter to count is read
    expect(openOf(counted).counting).toMatchObject({ chapter: 2 })
    const resized = step(counted, {
      ...paginated(0, 4),
      box: { width: 400, height: 500 },
    })
    expect(openOf(resized).pages?.counts).toEqual({ 0: 4 })
  })

  it('count a chapter that cannot be read as none, and go on', () => {
    const failed = step(opened(3), { _tag: 'CountFailed', id: 'a', chapter: 1 })
    expect(openOf(failed).pages?.counts).toEqual({ 0: 3, 1: 0 })
    expect(openOf(failed).counting).toMatchObject({ chapter: 2 })
  })

  it('take a count of another layout as none, and go on in this one', () => {
    const model = opened(3)
    const stale = step(model, {
      _tag: 'PagesCounted',
      id: 'a',
      chapter: 1,
      layout: 'another',
      count: 9,
    })
    expect(openOf(stale).pages?.counts).toEqual({ 0: 3 })
  })

  it('read a chapter of one page, shown whole', () => {
    expect(kept(opened(1))?.read).toEqual([0])
    expect(kept(opened(2))?.read).toEqual([])
  })

  it('open a page picked in the contents, as a move', () => {
    const counted = step(opened(3), {
      _tag: 'PagesCounted',
      id: 'a',
      chapter: 1,
      layout: openOf(opened(3)).pages?.layout ?? '',
      count: 5,
    })
    const picked = step(counted, { _tag: 'GoToPage', chapter: 1, page: 3 })
    expect(openOf(picked).chapter).toBe(1)
    expect(openOf(picked).moveTarget).toEqual({
      _tag: 'Progress',
      progress: 0.75,
    })
  })
})

describe('the keys that turn a page', () => {
  const key = (
    name: string,
    change: Partial<Parameters<typeof pageKey>[0]> = {},
  ) =>
    pageKey({
      key: name,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      defaultPrevented: false,
      target: document.body,
      ...change,
    })

  it('are the arrows, Page Up and Down, and Space, back with Shift', () => {
    expect(
      ['ArrowRight', 'ArrowDown', 'PageDown', ' '].map((k) => key(k)),
    ).toEqual([1, 1, 1, 1])
    expect(['ArrowLeft', 'ArrowUp', 'PageUp'].map((k) => key(k))).toEqual([
      -1, -1, -1,
    ])
    expect(key(' ', { shiftKey: true })).toBe(-1)
    expect(key('a')).toBeNull()
  })

  it('leave a field typed in, a button pressed with Space and Command [ alone', () => {
    const input = document.createElement('input')
    const button = document.createElement('button')
    const area = document.createElement('div')
    area.setAttribute('data-chapter-area', '')
    const ribbon = document.createElement('button')
    area.append(ribbon)
    document.body.append(area)
    expect(key('ArrowRight', { target: input })).toBeNull()
    // A key in another panel keeps its own move (a list scrolls, a tab
    // moves), and one a control took already turns nothing
    expect(key('ArrowRight', { target: button })).toBeNull()
    expect(key('ArrowRight', { defaultPrevented: true })).toBeNull()
    // In the reader, the arrows turn, and Space presses a button
    expect(key('ArrowRight', { target: ribbon })).toBe(1)
    expect(key(' ', { target: ribbon })).toBeNull()
    area.remove()
    expect(key('[', { metaKey: true })).toBeNull()
    expect(key('ArrowRight', { altKey: true })).toBeNull()
  })
})

describe('the bookmarks of the pages', () => {
  const made = (model: Model, page: number, id = 'b1'): Model =>
    step(model, {
      _tag: 'BookmarkMade',
      book: 'a',
      id,
      chapter: 0,
      place: { page, words: `Words of page ${page}` },
    })

  it('are made on the page shown, read from the screen, with its words and progress', () => {
    const model = opened(5)
    const [, cmd] = update({ _tag: 'ToggleBookmark' }, model)
    expect(cmd).toBeDefined()
    const marked = made(model, 2)
    expect(shownBookmarks(kept(marked)?.bookmarks ?? NO_BOOKMARKS)).toEqual([
      {
        id: 'b1',
        bookmark: {
          chapter: 0,
          progress: 0.5,
          words: 'Words of page 2',
          name: null,
          at: expect.any(Number),
        },
      },
    ])
  })

  it('show on the page that holds them, and the ribbon takes the one there away', () => {
    vi.useFakeTimers({ now: 100 })
    const marked = made(opened(5), 0)
    const laidOut = step(marked, {
      ...paginated(0, 5),
      marks: { b1: 0 },
    })
    vi.setSystemTime(200)
    const removed = step(laidOut, { _tag: 'ToggleBookmark' })
    expect(shownBookmarks(kept(removed)?.bookmarks ?? NO_BOOKMARKS)).toEqual([])
    // Its removal is kept, for the other devices
    expect(kept(removed)?.bookmarks.removed).toEqual({ b1: 200 })
    vi.useRealTimers()
  })

  it('are made once per page, and none on a page with no text, which a toast says', () => {
    const marked = step(made(opened(5), 1), {
      ...paginated(0, 5, 1),
      marks: { b1: 1 },
    })
    expect(made(marked, 1, 'b2').books).toEqual(marked.books)
    const none = step(opened(5), {
      _tag: 'BookmarkMade',
      book: 'a',
      id: 'b1',
      chapter: 0,
      place: null,
    })
    expect(kept(none)?.bookmarks).toEqual(NO_BOOKMARKS)
    expect(none.toast).not.toEqual(opened(5).toast)
  })

  it('open at their words, renamed in a dialog and removed', () => {
    const marked = made(opened(5), 4)
    const gone = step(marked, { _tag: 'GoToBookmark', id: 'b1' })
    expect(openOf(gone).moveTarget).toEqual({
      _tag: 'Text',
      progress: 1,
      words: 'Words of page 4',
    })
    const rename: Msg[] = [
      { _tag: 'RenameBookmark', id: 'b1' },
      { _tag: 'BookmarkNameChanged', name: '  The storm ' },
      { _tag: 'BookmarkRenamed' },
    ]
    const renaming = rename.reduce(step, marked)
    expect(kept(renaming)?.bookmarks.kept['b1']?.name).toBe('The storm')
    const removed = step(renaming, { _tag: 'RemoveBookmark', id: 'b1' })
    expect(shownBookmarks(kept(removed)?.bookmarks ?? NO_BOOKMARKS)).toEqual([])
  })
})
