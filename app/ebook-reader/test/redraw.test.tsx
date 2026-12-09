/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import type * as React from 'react'
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { type ReadingMode } from 'reader-ui/reading/reading'
import { initSearch } from 'reader-ui/search/search'
import { type SyncModel, readKey } from 'reader-ui/sync/sync'
import { showToast } from 'reader-ui/toast/toast'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type Epub, type TocEntry } from '../src/renderer/epub/epub'
import { type Book, START } from '../src/renderer/library'
import { type Found } from '../src/renderer/search'
import { type Model, type Msg, openBookOf } from '../src/renderer/type'
import { modelWith, update } from '../src/renderer/update'
import { appView } from '../src/renderer/view'
import { EMPTY_WEB, copiedAbout, withWebBook } from '../src/renderer/web'
import { type LibraryFile, type LibraryState } from '../src/shared/api'

// Which memo components a message redraws: every `memo` of the window
// counts the renders of its view, by the name of the view (`BookRowView`),
// and a message redraws the window as tea-cup does, with the model `update`
// gives and a new `dispatch`

const { renders } = vi.hoisted(() => ({ renders: new Map<string, number>() }))

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof React>()
  return {
    ...react,
    memo: <P extends object>(
      view: (props: P) => React.ReactNode,
      equals: (a: P, b: P) => boolean,
    ) => {
      const counted = (props: P) => {
        renders.set(view.name, (renders.get(view.name) ?? 0) + 1)
        return view(props)
      }
      return react.memo(counted, equals)
    },
  }
})

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const KEY = (() => {
  const key = readKey('acid acorn abacus agent alarm album')
  if (typeof key !== 'string') {
    throw new Error('not a key')
  }
  return key
})()

const SYNC_ON: SyncModel = {
  _tag: 'KeyOn',
  key: KEY,
  showKey: false,
  copied: false,
  status: { _tag: 'Idle' },
  replacing: false,
  joining: false,
  leaving: { _tag: 'None' },
}

const entry = (
  label: string,
  path: string | null,
  children: TocEntry[] = [],
): TocEntry => ({
  label,
  runs: [{ text: label, bold: false, italic: false }],
  path,
  fragment: null,
  children,
  added: false,
})

// Three chapters, and their contents: a heading over the last two
const EPUB: Epub = {
  title: 'A',
  author: 'Someone',
  chapters: ['c0.xhtml', 'c1.xhtml', 'c2.xhtml'],
  toc: [
    entry('One', 'c0.xhtml'),
    entry('Part', null, [entry('Two', 'c1.xhtml'), entry('Three', 'c2.xhtml')]),
  ],
  names: [],
  mediaTypes: {},
}

const book = (id: string, title: string): Book => ({
  id,
  title,
  author: null,
  addedAt: 0,
  // Read here before, so a scroll moves no Last read mark
  position: { ...START, at: 1 },
  read: [],
  marks: {},
  chapters: [0, 1, 2],
  contentsScroll: { progress: 0, at: 0 },
  bookmarks: { kept: {}, removed: {} },
})

