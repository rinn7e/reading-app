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
import { type PageBookmark } from '../src/renderer/paged'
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

// The way on at the end of a chapter: where it is, and the chapters either
// side
interface WayOn {
  chapter: number
  chapters: number
  previous: string | null
  next: string | null
}

// The only chapter of its book: no way on either side
const ALONE: WayOn = { chapter: 0, chapters: 1, previous: null, next: null }

const shown = (
  html: string,
  target: Target = TOP,
  bookmarks: PageBookmark[] = [],
  way: WayOn = ALONE,
) => {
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
        book='a'
        bookmarks={bookmarks}
        content={{ html, base: 'https://book.invalid/c1.xhtml' }}
        moveTarget={target}
        moveSeq={1}
        reading={COMPUTER_READING}
        focused={false}
        title='A book'
        author={null}
        {...way}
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
      { _tag: 'Scrolled', progress: 0.5, top: 700 },
      { _tag: 'Scrolled', progress: 1500 / 1400, top: 1400 },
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

describe('a jump to a bookmark in Scroll mode', () => {
  it('goes to its words, or else to its progress', () => {
    size.client = 100
    size.scroll = 500
    const jumps: number[] = []
    vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(
      (top: number) => {
        jumps.push(top)
      },
    )
    // jsdom lays out nothing: the words found are at the top of the area
    Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10)
    shown('<p>It was a dark and stormy night.</p>', {
      _tag: 'Text',
      progress: 0.5,
      words: 'dark and stormy',
    })
    shown('<p>Another text.</p>', {
      _tag: 'Text',
      progress: 0.5,
      words: 'dark and stormy',
    })
    expect(jumps).toEqual([0, 200])
  })
})

describe('the bookmarks of a chapter in Scroll mode', () => {
  // Each paragraph a line, from the top of the content: the words of a
  // bookmark are where their paragraph is, moved up by the scroll
  const LINES: Record<string, number> = { Near: 50, Far: 1000 }
  const laidOut = () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, 0, 300, size.client),
    )
    Range.prototype.getBoundingClientRect = function (this: Range) {
      const top = LINES[this.toString()] ?? 0
      return new DOMRect(0, top - size.top, 40, 20)
    }
  }
  const NEAR = { id: 'near', words: 'Near', progress: 0 }
  const FAR = { id: 'far', words: 'Far', progress: 1 }
  const html = '<p>Near words.</p><p>Far words.</p>'
  const told = (sent: Msg[]) =>
    sent.flatMap((msg) => (msg._tag === 'BookmarksOnScreen' ? [msg.ids] : []))

  it('tell which are within the text on screen, after the move and each scroll', () => {
    size.client = 500
    size.scroll = 2000
    laidOut()
    const { sent, container, root } = shown(html, TOP, [NEAR, FAR])
    expect(told(sent)).toEqual([['near']])
    const area = container.querySelector('[data-scroll-area]')
    size.top = 900
    act(() => area?.dispatchEvent(new Event('scroll')))
    expect(told(sent)).toEqual([['near'], ['far']])
    // Told only when they change
    size.top = 910
    act(() => area?.dispatchEvent(new Event('scroll')))
    expect(told(sent)).toEqual([['near'], ['far']])
    expect(sent.find((msg) => msg._tag === 'BookmarksOnScreen')).toMatchObject({
      id: 'a',
      chapter: 0,
    })
    act(() => root.unmount())
  })

  it('are found again once the text moved, an image loaded above them', () => {
    size.client = 500
    size.scroll = 2000
    laidOut()
    // A burst of changes is measured at the next frame
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      frames.push(callback),
    )
    const { sent, root } = shown(html, TOP, [NEAR, FAR])
    expect(told(sent)).toEqual([['near']])
    LINES['Near'] = 1500
    resized()
    resized()
    expect(frames).toHaveLength(1)
    act(() => frames.forEach((frame) => frame(0)))
    expect(told(sent)).toEqual([['near'], []])
    LINES['Near'] = 50
    act(() => root.unmount())
  })

  it('tell nothing for a chapter with none', () => {
    size.client = 500
    size.scroll = 2000
    laidOut()
    const { sent, root } = shown(html)
    expect(told(sent)).toEqual([])
    act(() => root.unmount())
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

describe('the way on at the end of a chapter', () => {
  const buttonsOf = (container: HTMLElement) =>
    Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        'nav[aria-label=Chapters] button',
      ),
    )

  it('names the chapters before and after it, mirrored, for a screen reader too', () => {
    const { container, sent } = shown('<p>Two.</p>', TOP, [], {
      chapter: 1,
      chapters: 3,
      previous: 'The Dating Game',
      next: 'Café Nights',
    })
    const [previous, next] = buttonsOf(container)
    expect(previous?.textContent).toBe('PreviousThe Dating Game')
    expect(previous?.getAttribute('aria-label')).toBe(
      'Previous chapter: The Dating Game',
    )
    expect(previous?.className).toContain('items-start')
    expect(next?.textContent).toBe('NextCafé Nights')
    expect(next?.getAttribute('aria-label')).toBe('Next chapter: Café Nights')
    expect(next?.className).toContain('items-end')
    expect(container.querySelector('nav')?.textContent).toContain('2 of 3')
    act(() => previous?.click())
    act(() => next?.click())
    expect(sent).toContainEqual({
      _tag: 'ShowChapter',
      chapter: 0,
      target: TOP,
    })
    expect(sent).toContainEqual({ _tag: 'NextChapter' })
  })

  it('gives a long name whole to its label and title, drawn in a cut line in a half-width column', () => {
    const long = 'A very long name of an article '.repeat(8).trim()
    const { container } = shown('<p>Two.</p>', TOP, [], {
      chapter: 1,
      chapters: 3,
      previous: long,
      next: long,
    })
    for (const button of buttonsOf(container)) {
      expect(button.getAttribute('aria-label')).toContain(long)
      const name = button.lastElementChild
      expect(name?.textContent).toBe(long)
      expect(name?.getAttribute('title')).toBe(long)
      expect(name?.className).toContain('truncate')
      expect(button.className).toContain('max-w-full')
    }
    // Each button in its own column, which shares what the place leaves
    expect(container.querySelector('nav')?.className).toContain(
      'grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]',
    )
  })

  it('has no Previous at the first chapter and no Next at the last', () => {
    const first = shown('<p>One.</p>', TOP, [], {
      chapter: 0,
      chapters: 3,
      previous: null,
      next: 'Two',
    })
    expect(buttonsOf(first.container).map((each) => each.ariaLabel)).toEqual([
      'Next chapter: Two',
    ])
    const last = shown('<p>Three.</p>', TOP, [], {
      chapter: 2,
      chapters: 3,
      previous: 'Two',
      next: null,
    })
    expect(buttonsOf(last.container).map((each) => each.ariaLabel)).toEqual([
      'Previous chapter: Two',
    ])
    expect(buttonsOf(shown('<p>Only.</p>').container)).toEqual([])
  })
})
