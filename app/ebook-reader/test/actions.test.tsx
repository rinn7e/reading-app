/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { showToast } from 'reader-ui/toast/toast'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  ActionsDrawerMemo,
  type ActionsMsg,
  type RowActions,
  hasNoHover,
  rowActionsOf,
} from '../src/renderer/actions'
import { type Book, START } from '../src/renderer/library'
import { booksPanelProps } from '../src/renderer/panel/books'
import { escapeMsg } from '../src/renderer/subscription'
import { type Model, type Msg, dialogOf } from '../src/renderer/type'
import { modelWith, update } from '../src/renderer/update'
import { copiedAbout } from '../src/renderer/web'
import { type LibraryState } from '../src/shared/api'

// The drawer of the actions of a row, on a device with no hover: its
// phases are model state, and an action picked in it closes it and does
// what the hover button of the row does

const step = (model: Model, msg: Msg): Model => update(msg, model)[0]
const drawer = (model: Model, msg: ActionsMsg): Model =>
  step(model, { _tag: 'Actions', msg })

const BOOK: Extract<RowActions, { _tag: 'Book' }> = {
  _tag: 'Book',
  id: 'a',
  title: 'A',
  inDrive: false,
  movable: true,
  url: null,
  note: null,
}
const ENTRY: RowActions = {
  _tag: 'Entry',
  book: 'a',
  chapter: 2,
  label: 'Two',
  read: false,
}

const phase = (model: Model) => model.actions.animate._tag

// Opened for a row, and slid in
const opened = (row: RowActions, from: Model = modelWith()): Model => {
  const mounting = drawer(from, { _tag: 'Open', internal: row })
  const sliding = drawer(mounting, {
    _tag: 'MountFrame',
    seq: mounting.actions.seq,
  })
  return drawer(sliding, { _tag: 'TransitionEnd' })
}

// What picking an action of the drawer sends: the message of the row,
// under the key of the row the drawer showed
const pick = (model: Model, row: RowActions, index: number): Model => {
  const action = rowActionsOf(row)[index]
  if (action === undefined) {
    throw new Error(`no action ${index}`)
  }
  return drawer(model, {
    _tag: 'ContentMsg',
    key: model.actions.config.uniqueKeyField(row),
    msg: action.msg,
  })
}

// Two books of a library folder, of three chapters each, with one open
const EPUB = {
  title: 'A',
  author: null,
  chapters: ['c0.xhtml', 'c1.xhtml', 'c2.xhtml'],
  toc: [],
  names: [],
  mediaTypes: {},
}

const openIn = (model: Model, id: string): Model =>
  (
    [
      { _tag: 'OpenBook', id },
      { _tag: 'BookOpened', id, epub: EPUB },
    ] satisfies Msg[]
  ).reduce(step, model)

const reading = (id: string): Model => {
  const kept = (each: string): Book => ({
    id: each,
    title: each.toUpperCase(),
    author: null,
    addedAt: 0,
    position: START,
    read: [],
    marks: {},
    chapters: [0, 1, 2],
    contentsScroll: { progress: 0, at: 0 },
    bookmarks: { kept: {}, removed: {} },
  })
  const files: LibraryState['files'] = ['a', 'b'].map((each) => ({
    id: each,
    fileName: `${each}.epub`,
    folder: '/Books',
    subfolder: '',
    modifiedAt: 0,
    source: 'local',
    cached: true,
    imported: false,
    size: null,
  }))
  const asked = step(modelWith([kept('a'), kept('b')]), { _tag: 'Rescan' })
  const scanned = step(asked, {
    _tag: 'Scanned',
    state: {
      settings: { folders: ['/Books'], addTo: '/Books', addToDrive: true },
      files,
      browser: null,
      drive: {
        available: false,
        connected: false,
        canImport: false,
        error: null,
      },
    },
    seq: asked.scanSeq,
  })
  return openIn(scanned, id)
}

const readOf = (model: Model, id: string) =>
  model.books.find((each) => each.id === id)?.read

