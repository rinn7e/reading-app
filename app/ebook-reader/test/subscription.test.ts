/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { historyButton, historyKey } from '../src/renderer/subscription'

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