const LIBRARY: LibraryState = {
  settings: { folders: ['/Books'], addTo: '/Books', addToDrive: true },
  files: ['a', 'b'].map((id) => ({
    id,
    fileName: `${id}.epub`,
    folder: '/Books',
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
}

let root: Root
let container: HTMLElement
let sent: Msg[]

const show = (model: Model) =>
  act(() =>
    root.render(
      appView({
        model,
        // A new one on each render, as tea-cup makes
        dispatch: (msg) => {
          sent.push(msg)
        },
      }),
    ),
  )

const step = (model: Model, msg: Msg): Model => update(msg, model)[0]

// The model after these messages, each one shown in turn, and the memo
// components they redrew, all of them together
const run = (model: Model, msgs: Msg[]) => {
  renders.clear()
  const after = msgs.reduce((before, msg) => {
    const next = step(before, msg)
    show(next)
    return next
  }, model)
  return { model: after, redrawn: Object.fromEntries(renders) }
}

// The library with the book A open on its first chapter, shown
// A book open in the reader, as a scroll (Scroll mode, the reader of
// before, which most cases are about) or in pages (Swipe mode)
const reading = (mode: ReadingMode = 'scroll', epub: Epub = EPUB): Model => {
  const base = modelWith([book('a', 'A'), book('b', 'B')], SYNC_ON)
  const asked = step(
    { ...base, reading: { ...base.reading, mode } },
    { _tag: 'Rescan' },
  )
  const scanned = step(asked, {
    _tag: 'Scanned',
    state: LIBRARY,
    seq: asked.scanSeq,
  })
  const open = [
    { _tag: 'OpenBook', id: 'a' },
    { _tag: 'BookOpened', id: 'a', epub },
    {
      _tag: 'ChapterLoaded',
      id: 'a',
      chapter: 0,
      content: { html: '<p>One.</p>', base: 'https://book.invalid/c0.xhtml' },
      images: [],
    },
  ] satisfies Msg[]
  const picked = open.reduce(step, scanned)
  // The reader on screen, as once an entry of the contents is picked (a
  // book picked shows its contents first on a phone)
  const model: Model = step(picked, {
    _tag: 'Layout',
    msg: { _tag: 'ShowOnPhone', panel: 'content' },
  })
  show(model)
  return model
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  // jsdom has none: the settings read whether the system is dark, and the
  // chapter watches its size
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  sent = []
})

afterEach(() => {
  vi.unstubAllGlobals()
  act(() => root.unmount())
  container.remove()
})

describe('a message redraws only the views whose props it changes', () => {
  it('the first render draws every view on screen once', () => {
    renders.clear()
    reading()
    expect(Object.fromEntries(renders)).toEqual({
      TopBarView: 1,
      BooksPanelView: 1,
      BookRowView: 2,
      TocPanelView: 1,
      // One, Part, Two and Three
      TocRowView: 4,
      ReaderPanelView: 1,
      ChapterView: 1,
      ArticleContentView: 1,
      // The drawer of the actions of a row and the drawer of the dialog,
      // closed: the view of the package draws twice as it mounts
      ActionsDrawerView: 1,
      DrawerComponent: 4,
      ToastView: 1,
      TooltipView: 1,
    })
  })

  it('a tooltip opening, shown, left and removed redraws no panel', () => {
    const page = reading()
    sent = []
    const button = container.querySelector('[aria-label="Reading settings"]')!
    // The pointer of a mouse onto the button, as React hears it
    const over = new MouseEvent('pointerover', { bubbles: true })
    Object.defineProperty(over, 'pointerType', { value: 'mouse' })
    act(() => button.dispatchEvent(over))
    const hover = sent.find((msg) => msg._tag === 'Tooltip')
    expect(hover).toMatchObject({
      _tag: 'Tooltip',
      msg: { _tag: 'Hover', id: 'reader:reading' },
    })
    const waiting = run(page, [hover!])
    expect(waiting.redrawn).toEqual({})
    const shown = run(waiting.model, [
      { _tag: 'Tooltip', msg: { _tag: 'DelayElapsed', seq: 1 } },
    ])
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(
      'Reading settings',
    )
    const gone = run(shown.model, [
      { _tag: 'Tooltip', msg: { _tag: 'Leave', id: 'reader:reading' } },
      { _tag: 'Tooltip', msg: { _tag: 'Removed', seq: 2 } },
    ])
    expect([shown.redrawn, gone.redrawn]).toEqual([
      { TooltipView: 1 },
      { TooltipView: 2 },
    ])
  })

  it('a device with no hover redraws the rows, and the actions of a row the drawer alone', () => {
    const touch = run(reading(), [{ _tag: 'TouchChecked', touch: true }])
    expect(touch.redrawn).toEqual({
      BooksPanelView: 1,
      BookRowView: 2,
      TocPanelView: 1,
      TocRowView: 4,
    })
    const open = run(touch.model, [
      {
        _tag: 'Actions',
        msg: {
          _tag: 'Open',
          internal: {
            _tag: 'Entry',
            book: 'a',
            chapter: 0,
            label: 'One',
            read: false,
          },
        },
      },
    ])
    expect(open.redrawn).toEqual({ ActionsDrawerView: 1, DrawerComponent: 1 })
    // A scroll behind it leaves it alone
    expect(
      run(open.model, [{ _tag: 'Scrolled', progress: 0.5, top: 0 }]).redrawn,
    ).toEqual({})
  })

  it('scrolling the reader sends its place and redraws nothing', () => {
    const model = reading()
    renders.clear()
    const area = container.querySelector('article')?.parentElement
    expect(area).toBeInstanceOf(HTMLElement)
    act(() => {
      area?.dispatchEvent(new Event('scroll'))
    })
    // At the top, where the chapter jumped to when it opened, which it told
    // the bars of a phone as it jumped
    expect(sent).toEqual([
      { _tag: 'Bars', page: 'content', msg: { _tag: 'Placed', top: 0 } },
      { _tag: 'Placed', progress: 0, top: 0 },
    ])
    expect(
      run(model, [
        { _tag: 'Scrolled', progress: 0.3, top: 0 },
        { _tag: 'Scrolled', progress: 0.5, top: 0 },
        { _tag: 'Placed', progress: 0.5, top: 0 },
      ]).redrawn,
    ).toEqual({})
  })

  it('on a phone, the bars of the reader redraw it only as they hide or show, never the chapter', () => {
    const phone = run(reading(), [
      {
        _tag: 'Layout',
        msg: {
          _tag: 'ScreenChanged',
          screen: { phone: true, reducedMotion: false },
        },
      },
    ]).model
    // A scroll that neither hides nor shows them
    expect(
      run(phone, [{ _tag: 'Scrolled', progress: 0.01, top: 10 }]).redrawn,
    ).toEqual({})
    const hiding = run(phone, [{ _tag: 'Scrolled', progress: 0.5, top: 500 }])
    // The page drawer the reader is on, and the reader
    expect(hiding.redrawn).toEqual({ DrawerComponent: 1, ReaderPanelView: 1 })
    const bars = document.querySelector('[inert]')
    expect(bars).not.toBeNull()
    // The bars of the pages have the color of the page and no line, over
    // the header, whose line parts them from the text
    const barOfPage = (title: string) =>
      Array.from(document.querySelectorAll('header')).find(
        (header) => header.querySelector(`[id$="${title}"]`) !== null,
      )?.className
    expect(barOfPage('content')).toContain('bg-theme-bg')
    expect(barOfPage('content')).not.toContain('border-b')
    expect(barOfPage('toc')).toContain('bg-theme-bg')
    expect(barOfPage('toc')).not.toContain('border-b')
    // Their height is set around them, for the room above the chapter
    expect(
      (bars?.parentElement as HTMLElement | null)?.style.getPropertyValue(
        '--bars-height',
      ),
    ).toBe('0px')
    // A desktop draws its header as it was, whatever the bars
    expect(
      run(reading(), [{ _tag: 'Scrolled', progress: 0.5, top: 500 }]).redrawn,
    ).toEqual({})
  })

  it('on a phone, a chapter shown at its top shows the bars, with no scroll to tell', () => {
    const phone = run(reading(), [
      {
        _tag: 'Layout',
        msg: {
          _tag: 'ScreenChanged',
          screen: { phone: true, reducedMotion: true },
        },
      },
      { _tag: 'Scrolled', progress: 0.5, top: 500 },
    ]).model
    expect(phone.bars.content.phase).toBe('Hidden')
    sent = []
    // Next, under the chapter: the next one mounts at its top, where its
    // area already is, so no scroll event comes
    // While it is read, a tap on its view shows them
    const loading = run(phone, [{ _tag: 'NextChapter' }]).model
    expect(document.body.textContent).toContain('Reading the chapter')
    const view = Array.from(document.querySelectorAll('p')).find((each) =>
      each.textContent?.startsWith('Reading the chapter'),
    )
    act(() => view?.click())
    expect(sent).toContainEqual({
      _tag: 'Bars',
      page: 'content',
      msg: { _tag: 'Show' },
    })
    sent = []
    const next = run(loading, [
      {
        _tag: 'ChapterLoaded',
        id: 'a',
        chapter: 1,
        content: { html: '<p>Two.</p>', base: 'https://book.invalid/c1.xhtml' },
        images: [],
      },
    ]).model
    // What the chapter told the page, as tea-cup would deliver it
    const told = sent.reduce(step, next)
    expect(told.bars.content.phase).toBe('Shown')
  })

  it('a step of a download redraws its row and the Reader', () => {
    const asked = step(reading(), { _tag: 'Rescan' })
    const drive: LibraryFile = {
      id: 'drive:c',
      subfolder: '',
      modifiedAt: 0,
      imported: false,
      fileName: 'C.epub',
      folder: '',
      source: 'drive' as const,
      cached: false,
      size: 10_000_000,
    }
    const opening = run(asked, [
      {
        _tag: 'Scanned',
        state: { ...LIBRARY, files: [...LIBRARY.files, drive] },
        seq: asked.scanSeq,
      },
      { _tag: 'OpenBook', id: 'drive:c' },
    ])
    expect(container.textContent).toContain('0.0 of 10 MB')
    const moved = run(opening.model, [
      {
        _tag: 'DownloadProgressed',
        id: 'drive:c',
        progress: { received: 5_000_000, total: 10_000_000 },
      },
    ])
    expect(moved.redrawn).toEqual({
      BooksPanelView: 1,
      BookRowView: 1,
      ReaderPanelView: 1,
    })
    expect(container.textContent).toContain('5.0 of 10 MB')
  })

  it('a step of the search kept, with its dialog closed, redraws nothing', () => {
    const request = { words: ['one'], scope: null, field: 'both' as const }
    const page: Model = {
      ...reading(),
      search: {
        ...initSearch<Found>(null),
        query: 'one',
        run: { _tag: 'Done', request, hits: [], total: 1, skipped: 0 },
      },
    }
    show(page)
    const after = run(page, [
      { _tag: 'Search', msg: { _tag: 'Scrolled', top: 40, request } },
    ])
    expect(after.model.search.scroll).toBe(40)
    expect(after.redrawn).toEqual({})
  })

  it('a saved position redraws nothing', () => {
    const scrolled = run(reading(), [
      { _tag: 'Scrolled', progress: 0.4, top: 0 },
    ])
    expect(
      run(scrolled.model, [
        { _tag: 'PositionDue', seq: scrolled.model.positionSeq },
      ]).redrawn,
    ).toEqual({})
  })

  it('scrolling to the end of a chapter redraws its count and its entry', () => {
    const { redrawn } = run(reading(), [
      { _tag: 'Scrolled', progress: 1, top: 0 },
    ])
    expect(redrawn).toEqual({
      // The count of A
      BooksPanelView: 1,
      BookRowView: 1,
      // One, now read
      TocPanelView: 1,
      TocRowView: 1,
    })
  })

  it('a sync tick redraws nothing, and only the dialog while the settings show it', () => {
    const at = Date.now()
    expect(run(reading(), [{ _tag: 'SyncTick', at }]).redrawn).toEqual({})
    const settings = run(reading(), [
      { _tag: 'OpenDialog', dialog: { _tag: 'Settings', tab: 'profile' } },
    ])
    expect(run(settings.model, [{ _tag: 'SyncTick', at }]).redrawn).toEqual({
      DialogView: 1,
    })
  })

  it('typing the name of the profile redraws the profile and the top bar', () => {
    // A profile is there with a sync account only
    const settings = run(
      { ...reading(), profile: { name: 'Mine', seed: 1, changedAt: 0 } },
      [{ _tag: 'OpenDialog', dialog: { _tag: 'Settings', tab: 'profile' } }],
    )
    expect(settings.redrawn).toEqual({
      // Its settings button shows the settings open
      TopBarView: 1,
      DialogView: 1,
      ProfileContentView: 1,
    })
    const { redrawn } = run(settings.model, [
      { _tag: 'Profile', msg: { _tag: 'SetName', name: 'Work' } },
    ])
    expect(redrawn).toEqual({
      // The name shows on the settings button
      TopBarView: 1,
      DialogView: 1,
      ProfileContentView: 1,
    })
  })

  it('typing a URL of a book redraws its dialog alone', () => {
    const opened = run(reading(), [
      {
        _tag: 'OpenDialog',
        dialog: { _tag: 'AddFromUrl', url: '', adding: { _tag: 'Typing' } },
      },
    ])
    expect(
      run(opened.model, [
        { _tag: 'AddFromUrlChanged', url: 'https://example.org/a.epub' },
      ]).redrawn,
    ).toEqual({ DialogView: 1 })
    // An address refused is told in the dialog, nothing else
    expect(
      run(opened.model, [
        { _tag: 'AddFromUrlChanged', url: 'http://example.org/a.epub' },
        { _tag: 'AddFromUrlSubmitted' },
      ]).redrawn,
    ).toEqual({ DialogView: 2 })
  })

  it('the download of a share link redraws the Reader alone, and copying one nothing', () => {
    const url = 'https://example.org/s.epub'
    const shared = run({ ...reading(), sharing: { _tag: 'Naming', url } }, [
      { _tag: 'SharedLinkRead', url, id: 'url:s' },
    ])
    expect(container.textContent).toContain('0.0 MB')
    expect(
      run(shared.model, [
        {
          _tag: 'DownloadProgressed',
          id: 'url:s',
          progress: { received: 5_000_000, total: 10_000_000 },
        },
      ]).redrawn,
    ).toEqual({ ReaderPanelView: 1 })
    expect(container.textContent).toContain('5.0 of 10 MB')
    expect(run(reading(), [{ _tag: 'CopyShareLink', url }]).redrawn).toEqual({})
  })

  it('a share link copied checks its row and the Reader while its toast shows', () => {
    const url = 'https://example.org/a.epub'
    const open = reading()
    const library = open.library
    if (library === null) {
      throw new Error('no library')
    }
    // The book open is a book of the web
    const model: Model = {
      ...open,
      library: {
        ...library,
        files: library.files.map((file) =>
          file.id === 'a' ? { ...file, source: 'web' as const } : file,
        ),
      },
      web: withWebBook(EMPTY_WEB, { id: 'a', url, size: 1 }, 1),
    }
    show(model)
    // The check of the share button of the Reader
    const checked = () =>
      container.querySelector(
        '[aria-label="Copy share link"] [aria-label="Copied"]',
      ) !== null
    const shown = run(model, [
      {
        _tag: 'Toast',
        msg: showToast(
          'Share link copied',
          'Done',
          copiedAbout('ShareLink', url),
        ),
      },
    ])
    expect(shown.redrawn).toEqual({
      ToastView: 1,
      BooksPanelView: 1,
      BookRowView: 1,
      ReaderPanelView: 1,
    })
    expect(checked()).toBe(true)
    // Its phases redraw the toast alone, until it goes with the checks
    const still = run(shown.model, [
      { _tag: 'Toast', msg: { _tag: 'Next', seq: shown.model.toast.seq } },
      { _tag: 'Toast', msg: { _tag: 'Next', seq: shown.model.toast.seq } },
    ])
    expect(still.redrawn).toEqual({ ToastView: 2 })
    const gone = run(still.model, [
      { _tag: 'Toast', msg: { _tag: 'Next', seq: shown.model.toast.seq } },
    ])
    expect(gone.model.toast.toast).toBeNull()
    expect(gone.redrawn).toEqual({
      ToastView: 1,
      BooksPanelView: 1,
      BookRowView: 1,
      ReaderPanelView: 1,
    })
    expect(checked()).toBe(false)
  })

  it('a toast redraws itself alone, and each of its phases', () => {
    const shown = run(reading(), [
      {
        _tag: 'Toast',
        msg: showToast('Link copied', 'Done', 'Link:https://e.org/b.epub'),
      },
    ])
    expect(shown.redrawn).toEqual({ ToastView: 1 })
    expect(
      run(shown.model, [
        { _tag: 'Toast', msg: { _tag: 'Next', seq: shown.model.toast.seq } },
      ]).redrawn,
    ).toEqual({ ToastView: 1 })
  })

  it('a scroll leaves the open settings alone', () => {
    const settings = run(reading(), [
      { _tag: 'OpenDialog', dialog: { _tag: 'Settings', tab: 'customize' } },
    ])
    expect(settings.redrawn).toEqual({
      TopBarView: 1,
      DialogView: 1,
      ThemeSettingsView: 1,
    })
    expect(
      run(settings.model, [{ _tag: 'Scrolled', progress: 0.5, top: 0 }])
        .redrawn,
    ).toEqual({})
  })

  it('a bookmark made or removed redraws the row of its book alone of the books', () => {
    // jsdom has none: the reader measures where the words of a bookmark are
    Range.prototype.getBoundingClientRect = () => new DOMRect()
    const made = run(reading(), [
      {
        _tag: 'BookmarkMade',
        book: 'a',
        id: 'm1',
        chapter: 0,
        place: { progress: 0, words: 'One.' },
      },
    ])
    // The Reader (its bookmark button), its chapter (where the words of
    // each bookmark are) and the contents (the Bookmarks tab) follow it as
    // before, and of the books the row of the book alone, for its count
    const redrawn = {
      BooksPanelView: 1,
      BookRowView: 1,
      ReaderPanelView: 1,
      ChapterView: 1,
      TocPanelView: 1,
    }
    expect(made.redrawn).toEqual(redrawn)
    const removed = run(made.model, [{ _tag: 'RemoveBookmark', id: 'm1' }])
    expect(removed.redrawn).toEqual(redrawn)
  })

  it('a scroll that moves the Last read mark redraws the two book rows', () => {
    const model = reading()
    // B was read after A: B is marked, until A is read again
    const later: Model = {
      ...model,
      books: model.books.map((each) =>
        each.id === 'b'
          ? { ...each, position: { ...each.position, at: 2 } }
          : each,
      ),
    }
    show(later)
    expect(
      run(later, [{ _tag: 'Scrolled', progress: 0.5, top: 100 }]).redrawn,
    ).toEqual({ BooksPanelView: 1, BookRowView: 2 })
  })

  it('a scroll of the contents redraws the contents panel alone, and no row', () => {
    expect(
      run(reading(), [
        { _tag: 'ContentsScrolled', id: 'a', progress: 0.3, top: 0 },
        { _tag: 'ContentsScrolled', id: 'a', progress: 0.6, top: 0 },
      ]).redrawn,
    ).toEqual({ TocPanelView: 2 })
  })

  it('the button that shows the current entry redraws the contents panel alone, and no row', () => {
    expect(
      run(reading(), [
        { _tag: 'ShowCurrentEntry' },
        { _tag: 'ShowCurrentEntry' },
      ]).redrawn,
    ).toEqual({ TocPanelView: 2 })
  })

  it('the reading settings redraw the reader and the contents, not the books', () => {
    const open = run(reading(), [
      { _tag: 'Layout', msg: { _tag: 'ToggleFloating', panel: 'reading' } },
    ])
    expect(open.redrawn).toEqual({ ReaderPanelView: 1, ReadingSettingsView: 1 })
    // A scroll leaves them alone
    expect(
      run(open.model, [{ _tag: 'Scrolled', progress: 0.5, top: 0 }]).redrawn,
    ).toEqual({})
    // A bigger text: the column of the chapter, and the contents sized
    // from it; the text itself is the same
    expect(
      run(open.model, [
        { _tag: 'Reading', msg: { _tag: 'FontSizeBy', step: 1 } },
      ]).redrawn,
    ).toEqual({
      ReaderPanelView: 1,
      ReadingSettingsView: 1,
      ChapterView: 1,
      TocPanelView: 1,
    })
  })

  it('the label of the next chapter read redraws the way on of the chapter, the label of another does not', () => {
    // The contents skip the last two chapters: an entry is added for each,
    // untitled until its label is read
    const added = (path: string): TocEntry => ({
      ...entry('Untitled section', path),
      added: true,
    })
    const skipping = reading('scroll', {
      ...EPUB,
      toc: [entry('One', 'c0.xhtml'), added('c1.xhtml'), added('c2.xhtml')],
    })
    const labelled = (labels: Record<string, string>) => {
      show(skipping)
      return run(skipping, [
        { _tag: 'SectionsRead', id: 'a', modifiedAt: 0, labels },
      ]).redrawn
    }
    expect(labelled({ 'c1.xhtml': 'Two' })).toEqual({
      ReaderPanelView: 1,
      ChapterView: 1,
      TocPanelView: 1,
      TocRowView: 1,
    })
    expect(labelled({ 'c2.xhtml': 'Three' })).toEqual({
      TocPanelView: 1,
      TocRowView: 1,
    })
  })

  it('the chapters missing from the contents turned off redraw the contents, the way on and the count of the book', () => {
    // The contents skip the last two chapters: an entry is added for each
    const added = (path: string): TocEntry => ({
      ...entry('Untitled section', path),
      added: true,
    })
    const skipping = reading('scroll', {
      ...EPUB,
      toc: [entry('One', 'c0.xhtml'), added('c1.xhtml'), added('c2.xhtml')],
    })
    const off = run(skipping, [
      { _tag: 'Theme', msg: { _tag: 'SetAddMissingChapters', on: false } },
    ])
    expect(off.redrawn).toEqual({
      // The added entries go: One stays as it was
      TocPanelView: 1,
      // Next names the chapter by its number
      ReaderPanelView: 1,
      ChapterView: 1,
      // The count of A is over the chapter its contents name
      BooksPanelView: 1,
      BookRowView: 1,
    })
    // Turned on again, the same views, and the two entries added drawn
    expect(
      run(off.model, [
        { _tag: 'Theme', msg: { _tag: 'SetAddMissingChapters', on: true } },
      ]).redrawn,
    ).toEqual({ ...off.redrawn, TocRowView: 2 })
  })

  it('the label of the next chapter read in Swipe mode redraws no reader, which names no chapter there', () => {
    const added: TocEntry = {
      ...entry('Untitled section', 'c1.xhtml'),
      added: true,
    }
    const paged = reading('swipe', {
      ...EPUB,
      toc: [entry('One', 'c0.xhtml'), added, entry('Three', 'c2.xhtml')],
    })
    expect(
      run(paged, [
        {
          _tag: 'SectionsRead',
          id: 'a',
          modifiedAt: 0,
          labels: { 'c1.xhtml': 'Two' },
        },
      ]).redrawn,
    ).toEqual({ TocPanelView: 1, TocRowView: 1 })
  })

  it('the next chapter redraws the reader, the entries it moves between and the count', () => {
    const { redrawn } = run(reading(), [{ _tag: 'NextChapter' }])
    expect(redrawn).toEqual({
      // One is read once left with Next
      BooksPanelView: 1,
      BookRowView: 1,
      TocPanelView: 1,
      // One is read and no longer current, Two is current
      TocRowView: 2,
      // The chapter is read again first
      ReaderPanelView: 1,
    })
  })

  it('making the id and kind of this device redraws only the dialog showing its devices', () => {
    const before = reading()
    const model: Model = {
      ...before,
      sync: SYNC_ON,
      settingsSync: {
        ...before.settingsSync,
        device: null,
      },
    }
    const told: Msg = {
      _tag: 'SettingsSync',
      msg: {
        _tag: 'DeviceMade',
        device: { id: 'mac-id', name: 'Mac', kind: 'computer' },
      },
    }
    expect(run(model, [told]).redrawn).toEqual({})
    const settings = run(model, [
      { _tag: 'OpenDialog', dialog: { _tag: 'Settings', tab: 'profile' } },
    ])
    expect(run(settings.model, [told]).redrawn).toEqual({ DialogView: 1 })
  })

  // Swipe mode: jsdom lays nothing out, so the pages the reader measures
  // are told as the chapter tells them
  const paged = (): Model => {
    const model = step(reading('swipe'), {
      _tag: 'Paginated',
      id: 'a',
      chapter: 0,
      box: { width: 300, height: 500 },
      count: 3,
      settled: true,
      page: 0,
      marks: {},
    })
    show(model)
    return model
  }

  it('in pages, a page turned redraws the reader alone', () => {
    const { redrawn } = run(paged(), [{ _tag: 'TurnPage', by: 1 }])
    expect(redrawn).toEqual({ ReaderPanelView: 1, PagedChapterView: 1 })
  })

  // The chapter waiting to be counted, read for the counter
  const counting = (model: Model): [Model, Msg] => {
    const waiting = openBookOf(model)?.counting
    if (waiting == null) {
      throw new Error('Nothing being counted')
    }
    const { chapter, layout } = waiting
    const read = [
      { _tag: 'CountDue', id: 'a', chapter, layout },
      {
        _tag: 'CountRead',
        id: 'a',
        chapter,
        layout,
        content: { html: '<p>Next.</p>', base: 'https://b.invalid/' },
        images: [],
      },
    ] satisfies Msg[]
    return [
      read.reduce(step, model),
      { _tag: 'PagesCounted', id: 'a', chapter, layout, count: 4 },
    ]
  }

  it('in pages, a chapter laid out off screen to count it redraws the reader alone, not the page shown', () => {
    const model = paged()
    const waiting = openBookOf(model)?.counting
    const { redrawn } = run(model, [
      {
        _tag: 'CountDue',
        id: 'a',
        chapter: waiting?.chapter ?? -1,
        layout: waiting?.layout ?? '',
      },
      {
        _tag: 'CountRead',
        id: 'a',
        chapter: waiting?.chapter ?? -1,
        layout: waiting?.layout ?? '',
        content: { html: '<p>Next.</p>', base: 'https://b.invalid/' },
        images: [],
      },
    ])
    // The counter, and the text it lays out, drawn
    expect(redrawn).toEqual({
      ReaderPanelView: 1,
      PageCounterView: 1,
      ArticleContentView: 1,
    })
  })

  it('in pages, a page turned while a chapter is counted redraws the reader alone', () => {
    const [model] = counting(paged())
    show(model)
    const { redrawn } = run(model, [{ _tag: 'TurnPage', by: 1 }])
    expect(redrawn).toEqual({ ReaderPanelView: 1, PagedChapterView: 1 })
  })

  it('in pages, a chapter counted redraws the reader alone', () => {
    const [model, counted] = counting(paged())
    show(model)
    const { redrawn } = run(model, [counted])
    expect(redrawn).toEqual({ ReaderPanelView: 1 })
  })

  it('on a phone in pages, the reader has no bars, and its page controls hide on a turn', () => {
    const phone = run(paged(), [
      {
        _tag: 'Layout',
        msg: {
          _tag: 'ScreenChanged',
          screen: { phone: true, reducedMotion: false },
        },
      },
    ]).model
    const area = document.querySelector('[data-chapter-area]')
    const title = document.querySelector('#page-title-content')
    // No bar of the page and no header of the reader over the pages, and no
    // room kept for them; the page is still named, for a screen reader
    expect(area).not.toBeNull()
    expect(title?.className).toBe('sr-only')
    // Back to the contents, on the page, as the back swipe is
    const back = area?.querySelector(
      'button[aria-label="Back to the table of contents"]',
    )
    expect(back).toBeInstanceOf(HTMLButtonElement)
    sent = []
    act(() => (back as HTMLButtonElement).click())
    expect(sent).toEqual([{ _tag: 'Layout', msg: { _tag: 'PhoneBack' } }])
    const reader = title?.parentElement
    expect(reader?.contains(area ?? null)).toBe(true)
    expect(reader?.querySelector('header, [inert]')).toBeNull()
    const ancestors: HTMLElement[] = []
    for (let at = area?.parentElement; at; at = at.parentElement) {
      ancestors.push(at)
    }
    expect(
      ancestors.filter((each) => each.style.getPropertyValue('--bars-height')),
    ).toEqual([])
    // The reading settings sit beside the ribbon, on the page
    expect(
      area?.querySelector('button[aria-label="Reading settings"]'),
    ).not.toBeNull()
    // A turn hides the page controls: the reader and its page redraw, the
    // chapter is not laid out again
    const { redrawn } = run(phone, [{ _tag: 'TurnPage', by: 1 }])
    expect(redrawn).toEqual({
      DrawerComponent: 1,
      ReaderPanelView: 1,
      PagedChapterView: 1,
    })
    expect(reader?.querySelector('header')).toBeNull()
    expect(
      reader?.querySelectorAll('[inert]').length,
      'back, the A and the ribbon, out of reach as they fade out',
    ).toBe(3)
  })

  it('in pages, the same layout told again redraws nothing', () => {
    const model = paged()
    expect(
      run(model, [
        {
          _tag: 'Paginated',
          id: 'a',
          chapter: 0,
          box: { width: 300, height: 500 },
          count: 3,
          settled: true,
          page: 0,
          marks: {},
        },
      ]).redrawn,
    ).toEqual({})
  })
})
