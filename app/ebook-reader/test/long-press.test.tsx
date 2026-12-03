/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LONG_PRESS_MS, movedTooFar } from '../src/renderer/long-press'
import { type BookRow, BookRowMemo } from '../src/renderer/panel/books'
import { type TocItem, TocRowMemo } from '../src/renderer/panel/toc'
import { type Msg } from '../src/renderer/type'

// A long press on a row of a device with no hover opens its actions; a
// mouse keeps the buttons a hover shows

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
  movable: true,
  download: null,
  lastRead: false,
}

const ITEM: TocItem = {
  label: 'One',
  runs: [{ text: 'One', bold: false, italic: false }],
  path: 'c0.xhtml',
  fragment: null,
  chapter: 0,
  current: false,
  unread: true,
  lastRead: false,
  added: false,
}

let root: Root
let container: HTMLElement
let sent: Msg[]

const dispatch = (msg: Msg) => {
  sent.push(msg)
}

const showBook = (touch: boolean) =>
  act(() =>
    root.render(
      <ul>
        <BookRowMemo row={ROW} touch={touch} dispatch={dispatch} />
      </ul>,
    ),
  )

// A touch event with one finger at `x`, `y` (jsdom has no `Touch`)
const touch = (
  target: Element,
  type: string,
  at: { x: number; y: number } | null,
): Event => {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'touches', {
    value: at === null ? [] : [{ clientX: at.x, clientY: at.y }],
  })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

// The names of the buttons of a row beside the row itself
const labels = () =>
  Array.from(container.querySelectorAll('button[aria-label]')).map((button) =>
    button.getAttribute('aria-label'),
  )

const rowButton = () => {
  const button = container.querySelector('li > button')
  if (button === null) {
    throw new Error('no row')
  }
  return button
}

const OPENED_BOOK: Msg = {
  _tag: 'Actions',
  msg: {
    _tag: 'Open',
    internal: {
      _tag: 'Book',
      id: 'a',
      title: 'A',
      inDrive: false,
      movable: true,
      url: null,
      note: null,
    },
  },
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  sent = []
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
})

describe('a finger on a row', () => {
  it('moves only a little to still press', () => {
    expect(movedTooFar({ x: 0, y: 0 }, { x: 10, y: -10 })).toBe(false)
    expect(movedTooFar({ x: 0, y: 0 }, { x: 0, y: 11 })).toBe(true)
  })

  it('opens the actions of a book once it rests, and the tap does not open the book', () => {
    showBook(true)
    // No hover buttons on a device with no hover: its actions button
    expect(labels()).toEqual(['Actions of A'])
    touch(rowButton(), 'touchstart', { x: 5, y: 5 })
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS - 1))
    expect(sent).toEqual([])
    act(() => vi.advanceTimersByTime(1))
    expect(sent).toEqual([OPENED_BOOK])
    expect(touch(rowButton(), 'touchend', null).defaultPrevented).toBe(true)
  })

  it('leaves a short tap and a scroll alone', () => {
    showBook(true)
    touch(rowButton(), 'touchstart', { x: 5, y: 5 })
    expect(touch(rowButton(), 'touchend', null).defaultPrevented).toBe(false)
    touch(rowButton(), 'touchstart', { x: 5, y: 5 })
    touch(rowButton(), 'touchmove', { x: 5, y: 40 })
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS))
    expect(sent).toEqual([])
  })

  it('opens the actions instead of the menu of the system', () => {
    showBook(true)
    const menu = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
    })
    act(() => {
      rowButton().dispatchEvent(menu)
    })
    expect(menu.defaultPrevented).toBe(true)
    expect(sent).toEqual([OPENED_BOOK])
  })

  it('opens the actions of an entry of the contents', () => {
    act(() =>
      root.render(
        <TocRowMemo
          book='b1'
          item={ITEM}
          index={0}
          depth={0}
          markable={true}
          touch={true}
          dispatch={dispatch}
        />,
      ),
    )
    expect(labels()).toEqual(['Actions of One'])
    touch(container.querySelector('button') as Element, 'touchstart', {
      x: 5,
      y: 5,
    })
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS))
    expect(sent).toEqual([
      {
        _tag: 'Actions',
        msg: {
          _tag: 'Open',
          internal: {
            _tag: 'Entry',
            book: 'b1',
            chapter: 0,
            label: 'One',
            read: false,
          },
        },
      },
    ])
  })
})

describe('a mouse', () => {
  it('keeps the hover buttons, and a press of a row opens nothing more', () => {
    showBook(false)
    expect(labels()).toEqual(['Move A to Google Drive', 'Remove A'])
    touch(rowButton(), 'touchstart', { x: 5, y: 5 })
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS))
    expect(sent).toEqual([])
  })
})

describe('a secondary click', () => {
  it('opens the actions every time, also after a long press', () => {
    showBook(true)
    touch(rowButton(), 'touchstart', { x: 5, y: 5 })
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS))
    touch(rowButton(), 'touchend', null)
    const click = () =>
      act(() => {
        rowButton().dispatchEvent(
          new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
        )
      })
    click()
    click()
    expect(sent).toEqual([OPENED_BOOK, OPENED_BOOK, OPENED_BOOK])
  })
})

