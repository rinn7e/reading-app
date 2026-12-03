/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type BookRow, BookRowMemo } from '../src/renderer/panel/books'
import {
  ADDED_TIP,
  type TocContents,
  type TocItem,
  TocPanelMemo,
  type TocPanelProps,
} from '../src/renderer/panel/toc'
import { type Msg } from '../src/renderer/type'

// The Last read marks of the Books panel and of the table of contents, the
// Not in contents mark of an entry the app added, and the scroll of the
// contents, kept and restored

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const ROW: BookRow = {
  id: 'a',
  fileName: 'a.epub',
  place: { _tag: 'Local' },
  read: { title: 'A', author: null, unread: 2, bookmarks: 0 },
  error: null,
  current: false,
  movable: false,
  download: null,
  lastRead: false,
}

const item = (
  label: string,
  chapter: number,
  lastRead = false,
  added = false,
): TocItem => ({
  label,
  runs: [{ text: label, bold: false, italic: false }],
  path: `c${chapter}.xhtml`,
  fragment: null,
  chapter,
  current: false,
  unread: true,
  lastRead,
  added,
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
  target: [1],
  jump: null,
  bookmarks: [],
})

let root: Root
let container: HTMLElement
let sent: Msg[]

const dispatch = (msg: Msg) => {
  sent.push(msg)
}

