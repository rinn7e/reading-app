/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { showToast, showToastCmd } from 'reader-ui/toast/toast'
import { describe, expect, it, vi } from 'vitest'

import {
  historyButton,
  historyKey,
  subscriptions,
  urlChanged,
} from '../src/renderer/subscription'
import { type Msg } from '../src/renderer/type'
import { modelWith } from '../src/renderer/update'

const key = (key: string, mods: Partial<KeyboardEvent> = {}) =>
  historyKey({
    key,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...mods,
  })

describe('back and forward from the keyboard and the mouse', () => {
  it('answers Command or Control with [ and ]', () => {
    expect(key('[', { metaKey: true })).toEqual({
      _tag: 'MoveInHistory',
      by: -1,
    })
    expect(key(']', { ctrlKey: true })).toEqual({
      _tag: 'MoveInHistory',
      by: 1,
    })
  })

  it('leaves other keys alone, the moves of the layout with Alt included', () => {
    expect(key('[')).toEqual({ _tag: 'NoOp' })
    expect(key('[', { metaKey: true, altKey: true })).toEqual({ _tag: 'NoOp' })
    expect(key('[', { metaKey: true, shiftKey: true })).toEqual({
      _tag: 'NoOp',
    })
    expect(key('a', { metaKey: true })).toEqual({ _tag: 'NoOp' })
  })

  it('answers the side buttons of a mouse', () => {
    expect(historyButton(3)).toEqual({ _tag: 'MoveInHistory', by: -1 })
    expect(historyButton(4)).toEqual({ _tag: 'MoveInHistory', by: 1 })
    expect(historyButton(0)).toEqual({ _tag: 'NoOp' })
  })
})

describe('back and forward landing on an entry', () => {
  it('reads the place and the index of the entry', () => {
    expect(urlChanged({ place: '?book=a&chapter=2', index: 4 })).toEqual({
      _tag: 'UrlChanged',
      appUrl: {
        book: { id: 'a', at: { chapter: 2, target: { _tag: 'Top' } } },
        page: null,
      },
      index: 4,
    })
  })

  it('reads an entry of the release before as a place with no index', () => {
    expect(urlChanged('?book=a')).toEqual({
      _tag: 'UrlChanged',
      appUrl: { book: { id: 'a', at: null }, page: null },
      index: null,
    })
  })

  it('takes the place from the location when the entry holds none', () => {
    window.history.replaceState(null, '', '/?book=b')
    expect(urlChanged(null)).toEqual({
      _tag: 'UrlChanged',
      appUrl: { book: { id: 'b', at: null }, page: null },
      index: null,
    })
  })
})

describe('the toasts the shared components ask for', () => {
  it('reach the toast of the page', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }))
    const sent: Msg[] = []
    const sub = subscriptions(modelWith())
    sub.init((msg) => sent.push(msg))
    showToastCmd<never>('Set up like MacBook', 'Done').execute(() => undefined)
    sub.release()
    vi.unstubAllGlobals()
    expect(sent).toContainEqual({
      _tag: 'Toast',
      msg: showToast('Set up like MacBook', 'Done'),
    })
  })
})
