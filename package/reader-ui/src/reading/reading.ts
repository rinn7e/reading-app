/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import * as t from 'io-ts'
import { Cmd, Task } from 'tea-cup-fp'

import { type Store } from '../store'

// How the reader shows an article: the size of its text, the space between
// its lines, the width of its column, where the column sits, its font and
// whether it reads in pages or as a scroll. A child TEA component,
// kept on this device, and in the box of the sync key as settings of the
// account (`reader-ui/sync/settings`)

export const ReadingWidthCodec = t.union([
  t.literal('narrow'),
  t.literal('medium'),
  t.literal('wide'),
])
export type ReadingWidth = t.TypeOf<typeof ReadingWidthCodec>

// The fonts of the text, each one the systems already have, so nothing is
// downloaded: the system sans (San Francisco on Apple devices), Iowan Old
// Style, a light serif, Palatino, a serif with stronger strokes, and New
// York, the system serif of Apple devices (`ui-serif`), which has every
// weight
export const ReadingFontCodec = t.union([
  t.literal('sans'),
  t.literal('iowan'),
  t.literal('palatino'),
  t.literal('newyork'),
])
export type ReadingFont = t.TypeOf<typeof ReadingFontCodec>

// How a long text is read: laid out in pages that turn, as in any ebook
// reader (`swipe`, the default), or as one scroll (`scroll`). Only an app
// that lays its text out in pages offers the choice (`pages` of the reading
// settings, the ebook reader); the other reads every text as a scroll
export const ReadingModeCodec = t.union([
  t.literal('swipe'),
  t.literal('scroll'),
])
export type ReadingMode = t.TypeOf<typeof ReadingModeCodec>

// The fonts in the order the settings show them
export const READING_FONTS: ReadingFont[] = ReadingFontCodec.types.map(
  (type) => type.value,
)

// The name of each font, which its button of the settings shows
export const READING_FONT_NAME: Record<ReadingFont, string> = {
  sans: 'San Francisco',
  iowan: 'Iowan',
  palatino: 'Palatino',
  newyork: 'New York',
}

// The class that sets the font on the text of the reader (`.reading-<font>`
// of `reader.css`), and its family, to draw a sample in it (its button)
export const readingFontClass = (font: ReadingFont): string => `reading-${font}`
export const readingFontFamily = (font: ReadingFont): string =>
  `var(--reading-font-${font})`

// The font as kept: also `serif`, the name of Iowan before app data format
// 5, which the migration of each app renames (`readingFontByName`) and the
// decoder still reads as Iowan
const StoredFontCodec = t.union([ReadingFontCodec, t.literal('serif')])

const ReadingFieldsCodec = t.type({
  // The size of the text, in pixels (a multiple of `READING_BASE_PX`
  // before data format 3)
  fontSize: t.number,
  // The height of a line, as a multiple of the size of the text
  lineHeight: t.number,
  width: ReadingWidthCodec,
  font: StoredFontCodec,
})
// One sentence per line (`breakSentences`) and the position of the column;
// settings kept before them have none, and get the defaults
const ReadingCodec = t.intersection([
  ReadingFieldsCodec,
  t.partial({
    sentenceLines: t.boolean,
    position: t.number,
    focusPosition: t.number,
    mode: ReadingModeCodec,
  }),
])
export type Reading = Omit<t.TypeOf<typeof ReadingFieldsCodec>, 'font'> & {
  font: ReadingFont
  sentenceLines: boolean
  // Where the column sits in the reader, from its left edge (0) through the
  // middle (0.5) to its right edge (1), for a screen that is not straight
  // ahead of the reader
  position: number
  // The same in focus mode, kept apart, so moving one leaves the other
  focusPosition: number
  mode: ReadingMode
}

export const ReadingEq: EqClass.Eq<Reading> = EqClass.struct<Reading>({
  fontSize: N.Eq,
  lineHeight: N.Eq,
  width: S.Eq,
  font: S.Eq,
  sentenceLines: B.Eq,
  position: N.Eq,
  focusPosition: N.Eq,
  mode: S.Eq,
})

// The kinds of device the reading settings are kept for (`DeviceKind` of
// `reader-ui/sync/settings`), each with its own defaults
export type ReadingKind = 'phone' | 'computer'

// The settings of a new reader of each kind, which an app gives the
// reading settings and the sync of the settings (`reader-ui/sync/settings`)
export type ReadingDefaults = Record<ReadingKind, Reading>

// The settings of a new reader of each kind: on a computer as the
// maintainer reads on a wide screen, bigger and near the left edge;
// on a phone as they always were, in the middle
export const READING_DEFAULTS: ReadingDefaults = {
  computer: {
    fontSize: 20,
    lineHeight: 1.7,
    width: 'medium',
    // A serif for a new reader, made for long reading
    font: 'iowan',
    // Flowing text for a new reader; one sentence per line is a choice
    sentenceLines: false,
    position: 0.1,
    focusPosition: 0.5,
    // Pages, as any ebook reader turns them (a browser reads in Scroll
    // mode, `withReadingMode`)
    mode: 'swipe',
  },
  phone: {
    fontSize: 16,
    lineHeight: 1.7,
    width: 'medium',
    font: 'iowan',
    sentenceLines: false,
    position: 0.5,
    focusPosition: 0.5,
    mode: 'swipe',
  },
}

// The defaults with another mode for both kinds: the web release of the
// ebook reader reads in Scroll mode, as a page in a browser scrolls
export const withReadingMode = (
  defaults: ReadingDefaults,
  mode: ReadingMode,
): ReadingDefaults => ({
  computer: { ...defaults.computer, mode },
  phone: { ...defaults.phone, mode },
})

