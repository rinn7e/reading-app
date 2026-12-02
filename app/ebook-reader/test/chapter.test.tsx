/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { READING_DEFAULTS } from 'reader-ui/reading/reading'
import { firstMatchOf } from 'reader-ui/search/match'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ChapterMemo } from '../src/renderer/chapter'
import { type Msg, type Target } from '../src/renderer/type'

const COMPUTER_READING = READING_DEFAULTS.computer

// jsdom lays nothing out: the sizes of the area, whether its images are
// loaded, and the observer of its size are set by each test
const size = { client: 0, scroll: 0, top: 0 }
const images = { complete: true }
const observers: (() => void)[] = []

beforeEach(() => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(
    () => size.client,
  )
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(
    () => size.scroll,
  )
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(
    () => size.top,
  )
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(
    () => undefined,
  )
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockImplementation(
    () => images.complete,
  )
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        observers.push(callback)
      }
      observe() {
        // The first call of an observer comes once it starts observing
        observers.at(-1)?.()
      }
      disconnect() {}
    },
  )
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  observers.length = 0
  size.client = 0
  size.scroll = 0
  size.top = 0
  images.complete = true
})

const TOP: Target = { _tag: 'Top' }

const shown = (html: string, target: Target = TOP) => {
  const onShownWhole = vi.fn()
  const onScrolled = vi.fn()
  const onPlaced = vi.fn()
  const sent: Msg[] = []
  // What the chapter sends, by its kind
  const dispatch = (msg: Msg) => {
    sent.push(msg)
    switch (msg._tag) {
      case 'ShownWhole':
        return onShownWhole()
      case 'Scrolled':
        return onScrolled(msg.progress)
      case 'Placed':
        return onPlaced(msg.progress)
    }
  }
  const container = document.createElement('div')
  document.body.append(container)
  const root: Root = createRoot(container)
  act(() =>
    root.render(
      <ChapterMemo
        content={{ html, base: 'https://book.invalid/c1.xhtml' }}
        moveTarget={target}
        moveSeq={1}
        reading={COMPUTER_READING}
        focused={false}
        title='A book'
        author={null}
        chapter={0}
        chapters={1}
        dispatch={dispatch}
      />,
    ),
  )
  return { onShownWhole, onScrolled, onPlaced, sent, container, root }
}

// The area changed size: the observers are told
const resized = () => act(() => observers.forEach((observer) => observer()))

describe('a chapter shown whole', () => {
  it('counts once it fits in the area on screen', () => {
    size.client = 600
    size.scroll = 400
    const { onShownWhole } = shown('<p>A short chapter.</p>')
    expect(onShownWhole).toHaveBeenCalledTimes(1)
    // Once per move, however often the area is measured again
    resized()
    expect(onShownWhole).toHaveBeenCalledTimes(1)
  })

  it('does not count a chapter taller than the area', () => {
    size.client = 600
    size.scroll = 2000
    expect(shown('<p>A long chapter.</p>').onShownWhole).not.toHaveBeenCalled()
  })

  it('does not count while the reader is hidden, and counts once shown', () => {
    // A hidden panel stays in the page with no size
    const { onShownWhole } = shown('<p>A short chapter.</p>')
    expect(onShownWhole).not.toHaveBeenCalled()
    size.client = 600
    size.scroll = 400
    resized()
    expect(onShownWhole).toHaveBeenCalledTimes(1)
  })

  it('waits for its images, which may make it taller', () => {
    size.client = 600
    size.scroll = 300
    images.complete = false
    const { onShownWhole, container } = shown(
      '<p>A picture.</p><img src="blob:http://localhost/picture">',
    )
    expect(onShownWhole).not.toHaveBeenCalled()
    // The image loads and makes the chapter taller than the area
    images.complete = true
    size.scroll = 1400
    act(() => {
      container.querySelector('img')?.dispatchEvent(new Event('load'))
    })
    resized()
    expect(onShownWhole).not.toHaveBeenCalled()
  })

  it('counts a chapter whose images load and still fit', () => {
    size.client = 600
    size.scroll = 300
    images.complete = false
    const { onShownWhole, container } = shown(
      '<p>A picture.</p><img src="blob:http://localhost/picture" width="10" height="10">',
    )
    expect(onShownWhole).not.toHaveBeenCalled()
    // An image of a set size loads with no change of size to observe
    images.complete = true
    act(() => {
      container.querySelector('img')?.dispatchEvent(new Event('load'))
    })
    expect(onShownWhole).toHaveBeenCalledTimes(1)
  })
})

