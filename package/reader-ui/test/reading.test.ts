/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import {
  DEFAULT_READING,
  FONT_SIZE,
  LINE_HEIGHT,
  type Reading,
  type ReadingMsg,
  canGrow,
  canShrink,
  decodeReading,
  readingUpdate,
} from '../src/reading/reading'
import { memoryStore } from '../src/store'

const step = (model: Reading, msg: ReadingMsg) =>
  readingUpdate(msg, model, memoryStore())[0]

describe('the settings of the reader', () => {
  it('make the text bigger and smaller by steps, within limits', () => {
    const bigger = step(DEFAULT_READING, { _tag: 'FontSizeBy', step: 1 })
    expect(bigger.fontSize).toBe(17)
    let model = DEFAULT_READING
    for (let i = 0; i < 40; i++) {
      model = step(model, { _tag: 'FontSizeBy', step: 1 })
    }
    expect(model.fontSize).toBe(FONT_SIZE.max)
    expect(canGrow(model.fontSize, FONT_SIZE)).toBe(false)
    expect(canShrink(model.fontSize, FONT_SIZE)).toBe(true)
  })

  it('space the lines by steps, with no rounding drift', () => {
    let model = DEFAULT_READING
    for (let i = 0; i < 3; i++) {
      model = step(model, { _tag: 'LineHeightBy', step: 1 })
    }
    expect(model.lineHeight).toBe(2)
    for (let i = 0; i < 30; i++) {
      model = step(model, { _tag: 'LineHeightBy', step: -1 })
    }
    expect(model.lineHeight).toBe(LINE_HEIGHT.min)
  })

  it('choose the width and the font, and reset to the defaults', () => {
    const chosen = step(
      step(DEFAULT_READING, { _tag: 'SetWidth', width: 'wide' }),
      {
        _tag: 'SetFont',
        font: 'serif',
      },
    )
    expect(chosen).toMatchObject({ width: 'wide', font: 'serif' })
    expect(step(chosen, { _tag: 'Reset' })).toEqual(DEFAULT_READING)
  })

  it('move the column between the edges, in the middle by default', () => {
    expect(DEFAULT_READING.position).toBe(0.5)
    const left = step(DEFAULT_READING, {
      _tag: 'SetPosition',
      position: 0.2,
      focus: false,
    })
    expect(left.position).toBe(0.2)
    expect(
      step(left, { _tag: 'SetPosition', position: 3, focus: false }).position,
    ).toBe(1)
    expect(step(left, { _tag: 'Reset' }).position).toBe(0.5)
  })

  it('keep the position of focus mode apart from the other', () => {
    const normal = step(DEFAULT_READING, {
      _tag: 'SetPosition',
      position: 0.2,
      focus: false,
    })
    const focus = step(normal, {
      _tag: 'SetPosition',
      position: 0.8,
      focus: true,
    })
    expect(focus.position).toBe(0.2)
    expect(focus.focusPosition).toBe(0.8)
    expect(step(focus, { _tag: 'Reset' }).focusPosition).toBe(0.5)
  })

  it('come back as kept, and fall back for settings that cannot be read', () => {
    const kept = {
      fontSize: 20,
      lineHeight: 2,
      width: 'narrow',
      font: 'serif',
    }
    // Settings kept before the sentence guide and the position get them on
    // and in the middle
    expect(decodeReading(JSON.stringify(kept))).toEqual({
      ...kept,
      sentenceLines: true,
      position: 0.5,
      focusPosition: 0.5,
    })
    expect(
      decodeReading(JSON.stringify({ ...kept, sentenceLines: false }))
        .sentenceLines,
    ).toBe(false)
    expect(decodeReading(JSON.stringify({ fontSize: 'big' }))).toEqual(
      DEFAULT_READING,
    )
    expect(decodeReading(null)).toEqual(DEFAULT_READING)
    // A new reader gets flowing text, in a serif
    expect(DEFAULT_READING.sentenceLines).toBe(false)
    expect(DEFAULT_READING.font).toBe('serif')
    // A value out of its limits is brought back into them
    expect(
      decodeReading(JSON.stringify({ ...kept, fontSize: 90 })).fontSize,
    ).toBe(FONT_SIZE.max)
  })
})