describe('the steps of a press', () => {
  it('opens once when the menu of the system comes with the press', () => {
    showBook(true)
    touch(rowButton(), 'touchstart', { x: 5, y: 5 })
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS))
    const menu = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
    })
    act(() => {
      rowButton().dispatchEvent(menu)
    })
    expect(menu.defaultPrevented).toBe(true)
    expect(sent).toEqual([OPENED_BOOK])
  })

  it('lets the tap after a long press open the book', () => {
    showBook(true)
    touch(rowButton(), 'touchstart', { x: 5, y: 5 })
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS))
    touch(rowButton(), 'touchend', null)
    touch(rowButton(), 'touchstart', { x: 5, y: 5 })
    expect(touch(rowButton(), 'touchend', null).defaultPrevented).toBe(false)
    expect(sent).toEqual([OPENED_BOOK])
  })

  it('takes two fingers, a cancelled touch and a row gone for no press', () => {
    showBook(true)
    const button = rowButton()
    const event = new Event('touchstart', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'touches', {
      value: [
        { clientX: 5, clientY: 5 },
        { clientX: 50, clientY: 5 },
      ],
    })
    act(() => {
      button.dispatchEvent(event)
    })
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS))
    touch(button, 'touchstart', { x: 5, y: 5 })
    touch(button, 'touchcancel', null)
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS))
    touch(button, 'touchstart', { x: 5, y: 5 })
    act(() => root.render(<ul />))
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS))
    expect(sent).toEqual([])
  })
})

describe('the actions button of a device with no hover', () => {
  it('opens the actions of a book, and does not open the book', () => {
    showBook(true)
    const button = container.querySelector('[aria-label="Actions of A"]')
    expect(button?.getAttribute('aria-haspopup')).toBe('dialog')
    act(() => {
      ;(button as HTMLElement).click()
    })
    expect(sent).toEqual([OPENED_BOOK])
  })

  it('names a book not read yet by its file, without .epub', () => {
    act(() =>
      root.render(
        <ul>
          <BookRowMemo
            row={{ ...ROW, read: null }}
            touch={true}
            dispatch={dispatch}
          />
        </ul>,
      ),
    )
    act(() => {
      ;(
        container.querySelector('[aria-label="Actions of a"]') as HTMLElement
      ).click()
    })
    expect(sent).toEqual([
      {
        _tag: 'Actions',
        msg: {
          _tag: 'Open',
          internal: {
            _tag: 'Book',
            id: 'a',
            title: 'a',
            inDrive: false,
            movable: true,
            url: null,
            note: null,
          },
        },
      },
    ])
  })

  it('is not on an entry with nothing to mark, nor is the long press', () => {
    act(() =>
      root.render(
        <TocRowMemo
          book='b1'
          item={ITEM}
          index={0}
          depth={0}
          markable={false}
          touch={true}
          dispatch={dispatch}
        />,
      ),
    )
    expect(labels()).toEqual([])
    touch(container.querySelector('button') as Element, 'touchstart', {
      x: 5,
      y: 5,
    })
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS))
    expect(sent).toEqual([])
  })
})

describe('an entry of the contents', () => {
  const showEntry = (touch: boolean) =>
    act(() =>
      root.render(
        <TocRowMemo
          book='b1'
          item={ITEM}
          index={0}
          depth={0}
          markable={true}
          touch={touch}
          dispatch={dispatch}
        />,
      ),
    )

  it('opens its actions from its button, and does not go to it', () => {
    showEntry(true)
    act(() => {
      ;(
        container.querySelector('[aria-label="Actions of One"]') as HTMLElement
      ).click()
    })
    expect(sent).toEqual([
      {
        _tag: 'Actions',
        msg: {
          _tag: 'Open',
          internal: {
            _tag: 'Entry',
            book: 'b1',
            chapter: 0,
            label: 'One',
            read: false,
          },
        },
      },
    ])
  })

  it('keeps its mark control with a mouse, and no actions button', () => {
    showEntry(false)
    expect(labels()).toEqual(['Mark as read: One'])
  })
})

describe('the menu of the system before the press is long', () => {
  it('opens the actions once, and the tap does not click', () => {
    showBook(true)
    touch(rowButton(), 'touchstart', { x: 5, y: 5 })
    act(() => {
      rowButton().dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
      )
    })
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS))
    expect(touch(rowButton(), 'touchend', null).defaultPrevented).toBe(true)
    expect(sent).toEqual([OPENED_BOOK])
  })
})

describe('a long press on the actions button', () => {
  it('opens the actions once, as on the rest of the row', () => {
    showBook(true)
    const button = container.querySelector(
      '[aria-label="Actions of A"]',
    ) as Element
    touch(button, 'touchstart', { x: 5, y: 5 })
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS))
    expect(touch(button, 'touchend', null).defaultPrevented).toBe(true)
    expect(sent).toEqual([OPENED_BOOK])
  })
})
