/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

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
  act(() =>
    createRoot(element).render(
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
  return { element, field, sent }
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

  it('shows the marks of the words found', () => {
    const { element } = render(DONE)
    expect(
      Array.from(element.querySelectorAll('mark')).map((m) => m.textContent),
    ).toEqual(['perfect', 'perfect'])
  })
})
