/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { Cmd, Task, Time } from 'tea-cup-fp'

// The bars of a page that hide while reading, as Safari and Apple Books
// hide theirs: they float over the text, slide up out of the screen when it
// scrolls down, and come back when it scrolls up, at its top, or on a tap.
// A child TEA component: its phases are model state, as the phases of an
// overlay are, and the view only draws them (`barsClass`)

// `Hiding` and `Showing` slide; `Hidden` is out of the screen and out of
// reach (no focus, no screen reader) once the slide is over
export type BarsPhase = 'Shown' | 'Hiding' | 'Hidden' | 'Showing'

export interface BarsModel {
  phase: BarsPhase
  // Where the next scroll is measured from: the highest point reached
  // while they show, the lowest while they hide, so a scroll that turns
  // back counts from where it turned
  from: number
  // The count of the last slide, so the end of a slide replaced since
  // does not settle the new one
  seq: number
}

export const BARS_SHOWN: BarsModel = { phase: 'Shown', from: 0, seq: 0 }

export type BarsMsg =
  // The reader scrolled the text to `top`, in points from its top
  | { _tag: 'Scrolled'; top: number }
  // The text was moved to `top` by the app (a jump, a new size): not a
  // scroll of the reader, so it neither hides nor shows them, but at the
  // top of the text, where they always show
  | { _tag: 'Placed'; top: number }
  // A book or page opened, a tap beside the rows of a list
  | { _tag: 'Show' }
  // A tap on the text read: shows them when they are hidden, and hides them
  // when they show, as Apple Books does, but not under what keeps them shown
  | { _tag: 'Toggle' }
  // A page of the text turned: they hide, as the text moved on, but not
  // under what keeps them shown
  | { _tag: 'Hide' }
  | { _tag: 'Settled'; seq: number }
  // Shown at once, with no slide: the window crossed the breakpoint, so
  // they start again on the screen they are drawn on
  | { _tag: 'Reset' }

// How far the text scrolls down before they hide, and up before they show
// again, so the small moves of a finger while reading do neither (a tap on
// the text shows them at once)
export const HIDE_AFTER_PX = 40
export const SHOW_AFTER_PX = 20

// The slide, as long as the transition of `barsClass`
export const BARS_MS = 200

// What the bars update needs of the page: whether the system asks for less
// motion, and whether something the bars lead to is open over the text (a
// sheet, the search), which keeps them shown: a scroll under it does not
// hide them
export interface BarsEnv {
  reducedMotion: boolean
  kept: boolean
}

export const isBarsHidden = (phase: BarsPhase): boolean =>
  phase === 'Hiding' || phase === 'Hidden'

// Slides them in or out, from `from`; at once when the system asks for less
// motion
const slide = (
  model: BarsModel,
  hide: boolean,
  from: number,
  reducedMotion: boolean,
): [BarsModel, Cmd<BarsMsg>] => {
  if (isBarsHidden(model.phase) === hide) {
    return [{ ...model, from }, Cmd.none()]
  }
  if (reducedMotion) {
    return [
      { phase: hide ? 'Hidden' : 'Shown', from, seq: model.seq + 1 },
      Cmd.none(),
    ]
  }
  const seq = model.seq + 1
  return [
    { phase: hide ? 'Hiding' : 'Showing', from, seq },
    Task.perform(Time.in(BARS_MS), (): BarsMsg => ({ _tag: 'Settled', seq })),
  ]
}

export const barsUpdate = (
  msg: BarsMsg,
  model: BarsModel,
  { reducedMotion, kept }: BarsEnv,
): [BarsModel, Cmd<BarsMsg>] => {
  switch (msg._tag) {
    case 'Scrolled': {
      if (msg.top <= 0) {
        return slide(model, false, msg.top, reducedMotion)
      }
      if (isBarsHidden(model.phase)) {
        return model.from - msg.top >= SHOW_AFTER_PX
          ? slide(model, false, msg.top, reducedMotion)
          : msg.top > model.from
            ? [{ ...model, from: msg.top }, Cmd.none()]
            : [model, Cmd.none()]
      }
      // Under what keeps them shown, the next scroll counts from where it
      // closes
      if (kept) {
        return [{ ...model, from: msg.top }, Cmd.none()]
      }
      return msg.top - model.from >= HIDE_AFTER_PX
        ? slide(model, true, msg.top, reducedMotion)
        : msg.top < model.from
          ? [{ ...model, from: msg.top }, Cmd.none()]
          : [model, Cmd.none()]
    }
    case 'Placed':
      return msg.top <= 0
        ? slide(model, false, msg.top, reducedMotion)
        : [{ ...model, from: msg.top }, Cmd.none()]
    case 'Show':
      return slide(model, false, model.from, reducedMotion)
    case 'Toggle':
      return isBarsHidden(model.phase)
        ? slide(model, false, model.from, reducedMotion)
        : kept
          ? [model, Cmd.none()]
          : slide(model, true, model.from, reducedMotion)
    case 'Hide':
      return kept
        ? [model, Cmd.none()]
        : slide(model, true, model.from, reducedMotion)
    case 'Reset':
      // A new `seq`, so the end of a slide on the screen before is dropped
      return [{ ...BARS_SHOWN, seq: model.seq + 1 }, Cmd.none()]
    case 'Settled':
      if (msg.seq !== model.seq) {
        return [model, Cmd.none()]
      }
      switch (model.phase) {
        case 'Hiding':
          return [{ ...model, phase: 'Hidden' }, Cmd.none()]
        case 'Showing':
          return [{ ...model, phase: 'Shown' }, Cmd.none()]
        default:
          return [model, Cmd.none()]
      }
  }
}

// The classes of the bars for a phase: a slide of `transform` only, none
// when the system asks for less motion, and out of sight once hidden
export const barsClass = (phase: BarsPhase): string =>
  [
    'transition-transform duration-200 ease-out motion-reduce:transition-none',
    isBarsHidden(phase) ? '-translate-y-full' : 'translate-y-0',
    phase === 'Hidden' ? 'invisible' : '',
  ]
    .filter((each) => each !== '')
    .join(' ')
