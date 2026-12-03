/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { Cmd } from 'tea-cup-fp'
import { describe, expect, it, vi } from 'vitest'

import { BIG_BOOK_CHAPTERS, type PageCounts } from '../src/renderer/book-pages'
import { NO_BOOKMARKS, shownBookmarks } from '../src/renderer/bookmark'
import { type Epub } from '../src/renderer/epub/epub'
import { type Book, START } from '../src/renderer/library'
import { pageOfProgress, progressOfPage } from '../src/renderer/pages'
import { readerPanelProps } from '../src/renderer/panel/reader'
import { tocPanelProps } from '../src/renderer/panel/toc'
import { pageKey } from '../src/renderer/subscription'
import {
  type Model,
  type Msg,
  type OpenBook,
  openBookOf,
} from '../src/renderer/type'
import { COUNT_IDLE_MS, modelWith, update } from '../src/renderer/update'
import { type LibraryState } from '../src/shared/api'

// The chapter in pages the Reader panel shows of a model
const readerPanelPropsOf = (model: Model) => {
  const shown = readerPanelProps(model, { draggable: true }, () => {}).shown
  return shown._tag === 'Book' ? (shown.chapter?.pages ?? null) : null
}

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

const loaded = (chapter: number): Msg => ({
  _tag: 'ChapterLoaded',
  id: 'a',
  chapter,
  content: { html: `<p>Chapter ${chapter}.</p>`, base: 'https://b.invalid/' },
  images: [],
})

const BOX = { width: 300, height: 500 }

type Paginated = Extract<Msg, { _tag: 'Paginated' }>

const paginated = (chapter: number, count: number, page = 0): Paginated => ({
  _tag: 'Paginated',
  id: 'a',
  chapter,
  box: BOX,
  count,
  settled: true,
  page,
  marks: {},
})

// The book A open on its first chapter, read in pages (Swipe mode, the
// default) and laid out in `count` pages
const opened = (
  count = 3,
  books = [book('a')],
  pageCounts: PageCounts = [],
  epub: Epub = EPUB,
): Model => {
  const asked = step({ ...modelWith(books), pageCounts }, { _tag: 'Rescan' })
  const scanned = step(asked, {
    _tag: 'Scanned',
    state: state(books.map((each) => each.id)),
    seq: asked.scanSeq,
  })
  const msgs: Msg[] = [
    { _tag: 'OpenBook', id: 'a' },
    { _tag: 'BookOpened', id: 'a', epub },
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
})