describe('a scroll of the chapter', () => {
  const scrolledTo = (container: HTMLElement, top: number) => {
    size.top = top
    act(() => {
      container.firstElementChild?.dispatchEvent(new Event('scroll'))
    })
  }

  it('is the reader reading on while the sizes stay', () => {
    size.client = 600
    size.scroll = 2000
    const { onScrolled, onPlaced, container } = shown('<p>Long.</p>')
    scrolledTo(container, 700)
    scrolledTo(container, 1400)
    expect(onScrolled.mock.calls).toEqual([[0.5], [1]])
    expect(onPlaced).not.toHaveBeenCalled()
  })

  it('tells how far down it is, within the text, for the bars of a phone', () => {
    size.client = 600
    size.scroll = 2000
    const { sent, container } = shown('<p>Long.</p>')
    scrolledTo(container, 700)
    // The bounce of a touch screen past the end
    scrolledTo(container, 1500)
    expect(sent.filter((msg) => msg._tag === 'Scrolled')).toEqual([
      { _tag: 'Scrolled', progress: 0.5, top: 700, span: 0.3 },
      { _tag: 'Scrolled', progress: 1500 / 1400, top: 1400, span: 0.3 },
    ])
  })

  it('is not the reader when the content got shorter under it', () => {
    size.client = 600
    size.scroll = 2000
    const { onScrolled, onPlaced, container } = shown('<p>Long.</p>')
    scrolledTo(container, 700)
    // A smaller text: the browser keeps the place in range, at the end
    size.scroll = 1300
    scrolledTo(container, 700)
    expect(onScrolled.mock.calls).toEqual([[0.5]])
    expect(onPlaced.mock.calls).toEqual([[1]])
  })
})

describe('the first word of a search in a chapter', () => {
  it('is in its text, not in the line of the book above it nor the way on under it', () => {
    // The book is "A book": the word is in its title, then in the text
    const { container, root } = shown(
      '<p>Nothing here.</p><p>The book of the year, and the next one.</p>',
    )
    const first = firstMatchOf(container, ['book'])
    expect(
      first?.startContainer.parentElement?.closest('.article-content'),
    ).not.toBeNull()
    expect(first?.toString()).toBe('book')
    // "next" is in the way on (Next) too
    expect(
      firstMatchOf(container, ['next'])?.startContainer.parentElement?.closest(
        '.article-content',
      ),
    ).not.toBeNull()
    expect(firstMatchOf(container, ['missing'])).toBeUndefined()
    act(() => root.unmount())
  })
})

describe('a jump to a place of the contents', () => {
  it('leaves room for the bars of a phone above it', () => {
    // jsdom has no `CSS.escape`
    vi.stubGlobal('CSS', { escape: (text: string) => text })
    const jumps: number[] = []
    vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(
      (top: number) => {
        jumps.push(top)
      },
    )
    const html = '<p>Before.</p><h2 id="mid">The middle</h2>'
    const target: Target = { _tag: 'Fragment', id: 'mid' }
    shown(html, target)
    // jsdom inherits no custom property: a rule sets it on the area itself
    const rule = document.createElement('style')
    rule.textContent = 'div { --bars-height: 96px; }'
    document.head.append(rule)
    shown(html, target)
    rule.remove()
    // jsdom lays out nothing: the place is at the top of the area
    expect(jumps).toEqual([0, -96])
  })
})

describe('a jump to a bookmark', () => {
  const jumpsOf = () => {
    const jumps: number[] = []
    vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(
      (top: number) => {
        jumps.push(top)
      },
    )
    return jumps
  }

  it('goes to its words under the bars, or to its progress without them', () => {
    // jsdom lays out nothing: each word 300 px down the window
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => new DOMRect(0, 300, 10, 20),
    })
    try {
      size.client = 600
      size.scroll = 2600
      const jumps = jumpsOf()
      const html = '<p>Before.</p><p>It was a dark and stormy night.</p>'
      shown(html, { _tag: 'Text', progress: 0.25, words: 'a dark and stormy' })
      // Not found: at its progress of the room the chapter scrolls
      shown(html, { _tag: 'Text', progress: 0.25, words: 'a bright morning' })
      expect(jumps).toEqual([300, 500])
    } finally {
      Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
    }
  })

  it('tells where the screen is once shown, and again only when it moves', () => {
    size.client = 600
    size.scroll = 2400
    size.top = 900
    const { sent } = shown('<p>Long.</p>')
    const measured = () => sent.filter((msg) => msg._tag === 'Measured')
    expect(measured()).toEqual([
      { _tag: 'Measured', progress: 0.5, span: 0.25 },
    ])
    resized()
    expect(measured()).toHaveLength(1)
    // A bigger text makes the chapter longer
    size.scroll = 3600
    resized()
    expect(measured().at(-1)).toEqual({
      _tag: 'Measured',
      progress: 0.3,
      span: 600 / 3600,
    })
  })
})

describe('a tap on a chapter', () => {
  const tapped = (sent: Msg[]) =>
    sent.filter((msg) => msg._tag === 'Bars' && msg.msg._tag === 'Toggle')
      .length

  it('on its text shows or hides the bars, and on a link or a button follows it alone', () => {
    const { sent, container, root } = shown(
      '<p id="text">Some text, <a href="c2.xhtml">a link</a>.</p>',
    )
    act(() => container.querySelector('p')?.click())
    expect(tapped(sent)).toBe(1)
    act(() => container.querySelector('a')?.click())
    expect(tapped(sent)).toBe(1)
    expect(sent.some((msg) => msg._tag === 'GoTo')).toBe(true)
    // Previous, under the chapter
    act(() =>
      container
        .querySelector('nav button')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true })),
    )
    expect(tapped(sent)).toBe(1)
    // A word selected, by a long press, is not a tap
    const selection = vi
      .spyOn(window, 'getSelection')
      .mockReturnValue({ isCollapsed: false } as Selection)
    act(() => container.querySelector('p')?.click())
    expect(tapped(sent)).toBe(1)
    selection.mockRestore()
    act(() => root.unmount())
  })
})
