/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  type BookmarkItem,
  type TocContents,
  TocPanelMemo,
  type TocPanelProps,
} from '../src/renderer/panel/toc'
import { type Msg, type TocTab } from '../src/renderer/type'

// The Bookmarks tab of the Table of contents panel: its rows, a pick, and
// their actions on hover or from the drawer

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root
let container: HTMLElement
let sent: Msg[]

const dispatch = (msg: Msg) => {
  sent.push(msg)
}

const MARK: BookmarkItem = {
  id: 'b1',
  title: 'It was a dark and stormy night',
  named: false,
  entry: 'Two',
  page: 3,
  current: true,
}

const contents = (bookmarks: BookmarkItem[]): TocContents => ({
  book: 'a',
  nodes: [],
  markable: true,
  canMarkRead: true,
  canMarkUnread: false,
  scroll: 0,
  target: null,
  jump: null,
  bookmarks,
})

const panel = (
  tab: TocTab,
  bookmarks: BookmarkItem[],
  touch = false,
): TocPanelProps => ({
  handle: { draggable: false },
  tab,
  pages: true,
  contents: contents(bookmarks),
  download: null,
  fontSize: 16,
  font: 'iowan',
  touch,
  phone: null,
  dispatch,
})

const show = (props: TocPanelProps) =>
  act(() => root.render(<TocPanelMemo {...props} />))

const click = (label: string) => {
  const button = Array.from(container.querySelectorAll('button')).find(
    (each) =>
      each.getAttribute('aria-label') === label ||
      each.textContent?.trim() === label,
  )
  if (button === undefined) {
    throw new Error(`no button ${label}`)
  }
  act(() => button.click())
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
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
})

describe('the Bookmarks tab', () => {
  it('is a tab of the header beside the contents, which stay drawn', () => {
    show(panel('contents', [MARK]))
    const tabs = Array.from(container.querySelectorAll('[role="tab"]'))
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Contents',
      'Bookmarks',
    ])
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true')
    click('Bookmarks')
    expect(sent).toEqual([{ _tag: 'ShowTocTab', tab: 'bookmarks' }])
    show(panel('bookmarks', [MARK]))
    // The contents keep their scroll while hidden; their buttons go
    expect(container.querySelector('nav')?.hidden).toBe(true)
    expect(
      container.querySelector('[aria-label="Scroll to the current entry"]'),
    ).toBeNull()
  })

  it('ties each tab to its list, and moves between them with the arrows', () => {
    show(panel('contents', [MARK]))
    const tab = (name: string) =>
      container.querySelector<HTMLElement>(`#toc-tab-${name}`)
    expect(tab('contents')?.getAttribute('aria-controls')).toBe(
      'toc-panel-contents',
    )
    expect(container.querySelector('nav')?.getAttribute('role')).toBe(
      'tabpanel',
    )
    expect(tab('bookmarks')?.tabIndex).toBe(-1)
    act(() =>
      tab('contents')?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
      ),
    )
    expect(sent).toEqual([{ _tag: 'ShowTocTab', tab: 'bookmarks' }])
    expect(document.activeElement).toBe(tab('bookmarks'))
  })

  it('lists each bookmark with the entry of its chapter, and goes there when picked', () => {
    show(
      panel('bookmarks', [
        MARK,
        { ...MARK, id: 'b2', named: true, title: 'The storm', current: false },
      ]),
    )
    const rows = Array.from(
      container.querySelectorAll('[role="tabpanel"] li'),
    ).map((row) => row.textContent)
    expect(rows[0]).toContain('“It was a dark and stormy night…”')
    expect(rows[0]).toContain('Two · page 4')
    expect(rows[1]).toContain('The storm')
    expect(
      container.querySelector('[aria-current="location"]')?.textContent,
    ).toContain('stormy')
    click('“It was a dark and stormy night…”Two · page 4')
    expect(sent).toEqual([{ _tag: 'GoToBookmark', id: 'b1' }])
  })

  it('renames or removes one from its buttons on hover', () => {
    show(panel('bookmarks', [MARK]))
    click(`Rename the bookmark: ${MARK.title}`)
    click(`Remove the bookmark: ${MARK.title}`)
    expect(sent).toEqual([
      { _tag: 'RenameBookmark', id: 'b1' },
      { _tag: 'RemoveBookmark', id: 'b1' },
    ])
  })

  it('opens the drawer of its actions with no hover', () => {
    show(panel('bookmarks', [MARK], true))
    expect(
      container.querySelector('[aria-label^="Rename the bookmark"]'),
    ).toBeNull()
    click(`Actions of ${MARK.title}`)
    expect(sent).toEqual([
      {
        _tag: 'Actions',
        msg: {
          _tag: 'Open',
          internal: {
            _tag: 'Bookmark',
            book: 'a',
            id: 'b1',
            title: MARK.title,
          },
        },
      },
    ])
  })

  it('says how to add one when the book has none', () => {
    show(panel('bookmarks', []))
    expect(container.textContent).toContain('No bookmarks in this book yet')
  })
})

describe('the Table of contents panel in Scroll mode and in pages', () => {
  it('has no Bookmarks tab in Scroll mode, whose bookmarks are pages', () => {
    show({ ...panel('contents', [MARK]), pages: false })
    expect(container.querySelector('[role="tablist"]')).toBeNull()
    expect(container.textContent).toContain('Table of contents')
  })

  it('lists the pages of a chapter under its entry, a pick opening that page', () => {
    const item = {
      label: 'Two',
      runs: [{ text: 'Two', bold: false, italic: false }],
      path: 'c1.xhtml',
      fragment: null,
      chapter: 1,
      current: true,
      unread: false,
      lastRead: false,
      pages: { count: 3, current: 1 },
    }
    show({
      ...panel('contents', []),
      contents: {
        ...contents([]),
        nodes: [{ item, children: [] }],
      },
    })
    expect(container.querySelector('summary')?.textContent).toBe('3 pages')
    expect(container.querySelector('[aria-current="page"]')?.textContent).toBe(
      '2',
    )
    click('Page 3 of 3')
    expect(sent).toEqual([{ _tag: 'GoToPage', chapter: 1, page: 2 }])
  })
})