describe('the pages of the book open', () => {
  it('are laid out in Swipe mode, the default of a new reader, and keep the page as the place', () => {
    const model = opened(5)
    expect(model.reading.mode).toBe('swipe')
    const moved = step(model, paginated(0, 5, 2))
    expect(openOf(moved).pages).toMatchObject({ count: 5, page: 2 })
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
    // Its pages are found once it is laid out
    expect(openOf(next).pages).toBeNull()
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

  it('read the chapters beside the one on screen ahead, and turn onto one read with no reading of it', () => {
    const neighbourRead = (chapter: number): Msg => ({
      _tag: 'NeighbourRead',
      id: 'a',
      chapter,
      content: {
        html: `<p>Chapter ${chapter}.</p>`,
        base: 'https://b.invalid/',
      },
      images: [`blob:${chapter}`],
    })
    // Once the first chapter shows, the one after it is read ahead
    const model = opened(2)
    expect(openOf(model).neighbours).toEqual([
      { chapter: 1, step: { _tag: 'Reading' } },
    ])
    const ahead = step(model, neighbourRead(1))
    expect(readerPanelPropsOf(ahead)?.neighbours).toEqual([
      {
        chapter: 1,
        content: expect.objectContaining({ html: '<p>Chapter 1.</p>' }),
      },
    ])
    // A turn past the last page shows it at once, the chapter left read
    // and kept beside it, and the one after it read ahead in turn
    const last = step(ahead, { _tag: 'TurnPage', by: 1 })
    const [next, cmd] = update({ _tag: 'TurnPage', by: 1 }, last)
    const book = openOf(next)
    expect(book.chapter).toBe(1)
    expect(book.content?.html).toBe('<p>Chapter 1.</p>')
    expect(book.images).toEqual(['blob:1'])
    expect(book.moveTarget).toEqual({ _tag: 'Top' })
    expect(book.pages).toBeNull()
    expect(kept(next)?.read).toEqual([0])
    expect(kept(next)?.position).toMatchObject({ chapter: 1, progress: 0 })
    expect(book.neighbours).toEqual([
      {
        chapter: 0,
        step: {
          _tag: 'Read',
          content: { html: '<p>Chapter 0.</p>', base: 'https://b.invalid/' },
          images: [],
        },
      },
      { chapter: 2, step: { _tag: 'Reading' } },
    ])
    expect(cmd).not.toEqual(Cmd.none())
    // And back, onto the last page of the chapter left, also at once
    const shown = step(next, paginated(1, 4))
    const back = openOf(step(shown, { _tag: 'TurnPage', by: -1 }))
    expect(back.chapter).toBe(0)
    expect(back.content?.html).toBe('<p>Chapter 0.</p>')
    expect(back.moveTarget).toEqual({ _tag: 'Progress', progress: 1 })
    // The chapter two away is no longer beside it: not read, and freed
    expect(back.neighbours.map((each) => each.chapter)).toEqual([1])
  })

  it('start a chapter read ahead with the page controls of a phone hidden, as a chapter read now', () => {
    const phone = step(opened(2), {
      _tag: 'Layout',
      msg: {
        _tag: 'ScreenChanged',
        screen: { phone: true, reducedMotion: true },
      },
    })
    const ahead = step(phone, {
      _tag: 'NeighbourRead',
      id: 'a',
      chapter: 1,
      content: { html: '<p>Chapter 1.</p>', base: 'https://b.invalid/' },
      images: [],
    })
    const shown = step(ahead, {
      _tag: 'Bars',
      page: 'content',
      msg: { _tag: 'Show' },
    })
    expect(shown.bars.content.phase).toBe('Shown')
    // A move that is no turn: a link, the history, a bookmark
    const moved = step(shown, {
      _tag: 'ShowChapter',
      chapter: 1,
      target: { _tag: 'Top' },
    })
    expect(openOf(moved).content?.html).toBe('<p>Chapter 1.</p>')
    expect(moved.bars.content.phase).toBe('Hidden')
  })

  it('turn across chapters as a move of before while a neighbour is not read, or could not be', () => {
    const last = step(opened(2), { _tag: 'TurnPage', by: 1 })
    // Still being read: the next chapter is read as a move
    const reading = openOf(step(last, { _tag: 'TurnPage', by: 1 }))
    expect(reading.chapter).toBe(1)
    expect(reading.content).toBeNull()
    // One that could not be read is read as a move too
    const failed = step(last, { _tag: 'NeighbourFailed', id: 'a', chapter: 1 })
    expect(openOf(failed).neighbours).toEqual([
      { chapter: 1, step: { _tag: 'Failed' } },
    ])
    const moved = openOf(step(failed, { _tag: 'TurnPage', by: 1 }))
    expect(moved.chapter).toBe(1)
    expect(moved.content).toBeNull()
    // In Scroll mode nothing is read ahead
    const scroll = step(opened(2), {
      _tag: 'Reading',
      msg: { _tag: 'SetMode', mode: 'scroll' },
    })
    expect(openOf(scroll).neighbours).toEqual([])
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

  it('on a phone, hide the page controls when a chapter starts and on a turn, and show or hide them on a tap', () => {
    // Less motion: the controls show and hide at once, with no fade
    const phone = step(opened(5), {
      _tag: 'Layout',
      msg: {
        _tag: 'ScreenChanged',
        screen: { phone: true, reducedMotion: true },
      },
    })
    const toggle: Msg = {
      _tag: 'Bars',
      page: 'content',
      msg: { _tag: 'Toggle' },
    }
    // A chapter starts with them hidden, the page all text
    const started = step(phone, loaded(0))
    expect(started.bars.content.phase).toBe('Hidden')
    const shown = step(started, toggle)
    expect(shown.bars.content.phase).toBe('Shown')
    expect(step(shown, toggle).bars.content.phase).toBe('Hidden')
    // A page turned hides them
    const turned = step(shown, { _tag: 'TurnPage', by: 1 })
    expect(openOf(turned).pages?.page).toBe(1)
    expect(turned.bars.content.phase).toBe('Hidden')
    // Swipe or Scroll chosen shows them, so Scroll mode starts with its
    // bars shown, and a chapter of Scroll mode starts with them shown too
    const mode = (model: Model, mode: 'swipe' | 'scroll'): Model =>
      step(model, { _tag: 'Reading', msg: { _tag: 'SetMode', mode } })
    const scroll = mode(turned, 'scroll')
    expect(scroll.bars.content.phase).toBe('Shown')
    expect(step(scroll, loaded(0)).bars.content.phase).toBe('Shown')
  })

  it('read a chapter of one page, shown whole', () => {
    expect(kept(opened(1))?.read).toEqual([0])
    expect(kept(opened(2))?.read).toEqual([])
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

describe('the bookmarks of Scroll mode', () => {
  const SCROLL: Msg = {
    _tag: 'Reading',
    msg: { _tag: 'SetMode', mode: 'scroll' },
  }
  const SWIPE: Msg = {
    _tag: 'Reading',
    msg: { _tag: 'SetMode', mode: 'swipe' },
  }
  const scrolling = (): Model => step(opened(5), SCROLL)
  const madeAt = (model: Model, progress: number, id = 'b1'): Model =>
    step(model, {
      _tag: 'BookmarkMade',
      book: 'a',
      id,
      chapter: 0,
      place: { progress, words: `Words at ${progress}` },
    })
  const onScreen = (model: Model, ids: string[]): Model =>
    step(model, { _tag: 'BookmarksOnScreen', id: 'a', chapter: 0, ids })
  const button = (model: Model) => {
    const shown = readerPanelProps(model, { draggable: true }, () => {}).shown
    return shown._tag === 'Book' ? shown.book.bookmark : null
  }
  const toc = (model: Model) =>
    tocPanelProps(model, { draggable: true }, () => {})

  it('are made at the scroll read from the screen, with its words and progress', () => {
    const model = scrolling()
    const [, cmd] = update({ _tag: 'ToggleBookmark' }, model)
    expect(cmd).not.toEqual(Cmd.none())
    expect(
      shownBookmarks(kept(madeAt(model, 0.25))?.bookmarks ?? NO_BOOKMARKS),
    ).toEqual([
      {
        id: 'b1',
        bookmark: {
          chapter: 0,
          progress: 0.25,
          words: 'Words at 0.25',
          name: null,
          at: expect.any(Number),
        },
      },
    ])
  })

  it('turn the button on while one is within the text on screen, which it takes away', () => {
    vi.useFakeTimers({ now: 100 })
    const marked = madeAt(scrolling(), 0.25)
    expect(button(marked)).toBe('Absent')
    const shown = onScreen(marked, ['b1'])
    expect(button(shown)).toBe('Present')
    expect(toc(shown).contents?.bookmarks[0]?.current).toBe(true)
    // Another chapter measured is not this one
    expect(
      button(
        step(marked, {
          _tag: 'BookmarksOnScreen',
          id: 'a',
          chapter: 1,
          ids: ['b1'],
        }),
      ),
    ).toBe('Absent')
    vi.setSystemTime(200)
    const removed = step(shown, { _tag: 'ToggleBookmark' })
    expect(shownBookmarks(kept(removed)?.bookmarks ?? NO_BOOKMARKS)).toEqual([])
    expect(kept(removed)?.bookmarks.removed).toEqual({ b1: 200 })
    vi.useRealTimers()
  })

  it('are made once where one shows, and none with no text, which a toast says', () => {
    const shown = onScreen(madeAt(scrolling(), 0.25), ['b1'])
    expect(madeAt(shown, 0.3, 'b2').books).toEqual(shown.books)
    const none = step(scrolling(), {
      _tag: 'BookmarkMade',
      book: 'a',
      id: 'b1',
      chapter: 0,
      place: null,
    })
    expect(kept(none)?.bookmarks).toEqual(NO_BOOKMARKS)
    expect(none.toast).not.toEqual(scrolling().toast)
    // A page read in Swipe mode, before Scroll was chosen, makes none
    const page = step(scrolling(), {
      _tag: 'BookmarkMade',
      book: 'a',
      id: 'b1',
      chapter: 0,
      place: { page: 2, words: 'Words of page 2' },
    })
    expect(kept(page)?.bookmarks).toEqual(NO_BOOKMARKS)
  })

  it('show in the Bookmarks tab, which a pick takes to their words', () => {
    const marked = step(madeAt(scrolling(), 0.25), {
      _tag: 'ShowTocTab',
      tab: 'bookmarks',
    })
    expect(toc(marked).tab).toBe('bookmarks')
    expect(toc(marked).pages).toBe(false)
    expect(toc(marked).contents?.bookmarks).toMatchObject([
      { id: 'b1', title: 'Words at 0.25', page: null, current: false },
    ])
    const gone = step(marked, { _tag: 'GoToBookmark', id: 'b1' })
    expect(openOf(gone).moveTarget).toEqual({
      _tag: 'Text',
      progress: 0.25,
      words: 'Words at 0.25',
    })
  })

  it('are the bookmarks of Swipe mode, each opening at its words in the other mode', () => {
    // Made on a page, gone to in Scroll mode
    const paged = step(opened(5), {
      _tag: 'BookmarkMade',
      book: 'a',
      id: 'p1',
      chapter: 0,
      place: { page: 4, words: 'Words of page 4' },
    })
    const scrolled = step(step(paged, SCROLL), {
      _tag: 'GoToBookmark',
      id: 'p1',
    })
    expect(openOf(scrolled).moveTarget).toEqual({
      _tag: 'Text',
      progress: 1,
      words: 'Words of page 4',
    })
    // Made in Scroll mode, gone to in Swipe mode: the page of its words
    // marks it
    const swiped = step(step(madeAt(scrolled, 0.25, 's1'), SWIPE), {
      _tag: 'GoToBookmark',
      id: 's1',
    })
    expect(openOf(swiped).moveTarget).toEqual({
      _tag: 'Text',
      progress: 0.25,
      words: 'Words at 0.25',
    })
    const laidOut = step(swiped, {
      ...paginated(0, 5, 1),
      marks: { p1: 4, s1: 1 },
    })
    expect(button(laidOut)).toBe('Present')
    expect(toc(laidOut).contents?.bookmarks).toMatchObject([
      { id: 's1', page: 1, current: true },
      { id: 'p1', page: 4, current: false },
    ])
  })
})

describe('the pages of the whole book', () => {
  // The model and what the reader shows of it
  const bookPage = (model: Model) => {
    const shown = readerPanelProps(model, { draggable: true }, () => {}).shown
    return shown._tag === 'Book'
      ? (shown.chapter?.pages?.bookPage ?? null)
      : null
  }
  const counter = (model: Model) => {
    const shown = readerPanelProps(model, { draggable: true }, () => {}).shown
    return shown._tag === 'Book' ? shown.counter : null
  }
  const layoutOf = (model: Model): string => openOf(model).layout?.key ?? ''

  // The chapter waiting to be counted, read, laid out and counted
  const count = (model: Model, pages: number): Model => {
    const counting = openOf(model).counting
    if (counting === null) {
      throw new Error('Nothing being counted')
    }
    const { chapter, layout } = counting
    const msgs: Msg[] = [
      { _tag: 'CountDue', id: 'a', chapter, layout },
      {
        _tag: 'CountRead',
        id: 'a',
        chapter,
        layout,
        content: { html: '<p>Text.</p>', base: 'https://b.invalid/' },
        images: [],
      },
      { _tag: 'PagesCounted', id: 'a', chapter, layout, count: pages },
    ]
    return msgs.reduce(step, model)
  }

  it('count the other chapters one at a time once the reader is idle, then number the pages of the book', () => {
    const model = opened(3)
    // Nothing numbered yet: the footer says the page of the chapter
    expect(bookPage(model)).toBeNull()
    expect(openOf(model).counting).toMatchObject({
      chapter: 1,
      step: { _tag: 'Waiting' },
    })
    // Laid out off screen only once read
    expect(counter(model)).toBeNull()
    const due = step(model, {
      _tag: 'CountDue',
      id: 'a',
      chapter: 1,
      layout: layoutOf(model),
    })
    expect(openOf(due).counting?.step).toEqual({ _tag: 'Reading' })
    const read = step(due, {
      _tag: 'CountRead',
      id: 'a',
      chapter: 1,
      layout: layoutOf(model),
      content: { html: '<p>One.</p>', base: 'https://b.invalid/' },
      images: [],
    })
    expect(counter(read)).toMatchObject({ chapter: 1, box: BOX })
    const counted = [4, 2].reduce(
      count,
      step(read, {
        _tag: 'PagesCounted',
        id: 'a',
        chapter: 1,
        layout: layoutOf(model),
        count: 5,
      }),
    )
    expect(openOf(counted).counting).toBeNull()
    // 3 + 5 + 4 + 2 pages, on the first page of the first chapter
    expect(bookPage(counted)).toEqual({ page: 1, count: 14, left: 2 })
    const turned = step(counted, { _tag: 'TurnPage', by: 1 })
    expect(bookPage(turned)).toEqual({ page: 2, count: 14, left: 1 })
    // In another chapter, after the pages of the chapters before it
    const third = [
      { _tag: 'ShowChapter', chapter: 2, target: { _tag: 'Top' } },
      loaded(2),
      paginated(2, 4, 3),
    ] satisfies Msg[]
    expect(bookPage(third.reduce(step, counted))).toEqual({
      page: 12,
      count: 14,
      left: 0,
    })
  })

  it('count again in a new layout, dropping the chapter counted in the one before', () => {
    const model = step(opened(3), {
      _tag: 'CountDue',
      id: 'a',
      chapter: 1,
      layout: layoutOf(opened(3)),
    })
    const before = layoutOf(model)
    const resized = step(model, {
      ...paginated(0, 4),
      box: { width: 400, height: 500 },
    })
    expect(layoutOf(resized)).not.toBe(before)
    expect(openOf(resized).counting).toMatchObject({
      chapter: 1,
      layout: layoutOf(resized),
      step: { _tag: 'Waiting' },
    })
    // A chapter read for the layout before is not laid out
    const late = step(resized, {
      _tag: 'CountRead',
      id: 'a',
      chapter: 1,
      layout: before,
      content: { html: '<p>One.</p>', base: 'https://b.invalid/' },
      images: [],
    })
    expect(counter(late)).toBeNull()
    // A new text size is a new layout too
    const bigger = step(resized, {
      _tag: 'Reading',
      msg: { _tag: 'FontSizeBy', step: 1 },
    })
    // Not laid out in the layout before while the reader lays out anew
    expect(counter(bigger)).toBeNull()
    const relaid = step(bigger, {
      ...paginated(0, 6),
      box: { width: 400, height: 500 },
    })
    expect(layoutOf(relaid)).not.toBe(layoutOf(resized))
    expect(relaid.pageCounts[0]?.layouts.map((each) => each.counts[0])).toEqual(
      [6, 4, 3],
    )
  })

  it('come back at once for a book opened again in a layout counted before', () => {
    const all = [5, 4, 2].reduce(count, opened(3))
    expect(bookPage(all)).not.toBeNull()
    const again = opened(3, [book('a')], all.pageCounts)
    expect(openOf(again).counting).toBeNull()
    expect(bookPage(again)).toEqual({ page: 1, count: 14, left: 2 })
  })

  it('count a chapter that cannot be read as none, and go on', () => {
    const model = opened(3)
    const failed = step(
      step(model, {
        _tag: 'CountDue',
        id: 'a',
        chapter: 1,
        layout: layoutOf(model),
      }),
      { _tag: 'CountFailed', id: 'a', chapter: 1, layout: layoutOf(model) },
    )
    expect(failed.pageCounts[0]?.layouts[0]?.counts).toEqual([3, 0, null, null])
    expect(openOf(failed).counting).toMatchObject({ chapter: 2 })
  })

  it('skip a chapter counted meanwhile on screen', () => {
    const model = opened(3)
    const shown = [
      { _tag: 'ShowChapter', chapter: 1, target: { _tag: 'Top' } },
      loaded(1),
      paginated(1, 7),
    ] satisfies Msg[]
    const onScreen = shown.reduce(step, model)
    const due = step(onScreen, {
      _tag: 'CountDue',
      id: 'a',
      chapter: 1,
      layout: layoutOf(model),
    })
    expect(openOf(due).counting).toMatchObject({
      chapter: 2,
      step: { _tag: 'Waiting' },
    })
  })

  it('keep the count of the chapter on screen only once its images loaded', () => {
    const model = opened(3)
    const loading = step(model, { ...paginated(0, 2), settled: false })
    // Its page is shown, but the count stays the one of a whole layout
    expect(openOf(loading).pages?.count).toBe(2)
    expect(loading.pageCounts[0]?.layouts[0]?.counts[0]).toBe(3)
    const settled = step(loading, paginated(0, 5))
    expect(settled.pageCounts[0]?.layouts[0]?.counts[0]).toBe(5)
  })

  it('count none of a big book, keep none of its counts, and number no page of it', () => {
    const big = (chapters: number): Model =>
      opened(3, [book('a')], [], {
        ...EPUB,
        chapters: Array.from({ length: chapters }, (_, i) => `c${i}.xhtml`),
      })
    // At the threshold the book is still counted
    expect(openOf(big(BIG_BOOK_CHAPTERS)).counting).not.toBeNull()
    const model = big(BIG_BOOK_CHAPTERS + 1)
    // Nothing waits to be laid out off screen
    expect(openOf(model).counting).toBeNull()
    expect(model.pageCounts).toEqual([])
    expect(bookPage(model)).toBeNull()
    // Nor after a new size, a turn, or counts kept before it was a big one
    const resized = step(model, {
      ...paginated(0, 4),
      box: { width: 400, height: 500 },
    })
    expect(openOf(resized).counting).toBeNull()
    expect(resized.pageCounts).toEqual([])
    const turned = step(resized, { _tag: 'TurnPage', by: 1 })
    expect(openOf(turned).counting).toBeNull()
    const keptBefore = opened(
      3,
      [book('a')],
      [
        {
          book: 'a',
          layouts: [
            {
              layout: layoutOf(model),
              counts: Array.from({ length: BIG_BOOK_CHAPTERS + 1 }, () => 3),
            },
          ],
        },
      ],
      openOf(model).epub,
    )
    expect(bookPage(keptBefore)).toBeNull()
  })

  it('count nothing in Scroll mode', () => {
    const scroll = step(opened(3), {
      _tag: 'Reading',
      msg: { _tag: 'SetMode', mode: 'scroll' },
    })
    expect(openOf(scroll).counting).toBeNull()
    expect(openOf(scroll).layout).toBeNull()
  })

  it('wait for the reader to be idle before counting', () => {
    vi.useFakeTimers()
    try {
      const sent: Msg[] = []
      // A new size: the chapter waiting in the layout before is dropped
      const [, cmd] = update(
        { ...paginated(0, 3), box: { width: 400, height: 500 } },
        opened(3),
      )
      cmd.execute((msg) => sent.push(msg))
      const due = () => sent.filter((msg) => msg._tag === 'CountDue')
      expect(due()).toEqual([])
      vi.advanceTimersByTime(COUNT_IDLE_MS)
      expect(due()).toMatchObject([{ _tag: 'CountDue', chapter: 1 }])
    } finally {
      vi.useRealTimers()
    }
  })
})
