/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { type BarsPhase } from 'reader-ui/layout/bars'
import { DEFAULT_PROFILE } from 'reader-ui/profile/profile'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type PagePhone } from '../src/renderer/bars'
import {
  BooksPanelMemo,
  type BooksPanelProps,
} from '../src/renderer/panel/books'
import {
  type TocContents,
  TocPanelMemo,
  type TocPanelProps,
} from '../src/renderer/panel/toc'
import { type Msg } from '../src/renderer/type'

// The bars of the library and of the contents on a phone: the bar of the
// page and the header float over the list, which tells them how far down
// it scrolled, and a frosted strip covers the safe area while they hide

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root
let container: HTMLElement
let sent: Msg[]

const dispatch = (msg: Msg) => {
  sent.push(msg)
}

const phoneOf =
  (page: string, title: string, back: boolean) =>
  (bars: BarsPhase): PagePhone => ({
    bar: {
      page,
      title,
      back,
      searchOpen: false,
      settings: {
        profile: DEFAULT_PROFILE,
        appName: 'App',
        title: 'Settings',
        open: false,
      },
      onPage: true,
      dispatch: () => undefined,
    },
    bars,
  })

const books = (phone: PagePhone | null): BooksPanelProps => ({
  handle: { draggable: false },
  groups: [],
  closedGroups: [],
  adding: false,
  driveTakesBooks: false,
  canImport: false,
  driveBusy: false,
  touch: true,
  phone,
  dispatch,
})

const CONTENTS: TocContents = {
  book: 'a',
  nodes: [
    {
      item: {
        label: 'One',
        runs: [{ text: 'One', bold: false, italic: false }],
        path: 'c0.xhtml',
        fragment: null,
        chapter: 0,
        current: false,
        unread: true,
        lastRead: false,
      },
      children: [],
    },
  ],
  markable: true,
  canMarkRead: true,
  canMarkUnread: false,
  scroll: 0.5,
  target: [0],
  jump: null,
}

const toc = (phone: PagePhone | null): TocPanelProps => ({
  handle: { draggable: false },
  contents: CONTENTS,
  download: null,
  fontSize: 16,
  font: 'iowan',
  touch: true,
  phone,
  dispatch,
})

const LIBRARY = phoneOf('books', 'Books', false)
const CONTENTS_PAGE = phoneOf('toc', 'Table of contents', true)

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  // The list is 1000 px tall in 200 px
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(1000)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200)
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  sent = []
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const strip = () => container.querySelector('[data-safe-area-strip]')

describe('the bars of the library on a phone', () => {
  it('draw the bar of the page, with no Back, and the header over the list', () => {
    act(() => root.render(<BooksPanelMemo {...books(LIBRARY('Shown'))} />))
    const bars = container
      .querySelector('#page-title-books')
      ?.closest('div[class*="absolute"]')
    expect(bars?.textContent).toContain('Books')
    expect(bars?.querySelector('[aria-label="Add books"]')).not.toBeNull()
    expect(container.textContent).not.toContain('Back')
    expect(strip()).toBeNull()
  })

  it('tell the bars how far the list scrolled, and show them on a tap beside the books', () => {
    act(() => root.render(<BooksPanelMemo {...books(LIBRARY('Shown'))} />))
    const list = container.querySelector<HTMLElement>(
      'div[class*="flex-col p-2"]',
    )
    expect(list).not.toBeNull()
    act(() => {
      if (list !== null) {
        list.scrollTop = 300
        list.dispatchEvent(new Event('scroll'))
      }
    })
    act(() => list?.click())
    expect(sent).toEqual([
      { _tag: 'Bars', page: 'books', msg: { _tag: 'Scrolled', top: 300 } },
      { _tag: 'Bars', page: 'books', msg: { _tag: 'Show' } },
    ])
  })

  it('leave the safe area to a frosted strip while hidden, out of reach', () => {
    act(() => root.render(<BooksPanelMemo {...books(LIBRARY('Hidden'))} />))
    expect(strip()?.className).toContain('safe-area-strip')
    expect(container.querySelector('[inert]')).not.toBeNull()
  })

  it('are not drawn on a desktop, which keeps the header above the list', () => {
    act(() => root.render(<BooksPanelMemo {...books(null)} />))
    expect(container.querySelector('#page-title-books')).toBeNull()
    const list = container.querySelector<HTMLElement>(
      'div[class*="flex-col p-2"]',
    )
    expect(list).not.toBeNull()
    act(() => list?.click())
    expect(sent).toEqual([])
  })
})

describe('the bars of the contents on a phone', () => {
  it('draw the bar of the page with Back, and tell the bars where the restore put the contents', () => {
    act(() => root.render(<TocPanelMemo {...toc(CONTENTS_PAGE('Shown'))} />))
    expect(container.textContent).toContain('Back')
    // Restored half way: 400 px down, which is no scroll of the reader
    expect(sent).toEqual([
      { _tag: 'Bars', page: 'toc', msg: { _tag: 'Placed', top: 400 } },
    ])
  })

  it('stay shown when the button of the header moves the contents to the current entry', () => {
    act(() => root.render(<TocPanelMemo {...toc(CONTENTS_PAGE('Shown'))} />))
    sent = []
    const row = container.querySelector('[data-entry="0"]')?.firstElementChild
    if (!(row instanceof HTMLElement)) {
      throw new Error('no row')
    }
    // 500 px under the top of what shows, which is 400 px down
    row.getBoundingClientRect = () => ({ top: 500 }) as DOMRect
    // The bars and their gap cover the top 100 px of the contents (jsdom
    // does not work out the `calc` of `underBars`)
    const computed = window.getComputedStyle
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element) =>
      element.tagName === 'NAV'
        ? ({ paddingTop: '100px' } as CSSStyleDeclaration)
        : computed(element),
    )
    act(() =>
      root.render(
        <TocPanelMemo
          {...toc(CONTENTS_PAGE('Shown'))}
          contents={{ ...CONTENTS, jump: 1 }}
        />,
      ),
    )
    // The row, 900 px down, in the middle of the 100 px under the bars:
    // 150 px down what shows. Placed first, so the scroll kept does not
    // count as one that hides them
    expect(sent).toEqual([
      { _tag: 'Bars', page: 'toc', msg: { _tag: 'Placed', top: 750 } },
      { _tag: 'ContentsScrolled', id: 'a', progress: 750 / 800, top: 750 },
    ])
  })

  it('tell nothing of the restore on a desktop', () => {
    act(() => root.render(<TocPanelMemo {...toc(null)} />))
    expect(sent).toEqual([])
  })

  it('show on a tap beside the entries, not on an entry', () => {
    act(() => root.render(<TocPanelMemo {...toc(CONTENTS_PAGE('Hidden'))} />))
    sent.length = 0
    const nav = container.querySelector<HTMLElement>(
      'nav[aria-label="Table of contents"]',
    )
    act(() => nav?.click())
    expect(sent).toEqual([{ _tag: 'Bars', page: 'toc', msg: { _tag: 'Show' } }])
    sent.length = 0
    act(() =>
      container
        .querySelector<HTMLButtonElement>('nav li button:not([aria-label])')
        ?.click(),
    )
    expect(sent).toEqual([
      { _tag: 'GoTo', path: 'c0.xhtml', fragment: null, via: 'contents' },
    ])
  })
})