const panel = (shown: TocContents | null): TocPanelProps => ({
  handle: { draggable: false, title: '' },
  tab: 'contents',
  pages: true,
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

describe('the Not in contents mark', () => {
  const rowsOf = (...items: TocItem[]) => {
    act(() =>
      root.render(
        <TocPanelMemo
          {...panel({
            ...contents('a', 0),
            nodes: items.map((each) => ({ item: each, children: [] })),
          })}
        />,
      ),
    )
    return [...container.querySelectorAll('nav button:not([aria-label])')]
  }
  // What a row shows, without what only a screen reader hears
  const shown = (row: Element) => {
    const copy = row.cloneNode(true) as Element
    copy.querySelectorAll('.sr-only').forEach((each) => each.remove())
    return copy.textContent?.replace(/\s+/g, ' ').trim()
  }

  // The marks of a row, as a screen reader hears them: icons on screen
  const marksOf = (row: Element) =>
    [...row.querySelectorAll('[data-tooltip-trigger] .sr-only')].map(
      (each) => each.textContent,
    )

  it('marks an entry the app added with an icon, and none of the book', () => {
    const rows = rowsOf(item('One', 0), item('The Opener', 1, false, true))
    // Icons only: the names keep their room
    expect(rows.map(shown)).toEqual(['1.One', '2.The Opener'])
    expect(marksOf(rows[0] as Element)).toEqual([])
    expect(marksOf(rows[1] as Element)).toEqual([
      'not in the contents of the book',
    ])
    expect(rows[1]?.querySelector('[data-tooltip-trigger] svg')).not.toBeNull()
    // Its name in the colour of any entry: only read or not read changes it
    expect(rows[1]?.querySelector('.text-theme-text-muted.flex-1')).toBeNull()
  })

  it('is said in full to a screen reader, and explained on a desktop', () => {
    const [row] = rowsOf(item('The Opener', 1, false, true))
    expect(row?.textContent).toContain('not in the contents of the book')
    expect(row?.querySelectorAll('[data-tooltip-trigger]').length).toBe(1)
    expect(ADDED_TIP.text).toContain('leaves it out')
  })

  it('shows after Last read on a row with both', () => {
    const [row] = rowsOf(item('The Opener', 1, true, true))
    // Last read in words, then the icon of an added entry
    expect(shown(row as Element)).toBe('1.The Opener Last read')
    expect(marksOf(row as Element)).toEqual(['not in the contents of the book'])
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

describe('the button that shows the current entry', () => {
  const area = () => {
    const nav = container.querySelector('nav')
    if (nav === null) {
      throw new Error('no contents')
    }
    return nav
  }
  const button = () => {
    const found = container.querySelector(
      'button[aria-label="Scroll to the current entry"]',
    )
    if (!(found instanceof HTMLButtonElement)) {
      throw new Error('no button')
    }
    return found
  }
  // The row of the second entry, 500 px down the contents and 40 px tall
  const laidOut = () => {
    sized(area())
    const row = container.querySelector('[data-entry="1"]')?.firstElementChild
    if (!(row instanceof HTMLElement)) {
      throw new Error('no row')
    }
    row.getBoundingClientRect = () => ({ top: 500 }) as DOMRect
    Object.defineProperty(row, 'offsetHeight', { get: () => 40 })
  }
  const pressed = (jump: number | null): TocContents => ({
    ...contents('a', 0),
    jump,
  })

  it('asks for the entry, and is disabled with none', () => {
    act(() => root.render(<TocPanelMemo {...panel(pressed(null))} />))
    expect(button().disabled).toBe(false)
    act(() => button().click())
    expect(sent).toEqual([{ _tag: 'ShowCurrentEntry' }])
    act(() =>
      root.render(
        <TocPanelMemo {...panel({ ...pressed(null), target: null })} />,
      ),
    )
    expect(button().disabled).toBe(true)
  })

  it('centres the entry once per press, kept as a scroll', () => {
    act(() => root.render(<TocPanelMemo {...panel(pressed(null))} />))
    laidOut()
    act(() => root.render(<TocPanelMemo {...panel(pressed(1))} />))
    // Its middle, 520 px down, in the middle of the 200 px shown
    expect(area().scrollTop).toBe(420)
    // A keyboard goes on from the entry
    expect(document.activeElement?.textContent).toContain('Two')
    expect(sent).toEqual([
      { _tag: 'ContentsScrolled', id: 'a', progress: 420 / 800, top: 420 },
    ])
    // The scroll event of the jump is not sent again
    act(() => {
      area().dispatchEvent(new Event('scroll'))
    })
    expect(sent).toHaveLength(1)
    // Drawn again for the same press, it stays where the reader goes
    act(() => {
      area().scrollTop = 0
    })
    act(() =>
      root.render(
        <TocPanelMemo {...panel({ ...pressed(1), scroll: 420 / 800 })} />,
      ),
    )
    expect(area().scrollTop).toBe(0)
    // The next press goes there again
    act(() => root.render(<TocPanelMemo {...panel(pressed(2))} />))
    expect(area().scrollTop).toBe(420)
  })

  it('finds an entry under a heading by its path', () => {
    const nested: TocContents = {
      ...contents('a', 0),
      nodes: [
        { item: item('One', 0), children: [] },
        {
          item: item('Part', -1),
          children: [{ item: item('Two', 1, true), children: [] }],
        },
      ],
      target: [1, 0],
      jump: null,
    }
    act(() => root.render(<TocPanelMemo {...panel(nested)} />))
    sized(area())
    const row = container.querySelector('[data-entry="1.0"]')?.firstElementChild
    if (!(row instanceof HTMLElement)) {
      throw new Error('no row')
    }
    row.getBoundingClientRect = () => ({ top: 500 }) as DOMRect
    act(() => root.render(<TocPanelMemo {...panel({ ...nested, jump: 1 })} />))
    expect(area().scrollTop).toBe(400)
    expect(document.activeElement?.textContent).toContain('Two')
  })

  it('does not go to a press made in a book shown again', () => {
    act(() => root.render(<TocPanelMemo {...panel(pressed(null))} />))
    laidOut()
    act(() => root.render(<TocPanelMemo {...panel(pressed(1))} />))
    sent = []
    // Another book, then the first one again, whose press is still the last
    act(() => root.render(<TocPanelMemo {...panel(contents('b', 0))} />))
    act(() => root.render(<TocPanelMemo {...panel(pressed(1))} />))
    expect(area().scrollTop).toBe(0)
    expect(sent).toEqual([])
    // A new press there goes to its entry
    act(() => root.render(<TocPanelMemo {...panel(pressed(2))} />))
    expect(area().scrollTop).toBe(420)
  })

  it('does not go to a press made before it was drawn', () => {
    act(() => root.render(<TocPanelMemo {...panel(pressed(3))} />))
    sized(area())
    resized()
    // Restored where it was left, at the top
    expect(area().scrollTop).toBe(0)
    expect(sent).toEqual([])
  })
})
