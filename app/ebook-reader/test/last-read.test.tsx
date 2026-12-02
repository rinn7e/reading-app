/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type BookRow, BookRowMemo } from '../src/renderer/panel/books'
import {
  type TocContents,
  type TocItem,
  TocPanelMemo,
  type TocPanelProps,
} from '../src/renderer/panel/toc'
import { type Msg } from '../src/renderer/type'

// The Last read marks of the Books panel and of the table of contents, and
// the scroll of the contents, kept and restored

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const ROW: BookRow = {
  id: 'a',
  fileName: 'a.epub',
  place: { _tag: 'Local' },
  read: { title: 'A', author: null, unread: 2 },
  error: null,
  current: false,
  movable: false,
  download: null,
  lastRead: false,
}

const item = (label: string, chapter: number, lastRead = false): TocItem => ({
  label,
  runs: [{ text: label, bold: false, italic: false }],
  path: `c${chapter}.xhtml`,
  fragment: null,
  chapter,
  current: false,
  unread: true,
  lastRead,
})

const contents = (book: string, scroll: number): TocContents => ({
  book,
  nodes: [
    { item: item('One', 0), children: [] },
    { item: item('Two', 1, true), children: [] },
  ],
  markable: true,
  canMarkRead: true,
  canMarkUnread: false,
  scroll,
})

let root: Root
let container: HTMLElement
let sent: Msg[]

const dispatch = (msg: Msg) => {
  sent.push(msg)
}

const panel = (shown: TocContents | null): TocPanelProps => ({
  handle: { draggable: false, title: '' },
  contents: shown,
  download: null,
  fontSize: 16,
  font: 'iowan',
  touch: false,
  phone: null,
  dispatch,
})

// jsdom lays nothing out: the area of the contents is 1000 px of entries in
// 200 px, or none while it is hidden
const size = { client: 200 }
const sized = (area: HTMLElement) => {
  Object.defineProperty(area, 'scrollHeight', { get: () => 1000 })
  Object.defineProperty(area, 'clientHeight', { get: () => size.client })
}

// The observers of the size of the area, called as a resize would
const observers: (() => void)[] = []
const resized = () => act(() => observers.forEach((each) => each()))

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        observers.push(callback)
      }
      observe() {}
      disconnect() {}
    },
  )
  size.client = 200
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  sent = []
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
  observers.length = 0
})

describe('the Last read marks', () => {
  it('mark the book read last in the Books panel', () => {
    const show = (row: BookRow) =>
      act(() =>
        root.render(
          <ul>
            <BookRowMemo row={row} touch={false} dispatch={dispatch} />
          </ul>,
        ),
      )
    show(ROW)
    expect(container.textContent).not.toContain('Last read')
    show({ ...ROW, lastRead: true })
    const button = container.querySelector('[data-book="a"]')
    expect(button?.textContent).toContain('Last read')
  })

  it('mark the entry of the place reached, which goes on at that place', () => {
    act(() => root.render(<TocPanelMemo {...panel(contents('a', 0))} />))
    const rows = [...container.querySelectorAll('nav button:not([aria-label])')]
    expect(rows.map((row) => row.textContent?.includes('Last read'))).toEqual([
      false,
      true,
    ])
    act(() => (rows[1] as HTMLButtonElement).click())
    act(() => (rows[0] as HTMLButtonElement).click())
    expect(sent).toEqual([
      { _tag: 'ContinueReading' },
      { _tag: 'GoTo', path: 'c0.xhtml', fragment: null, via: 'contents' },
    ])
  })
})

describe('the scroll of the contents', () => {
  const area = () => {
    const nav = container.querySelector('nav')
    if (nav === null) {
      throw new Error('no contents')
    }
    return nav
  }

  it('is sent as the reader scrolls, not when it is restored', () => {
    act(() => root.render(<TocPanelMemo {...panel(null)} />))
    sized(area())
    act(() => root.render(<TocPanelMemo {...panel(contents('a', 0.5))} />))
    // Restored where it was left once the book shows
    expect(area().scrollTop).toBe(400)
    act(() => {
      area().dispatchEvent(new Event('scroll'))
    })
    expect(sent).toEqual([])
    act(() => {
      area().scrollTop = 600
      area().dispatchEvent(new Event('scroll'))
    })
    expect(sent).toEqual([
      { _tag: 'ContentsScrolled', id: 'a', progress: 0.75, top: 600 },
    ])
  })

  it('is restored once per book, not on each scroll kept', () => {
    act(() => root.render(<TocPanelMemo {...panel(null)} />))
    sized(area())
    act(() => root.render(<TocPanelMemo {...panel(contents('a', 0.5))} />))
    act(() => {
      area().scrollTop = 100
    })
    // The scroll kept comes back as a prop: the area stays where it is
    act(() => root.render(<TocPanelMemo {...panel(contents('a', 0.125))} />))
    expect(area().scrollTop).toBe(100)
    // Another book opens where its own contents were left
    act(() => root.render(<TocPanelMemo {...panel(contents('b', 1))} />))
    expect(area().scrollTop).toBe(800)
  })

  it('is restored once the area has room: a panel hidden, then shown', () => {
    size.client = 0
    act(() => root.render(<TocPanelMemo {...panel(null)} />))
    sized(area())
    act(() => root.render(<TocPanelMemo {...panel(contents('a', 0.5))} />))
    expect(area().scrollTop).toBe(0)
    // Shown: the scroll kept last
    act(() => root.render(<TocPanelMemo {...panel(contents('a', 0.25))} />))
    size.client = 200
    resized()
    expect(area().scrollTop).toBe(200)
    // Hidden and shown again, which loses the scroll of the area
    size.client = 0
    resized()
    area().scrollTop = 0
    size.client = 200
    resized()
    expect(area().scrollTop).toBe(200)
    expect(sent).toEqual([])
  })
})