describe('the device', () => {
  it('starts with a mouse, until asked, and gives the panels what it is', () => {
    const model = modelWith()
    expect(model.touch).toBe(false)
    const touch = step(model, { _tag: 'TouchChecked', touch: true })
    expect(touch.touch).toBe(true)
    expect(booksPanelProps(touch, { draggable: true }, () => {}).touch).toBe(
      true,
    )
  })
})

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

// What a test leaves behind, also when it fails: a stub, a drawer shown
const cleanups: (() => void)[] = []
afterEach(() => {
  vi.unstubAllGlobals()
  cleanups.splice(0).forEach((cleanup) => cleanup())
})

describe('a device with no hover', () => {
  it('is one whose pointer is a finger, or that has no hover', () => {
    const asked: string[] = []
    vi.stubGlobal('matchMedia', (query: string) => {
      asked.push(query)
      return { matches: true }
    })
    expect(hasNoHover()).toBe(true)
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    expect(hasNoHover()).toBe(false)
    expect(asked).toEqual(['(hover: none), (pointer: coarse)'])
  })
})

describe('the actions of a row', () => {
  it('offer what the hover buttons of the row do', () => {
    expect(rowActionsOf(BOOK).map((action) => action.label)).toEqual([
      'Move to Google Drive',
      'Remove',
    ])
    expect(
      rowActionsOf({ ...BOOK, movable: false, inDrive: true }).map((action) => [
        action.label,
        action.msg,
      ]),
    ).toEqual([
      [
        'Move to the trash of Google Drive',
        { _tag: 'OpenDialog', dialog: { _tag: 'RemoveBook', id: 'a' } },
      ],
    ])
    // A book of the web: its link and its share link copied, and it leaves
    // the library
    expect(
      rowActionsOf({
        ...BOOK,
        movable: false,
        url: 'https://e.org/a.epub',
      }).map((action) => [action.label, action.msg]),
    ).toEqual([
      ['Copy link', { _tag: 'CopyBookUrl', url: 'https://e.org/a.epub' }],
      [
        'Copy share link',
        { _tag: 'CopyShareLink', url: 'https://e.org/a.epub' },
      ],
      [
        'Remove from the library',
        { _tag: 'OpenDialog', dialog: { _tag: 'RemoveBook', id: 'a' } },
      ],
    ])
    expect(rowActionsOf(ENTRY).map((action) => action.msg)).toEqual([
      { _tag: 'MarkChapter', book: 'a', chapter: 2, read: true },
    ])
    expect(
      rowActionsOf({ ...ENTRY, read: true }).map((action) => action.label),
    ).toEqual(['Mark as unread'])
  })
})

describe('the drawer of the actions', () => {
  it('slides in, then out when dismissed, keeping the row while it closes', () => {
    const mounting = drawer(modelWith(), { _tag: 'Open', internal: BOOK })
    expect(phase(mounting)).toBe('Mounting')
    const open = opened(BOOK)
    expect(phase(open)).toBe('Visible')
    // A drag down, a tap outside and Escape all dismiss it
    const closing = drawer(open, { _tag: 'Dismiss' })
    expect(closing.actions.animate).toEqual({
      _tag: 'AnimateOut',
      internal: BOOK,
    })
    expect(phase(drawer(closing, { _tag: 'TransitionEnd' }))).toBe('Invisible')
  })

  it('closes and does the action picked', () => {
    const open = opened(BOOK)
    const picked = pick(open, BOOK, 1)
    expect(phase(picked)).toBe('AnimateOut')
    expect(dialogOf(picked)).toEqual({ _tag: 'RemoveBook', id: 'a' })
    const moved = pick(open, BOOK, 0)
    expect(dialogOf(moved)).toEqual({ _tag: 'MoveToDrive', id: 'a' })
  })

  it('does an action picked while it still slides in', () => {
    const mounting = drawer(modelWith(), { _tag: 'Open', internal: BOOK })
    expect(dialogOf(pick(mounting, BOOK, 1))).toEqual({
      _tag: 'RemoveBook',
      id: 'a',
    })
  })

  it('does an action once, not again while it closes', () => {
    const picked = pick(opened(BOOK), BOOK, 1)
    const closed = step(picked, { _tag: 'CloseDialog' })
    expect(pick(closed, BOOK, 1)).toEqual(closed)
  })

  it('drops a pick of a row it no longer shows', () => {
    // Opened for an entry while the actions of the book still closed
    const entry = drawer(pick(opened(BOOK), BOOK, 1), {
      _tag: 'Open',
      internal: ENTRY,
    })
    const closed = step(entry, { _tag: 'CloseDialog' })
    expect(pick(closed, BOOK, 1)).toEqual(closed)
  })

  it('marks the chapter of an entry of the book open', () => {
    const picked = pick(opened(ENTRY, reading('a')), ENTRY, 0)
    expect(phase(picked)).toBe('AnimateOut')
    expect(readOf(picked, 'a')).toEqual([2])
  })

  it('marks nothing once another book is open', () => {
    // Back to another book while the drawer of an entry of A shows
    const elsewhere = openIn(opened(ENTRY, reading('a')), 'b')
    const picked = pick(elsewhere, ENTRY, 0)
    expect(phase(picked)).toBe('AnimateOut')
    expect(readOf(picked, 'a')).toEqual([])
    expect(readOf(picked, 'b')).toEqual([])
  })
})

