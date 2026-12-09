/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { dialogView } from '../src/layout/view'
import {
  type SearchHit,
  type SearchModel,
  type SearchMsg,
  initSearch,
} from '../src/search/search'
import { searchDialogParts } from '../src/search/view'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const hit = (key: string): SearchHit<string> => ({
  key,
  title: [{ text: key, marked: false }],
  where: 'Feed',
  excerpt: [{ text: 'perfect', marked: true }],
  target: key,
})

const REQUEST = { words: ['perfect'], scope: null, field: 'both' as const }

const DONE: SearchModel<string> = {
  ...initSearch<string>(null),
  query: 'perfect',
  run: {
    _tag: 'Done',
    request: REQUEST,
    hits: [hit('a'), hit('b')],
    total: 2,
    skipped: 0,
  },
}

let container: HTMLElement | null = null

afterEach(() => {
  container?.remove()
  container = null
})

// The dialog of a search, and the messages it sent
const render = (search: SearchModel<string>) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const sent: SearchMsg<string>[] = []
  const element = document.createElement('div')
  document.body.append(element)
  container = element
  const root = createRoot(element)
  act(() =>
    root.render(
      dialogView(
        searchDialogParts({
          search,
          sources: [{ id: 'feed', name: 'Feed' }],
          texts: {
            everything: 'Every feed',
            sourceOne: 'article',
            sourceMany: 'articles',
            skippedOne: 'article left out',
            skippedMany: 'articles left out',
          },
          dispatch: (msg) => sent.push(msg),
          onClose: () => undefined,
        }),
      ),
    ),
  )
  const field = element.querySelector('input')
  if (field === null) {
    throw new Error('no field')
  }
  return { element, field, sent, root }
}

const key = (target: Element, name: string) =>
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true }),
    )
  })

describe('the search dialog', () => {
  it('opens with its field focused, marked to take the focus in a sheet too', () => {
    const { field } = render(DONE)
    expect(document.activeElement).toBe(field)
    expect(field.hasAttribute('data-autofocus')).toBe(true)
  })

  it('picks the first result with Enter', () => {
    const { field, sent } = render(DONE)
    key(field, 'Enter')
    expect(sent).toEqual([{ _tag: 'Pick', hit: hit('a') }])
  })

  it('moves between the field and the results with Up and Down', () => {
    const { element, field } = render(DONE)
    const results = Array.from(element.querySelectorAll('li button'))
    key(field, 'ArrowDown')
    expect(document.activeElement).toBe(results[0])
    key(results[0]!, 'ArrowDown')
    expect(document.activeElement).toBe(results[1])
    // The last result stays the last
    key(results[1]!, 'ArrowDown')
    expect(document.activeElement).toBe(results[1])
    key(results[1]!, 'ArrowUp')
    key(results[0]!, 'ArrowUp')
    expect(document.activeElement).toBe(field)
  })

  it('says so when the source searched is no longer here', () => {
    const { element } = render({ ...DONE, scope: 'gone' })
    const select = element.querySelector('select')
    expect(select?.value).toBe('gone')
    expect(select?.selectedOptions[0]?.textContent).toBe('No longer here')
  })

  it('opens with its words selected, so typing starts a new search', () => {
    const { field } = render(DONE)
    expect(field.selectionStart).toBe(0)
    expect(field.selectionEnd).toBe('perfect'.length)
  })

  it('marks the result picked last', () => {
    const { element } = render({ ...DONE, picked: 'b' })
    const results = Array.from(element.querySelectorAll('li button'))
    expect(results.map((r) => r.getAttribute('aria-current'))).toEqual([
      null,
      'true',
    ])
    expect(results[1]?.textContent).toContain('Opened last')
    expect(results[0]?.textContent).not.toContain('Opened last')
  })

  it('opens the list where it was scrolled, and says where it is left once it goes', () => {
    const { element, sent, root } = render({ ...DONE, scroll: 40 })
    const list = element.querySelector('ul')
    if (list === null) {
      throw new Error('no list')
    }
    expect(list.scrollTop).toBe(40)
    list.scrollTop = 90
    act(() => {
      list.dispatchEvent(new Event('scroll'))
    })
    // Told once the scroll stops, or at once when the dialog goes
    expect(sent).toEqual([])
    act(() => root.unmount())
    expect(sent).toEqual([{ _tag: 'Scrolled', top: 90, request: REQUEST }])
  })

  it('says where the list is once it stops scrolling', () => {
    vi.useFakeTimers()
    try {
      const { element, sent } = render(DONE)
      const list = element.querySelector('ul')
      if (list === null) {
        throw new Error('no list')
      }
      const scrollTo = (top: number) => {
        list.scrollTop = top
        act(() => {
          list.dispatchEvent(new Event('scroll'))
        })
      }
      scrollTo(30)
      vi.advanceTimersByTime(100)
      // Still scrolling: the first one is never told
      scrollTo(70)
      vi.advanceTimersByTime(100)
      expect(sent).toEqual([])
      vi.advanceTimersByTime(100)
      expect(sent).toEqual([{ _tag: 'Scrolled', top: 70, request: REQUEST }])
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows the marks of the words found', () => {
    const { element } = render(DONE)
    expect(
      Array.from(element.querySelectorAll('mark')).map((m) => m.textContent),
    ).toEqual(['perfect', 'perfect'])
  })
})
