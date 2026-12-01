/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  DEFAULT_READING,
  FONT_SIZE,
  LINE_HEIGHT,
  READING_FONTS,
  READING_FONT_NAME,
  type Reading,
  type ReadingMsg,
  canGrow,
  canShrink,
  decodeReading,
  readingFontClass,
  readingFontFamily,
  readingTextClass,
  readingUpdate,
} from '../src/reading/reading'
import { readingFontByName } from '../src/storage/steps'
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
        font: 'palatino',
      },
    )
    expect(chosen).toMatchObject({ width: 'wide', font: 'palatino' })
    expect(step(chosen, { _tag: 'Reset' })).toEqual(DEFAULT_READING)
  })

  it('turn bold text on and off, off for a new reader', () => {
    expect(DEFAULT_READING.boldText).toBe(false)
    const bold = step(DEFAULT_READING, { _tag: 'SetBoldText', on: true })
    expect(bold.boldText).toBe(true)
    expect(step(bold, { _tag: 'SetBoldText', on: false }).boldText).toBe(false)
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
      font: 'iowan',
    }
    // Settings kept before the sentence guide and the position get them on
    // and in the middle
    expect(decodeReading(JSON.stringify(kept))).toEqual({
      ...kept,
      sentenceLines: true,
      boldText: false,
      position: 0.5,
      focusPosition: 0.5,
    })
    expect(
      decodeReading(JSON.stringify({ ...kept, boldText: true })).boldText,
    ).toBe(true)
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
    expect(DEFAULT_READING.font).toBe('iowan')
    // The serif of before (app data format 4) is Iowan, the rest kept
    expect(
      decodeReading(JSON.stringify({ ...kept, font: 'serif' })),
    ).toMatchObject({ font: 'iowan', fontSize: 20, width: 'narrow' })
    // A value out of its limits is brought back into them
    expect(
      decodeReading(JSON.stringify({ ...kept, fontSize: 90 })).fontSize,
    ).toBe(FONT_SIZE.max)
  })
})

describe('the fonts of the reader', () => {
  it('are offered by name, each with a class and a family of its own', () => {
    expect(
      READING_FONTS.map((font) => [font, READING_FONT_NAME[font]]),
    ).toEqual([
      ['sans', 'San Francisco'],
      ['iowan', 'Iowan'],
      ['palatino', 'Palatino'],
      ['newyork', 'New York'],
    ])
    expect(readingFontClass('palatino')).toBe('reading-palatino')
    // Bold text adds its class to the font of the text
    expect(readingTextClass({ font: 'newyork', boldText: true })).toBe(
      'reading-newyork reading-bold',
    )
    expect(readingTextClass({ font: 'iowan', boldText: false })).toBe(
      'reading-iowan',
    )
    expect(readingFontFamily('iowan')).toBe('var(--reading-font-iowan)')
  })

  it('each have their rule and family in the shared CSS', () => {
    // The tests run in the folder of the package
    const css = readFileSync('src/reader.css', 'utf8')
    for (const font of READING_FONTS) {
      expect(css).toContain(`.${readingFontClass(font)} .article-content`)
      expect(css).toContain(`--reading-font-${font}:`)
      // Bold text has a weight for every font
      expect(css).toContain(`.reading-bold.${readingFontClass(font)}`)
    }
  })

  it('read the serif of before as Iowan in the step of an app', () => {
    const key = 'app:reading:v1'
    const migrate = readingFontByName(key)
    expect(
      migrate({ [key]: { fontSize: 18, font: 'serif' }, other: 1 }),
    ).toEqual({ [key]: { fontSize: 18, font: 'iowan' }, other: 1 })
    // The sans, nothing kept, or settings it cannot read stay as they are
    const sans = { [key]: { font: 'sans' } }
    expect(migrate(sans)).toBe(sans)
    expect(migrate({})).toEqual({})
    expect(migrate({ [key]: 'serif' })).toEqual({ [key]: 'serif' })
  })
})

describe('the reading settings of the sync account', () => {
  it('are taken whole, within their limits', () => {
    const synced = step(DEFAULT_READING, {
      _tag: 'Synced',
      reading: { ...DEFAULT_READING, font: 'palatino', fontSize: 99 },
    })
    expect(synced).toEqual({
      ...DEFAULT_READING,
      font: 'palatino',
      fontSize: 28,
    })
  })
})