describe('Escape', () => {
  it('closes the dialog first, then the drawer, then a floating panel', () => {
    const open = opened(BOOK)
    expect(escapeMsg(open)).toEqual({
      _tag: 'Actions',
      msg: { _tag: 'Dismiss' },
    })
    expect(
      escapeMsg(
        update(
          { _tag: 'OpenDialog', dialog: { _tag: 'RemoveBook', id: 'a' } },
          open,
        )[0],
      ),
    ).toEqual({ _tag: 'CloseDialog' })
    expect(escapeMsg(drawer(open, { _tag: 'Dismiss' }))).toEqual({
      _tag: 'Layout',
      msg: { _tag: 'CloseTopFloating' },
    })
  })
})

describe('the view of the drawer', () => {
  it('shows the title of the row and sends the action picked under its key', () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    cleanups.push(() => {
      act(() => root.unmount())
      container.remove()
    })
    const sent: ActionsMsg[] = []
    act(() =>
      root.render(
        <ActionsDrawerMemo
          model={opened(BOOK).actions}
          dispatch={(msg) => {
            sent.push(msg)
          }}
        />,
      ),
    )
    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog?.querySelector('h2')?.textContent).toBe('A')
    const remove = Array.from(dialog?.querySelectorAll('button') ?? []).find(
      (button) => button.textContent === 'Remove',
    )
    act(() => remove?.click())
    expect(sent).toEqual([
      {
        _tag: 'ContentMsg',
        key: 'book:a',
        msg: { _tag: 'OpenDialog', dialog: { _tag: 'RemoveBook', id: 'a' } },
      },
    ])
  })
})

describe('Copy share link in the drawer of a book of the web', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('closes the drawer and answers with a toast once the link is copied', async () => {
    const url = 'https://e.org/a.epub'
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: { writeText: () => Promise.resolve() },
    })
    const row: RowActions = { ...BOOK, movable: false, url }
    const shown = opened(row)
    const action = rowActionsOf(row).find(
      (each) => each.label === 'Copy share link',
    )
    if (action === undefined) {
      throw new Error('no Copy share link')
    }
    const [closed, cmd] = update(
      {
        _tag: 'Actions',
        msg: {
          _tag: 'ContentMsg',
          key: shown.actions.config.uniqueKeyField(row),
          msg: action.msg,
        },
      },
      shown,
    )
    expect(phase(closed)).not.toBe(phase(shown))
    const sent: Msg[] = []
    cmd.execute((msg) => sent.push(msg))
    await new Promise((done) => setTimeout(done, 0))
    expect(sent).toContainEqual({
      _tag: 'Toast',
      msg: showToast(
        'Share link copied',
        'Done',
        copiedAbout('ShareLink', url),
      ),
    })
  })
})
