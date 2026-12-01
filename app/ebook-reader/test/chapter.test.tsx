/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { DEFAULT_READING } from 'reader-ui/reading/reading'
import { firstMatchOf } from 'reader-ui/search/match'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ChapterMemo } from '../src/renderer/chapter'
import { type Msg, type Target } from '../src/renderer/type'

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

const shown = (html: string) => {
  const onShownWhole = vi.fn()
  const onScrolled = vi.fn()
  const onPlaced = vi.fn()
  // What the chapter sends, by its kind
  const dispatch = (msg: Msg) => {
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
        moveTarget={TOP}
        moveSeq={1}
        reading={DEFAULT_READING}
        focused={false}
        title='A book'
        author={null}
        chapter={0}
        chapters={1}
        dispatch={dispatch}
      />,
    ),
  )
  return { onShownWhole, onScrolled, onPlaced, container, root }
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