export const POSITION = { min: 0, max: 1, step: 0.05 }

export const FONT_SIZE = { min: 12, max: 28, step: 1 }
export const LINE_HEIGHT = { min: 1.2, max: 3, step: 0.1 }

// The reader measures from a base of its own, not from the font size of
// the app (the root size, `fontSize` of the theme), so only its own
// settings change it: its text size is in pixels, and its widths are
// counted in this many pixels per unit
export const READING_BASE_PX = 16

// The width of the column of each choice, in units of `READING_BASE_PX`
export const READING_WIDTH: Record<ReadingWidth, number> = {
  narrow: 34,
  medium: 42,
  wide: 56,
}

// Where the reading settings are kept, in the store of the app
export const READING_SETTINGS_KEY = 'reading:v1'
const STORAGE_KEY = READING_SETTINGS_KEY

// The kept settings, or the defaults (of the kind of this device) for none
// or one that cannot be read
export const decodeReading = (
  raw: string | null,
  defaults: Reading,
): Reading => {
  if (raw === null) {
    return defaults
  }
  try {
    const decoded = ReadingCodec.decode(JSON.parse(raw))
    return isRight(decoded)
      ? clampReading({
          ...decoded.right,
          font: decoded.right.font === 'serif' ? 'iowan' : decoded.right.font,
          // Kept before the choice existed: on, as they had it then
          sentenceLines: decoded.right.sentenceLines ?? true,
          // Kept before the position existed: in the middle, as they had it
          position: decoded.right.position ?? 0.5,
          focusPosition: decoded.right.focusPosition ?? 0.5,
          // Kept before the choice existed: the mode of a new reader
          mode: decoded.right.mode ?? defaults.mode,
        })
      : defaults
  } catch {
    return defaults
  }
}

export const initReading = (store: Store, defaults: Reading): Reading =>
  decodeReading(store.read(STORAGE_KEY), defaults)

const clamp = (value: number, { min, max }: { min: number; max: number }) =>
  Math.min(max, Math.max(min, value))

// Steps are added as decimals, so a value is rounded back onto its steps,
// and to 4 places so no float error is left (`1.7000000000000002`)
const round = (value: number, step: number) =>
  Number((Math.round(value / step) * step).toFixed(4))

export const clampReading = (reading: Reading): Reading => ({
  ...reading,
  fontSize: clamp(round(reading.fontSize, FONT_SIZE.step), FONT_SIZE),
  lineHeight: clamp(round(reading.lineHeight, LINE_HEIGHT.step), LINE_HEIGHT),
  position: clamp(round(reading.position, POSITION.step), POSITION),
  focusPosition: clamp(round(reading.focusPosition, POSITION.step), POSITION),
})

export type ReadingMsg =
  // One step bigger (1) or smaller (-1)
  | { _tag: 'FontSizeBy'; step: 1 | -1 }
  | { _tag: 'LineHeightBy'; step: 1 | -1 }
  | { _tag: 'SetWidth'; width: ReadingWidth }
  | { _tag: 'SetFont'; font: ReadingFont }
  | { _tag: 'SetSentenceLines'; on: boolean }
  | { _tag: 'SetMode'; mode: ReadingMode }
  // The position of normal mode, or of focus mode
  | { _tag: 'SetPosition'; position: number; focus: boolean }
  | { _tag: 'Reset' }
  // The settings of the account, from the box of the sync key
  | { _tag: 'Synced'; reading: Reading }
  // Another tab stored these settings: shown here, not written again
  | { _tag: 'Followed'; reading: Reading }
  | { _tag: 'Saved' }

const saveCmd = (store: Store, reading: Reading): Cmd<ReadingMsg> =>
  Task.attempt(
    Task.fromLambda(() => store.write(STORAGE_KEY, reading)),
    // Settings that cannot be kept are only lost on the next visit
    (): ReadingMsg => ({ _tag: 'Saved' }),
  )

export const readingUpdate = (
  msg: ReadingMsg,
  model: Reading,
  store: Store,
  // What Reset goes back to: the defaults of the kind of this device
  defaults: Reading,
): [Reading, Cmd<ReadingMsg>] => {
  const changed = (reading: Reading): [Reading, Cmd<ReadingMsg>] => {
    const next = clampReading(reading)
    return [next, saveCmd(store, next)]
  }
  switch (msg._tag) {
    case 'FontSizeBy':
      return changed({
        ...model,
        fontSize: model.fontSize + msg.step * FONT_SIZE.step,
      })
    case 'LineHeightBy':
      return changed({
        ...model,
        lineHeight: model.lineHeight + msg.step * LINE_HEIGHT.step,
      })
    case 'SetWidth':
      return changed({ ...model, width: msg.width })
    case 'SetFont':
      return changed({ ...model, font: msg.font })
    case 'SetSentenceLines':
      return changed({ ...model, sentenceLines: msg.on })
    case 'SetMode':
      return changed({ ...model, mode: msg.mode })
    case 'SetPosition':
      return changed(
        msg.focus
          ? { ...model, focusPosition: msg.position }
          : { ...model, position: msg.position },
      )
    case 'Reset':
      return changed(defaults)
    case 'Synced':
      return changed(msg.reading)
    case 'Followed':
      return [clampReading(msg.reading), Cmd.none()]
    case 'Saved':
      return [model, Cmd.none()]
  }
}

export const canGrow = (value: number, limits: { max: number }) =>
  value < limits.max - 1e-9
export const canShrink = (value: number, limits: { min: number }) =>
  value > limits.min + 1e-9
