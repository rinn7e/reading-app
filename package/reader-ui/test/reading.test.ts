/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import {
  FONT_SIZE,
  LINE_HEIGHT,
  READING_DEFAULTS,
  READING_FONTS,
  READING_FONT_NAME,
  type Reading,
  type ReadingMsg,
  canGrow,
  canShrink,
  decodeReading,
  initReading,
  readingFontClass,
  readingFontFamily,
  readingUpdate,
} from '../src/reading/reading'
import { readingFontByName } from '../src/storage/steps'
import { memoryStore } from '../src/store'

const COMPUTER_READING = READING_DEFAULTS.computer

// A step of a computer, whose Reset goes back to the defaults of computers
const step = (model: Reading, msg: ReadingMsg) =>
  readingUpdate(msg, model, memoryStore(), COMPUTER_READING)[0]

describe('the settings of the reader', () => {
  it('make the text bigger and smaller by steps, within limits', () => {
    const bigger = step(COMPUTER_READING, { _tag: 'FontSizeBy', step: 1 })
    expect(bigger.fontSize).toBe(COMPUTER_READING.fontSize + 1)
    let model = COMPUTER_READING
    for (let i = 0; i < 40; i++) {
      model = step(model, { _tag: 'FontSizeBy', step: 1 })
    }
    expect(model.fontSize).toBe(FONT_SIZE.max)
    expect(canGrow(model.fontSize, FONT_SIZE)).toBe(false)
    expect(canShrink(model.fontSize, FONT_SIZE)).toBe(true)
  })

  it('space the lines by steps, with no rounding drift', () => {
    let model = COMPUTER_READING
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
      step(COMPUTER_READING, { _tag: 'SetWidth', width: 'wide' }),
      {
        _tag: 'SetFont',
        font: 'palatino',
      },
    )
    expect(chosen).toMatchObject({ width: 'wide', font: 'palatino' })
    expect(step(chosen, { _tag: 'Reset' })).toEqual(COMPUTER_READING)
  })

  it('move the column between the edges, near the left edge by default on a computer', () => {
    expect(COMPUTER_READING.position).toBe(0.1)
    const right = step(COMPUTER_READING, {
      _tag: 'SetPosition',
      position: 0.8,
      focus: false,
    })
    expect(right.position).toBe(0.8)
    expect(
      step(right, { _tag: 'SetPosition', position: 3, focus: false }).position,
    ).toBe(1)
    expect(step(right, { _tag: 'Reset' }).position).toBe(0.1)
  })

  it('start and reset to the defaults of the kind of the device', () => {
    expect(READING_DEFAULTS.computer).toMatchObject({
      fontSize: 20,
      position: 0.1,
    })
    expect(READING_DEFAULTS.phone).toMatchObject({
      fontSize: 16,
      position: 0.5,
    })
    const phone = READING_DEFAULTS.phone
    expect(decodeReading(null, phone)).toEqual(phone)
    expect(initReading(memoryStore(), phone)).toEqual(phone)
    const bigger = readingUpdate(
      { _tag: 'FontSizeBy', step: 1 },
      phone,
      memoryStore(),
      phone,
    )[0]
    expect(
      readingUpdate({ _tag: 'Reset' }, bigger, memoryStore(), phone)[0],
    ).toEqual(phone)
  })

  it('read in pages by default on every kind of device, Scroll chosen and kept', () => {
    expect(READING_DEFAULTS.computer.mode).toBe('swipe')
    expect(READING_DEFAULTS.phone.mode).toBe('swipe')
    const scroll = step(COMPUTER_READING, { _tag: 'SetMode', mode: 'scroll' })
    expect(scroll.mode).toBe('scroll')
    expect(decodeReading(JSON.stringify(scroll), COMPUTER_READING).mode).toBe(
      'scroll',
    )
    expect(step(scroll, { _tag: 'Reset' }).mode).toBe('swipe')
  })

  it('keep the position of focus mode apart from the other', () => {
    const normal = step(COMPUTER_READING, {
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
    expect(decodeReading(JSON.stringify(kept), COMPUTER_READING)).toEqual({
      ...kept,
      sentenceLines: true,
      position: 0.5,
      focusPosition: 0.5,
      // Kept before Swipe or Scroll was a choice: pages, the default
      mode: 'swipe',
    })
    expect(
      decodeReading(
        JSON.stringify({ ...kept, sentenceLines: false }),
        COMPUTER_READING,
      ).sentenceLines,
    ).toBe(false)
    expect(
      decodeReading(JSON.stringify({ fontSize: 'big' }), COMPUTER_READING),
    ).toEqual(COMPUTER_READING)
    expect(decodeReading(null, COMPUTER_READING)).toEqual(COMPUTER_READING)
    // A new reader gets flowing text, in a serif
    expect(COMPUTER_READING.sentenceLines).toBe(false)
    expect(COMPUTER_READING.font).toBe('iowan')
    // The serif of before (app data format 4) is Iowan, the rest kept
    expect(
      decodeReading(
        JSON.stringify({ ...kept, font: 'serif' }),
        COMPUTER_READING,
      ),
    ).toMatchObject({ font: 'iowan', fontSize: 20, width: 'narrow' })
    // A value out of its limits is brought back into them
    expect(
      decodeReading(JSON.stringify({ ...kept, fontSize: 90 }), COMPUTER_READING)
        .fontSize,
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
    expect(readingFontFamily('iowan')).toBe('var(--reading-font-iowan)')
  })

  it('each have their rule and family in the shared CSS', () => {
    // The tests run in the folder of the package
    const css = readFileSync('src/reader.css', 'utf8')
    for (const font of READING_FONTS) {
      expect(css).toContain(`.${readingFontClass(font)} .article-content`)
      expect(css).toContain(`--reading-font-${font}:`)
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
    const synced = step(COMPUTER_READING, {
      _tag: 'Synced',
      reading: { ...COMPUTER_READING, font: 'palatino', fontSize: 99 },
    })
    expect(synced).toEqual({
      ...COMPUTER_READING,
      font: 'palatino',
      fontSize: 28,
    })
  })
})
