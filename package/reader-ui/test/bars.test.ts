/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import {
  BARS_SHOWN,
  type BarsModel,
  type BarsMsg,
  HIDE_AFTER_PX,
  SHOW_AFTER_PX,
  barsClass,
  barsUpdate,
} from '../src/layout/bars'

// The model after each message, with the slides settled as their timers
// would settle them
const run = (
  msgs: BarsMsg[],
  reducedMotion = false,
  from: BarsModel = BARS_SHOWN,
): BarsModel =>
  msgs.reduce(
    (model, msg) => barsUpdate(msg, model, { reducedMotion, kept: false })[0],
    from,
  )

const settled = (model: BarsModel): BarsModel =>
  run([{ _tag: 'Settled', seq: model.seq }], false, model)

const scrolled = (top: number): BarsMsg => ({ _tag: 'Scrolled', top })

describe('the bars that hide while reading', () => {
  it('hide once the text scrolls down a few points, not on a small move', () => {
    expect(run([scrolled(HIDE_AFTER_PX - 1)]).phase).toBe('Shown')
    const hiding = run([scrolled(10), scrolled(HIDE_AFTER_PX)])
    expect(hiding.phase).toBe('Hiding')
    expect(settled(hiding).phase).toBe('Hidden')
  })

  it('count a scroll down from where a scroll up turned', () => {
    // Up from 100 to 90, then down again: hidden only 24 points past 90
    const turned = run([
      { _tag: 'Placed', top: 100 },
      scrolled(90),
      scrolled(90 + HIDE_AFTER_PX - 1),
    ])
    expect(turned.phase).toBe('Shown')
    expect(run([scrolled(90 + HIDE_AFTER_PX)], false, turned).phase).toBe(
      'Hiding',
    )
  })

  it('show again on a scroll up of a few points, from the lowest point', () => {
    const hidden = settled(run([scrolled(100), scrolled(300)]))
    expect(hidden.phase).toBe('Hidden')
    const down = run(
      [scrolled(400), scrolled(400 - SHOW_AFTER_PX + 1)],
      false,
      hidden,
    )
    expect(down.phase).toBe('Hidden')
    const showing = run([scrolled(400 - SHOW_AFTER_PX)], false, down)
    expect(showing.phase).toBe('Showing')
    expect(settled(showing).phase).toBe('Shown')
  })

  it('show at the top of the text, and on a tap', () => {
    const hidden = settled(run([scrolled(100), scrolled(300)]))
    expect(run([scrolled(0)], false, hidden).phase).toBe('Showing')
    expect(run([{ _tag: 'Placed', top: 0 }], false, hidden).phase).toBe(
      'Showing',
    )
    expect(run([{ _tag: 'Show' }], false, hidden).phase).toBe('Showing')
  })

  it('hide and show on a tap on the text, but not under what keeps them shown', () => {
    const toggle: BarsMsg = { _tag: 'Toggle' }
    const hidden = settled(run([toggle]))
    expect(hidden.phase).toBe('Hidden')
    expect(run([toggle], false, hidden).phase).toBe('Showing')
    // A tap while they slide away brings them back
    expect(run([toggle, toggle]).phase).toBe('Showing')
    // The next scroll counts from where the tap left them
    expect(run([scrolled(SHOW_AFTER_PX)], false, hidden).phase).toBe('Hidden')
    const kept = barsUpdate(toggle, BARS_SHOWN, {
      reducedMotion: false,
      kept: true,
    })[0]
    expect(kept).toEqual(BARS_SHOWN)
  })

  it('hide on a page turned, stay hidden on the next, but not under what keeps them shown', () => {
    const hide: BarsMsg = { _tag: 'Hide' }
    const hidden = settled(run([hide]))
    expect(hidden.phase).toBe('Hidden')
    expect(run([hide], false, hidden)).toEqual(hidden)
    expect(
      barsUpdate(hide, BARS_SHOWN, { reducedMotion: false, kept: true })[0],
    ).toEqual(BARS_SHOWN)
  })

  it('stay as they are on a jump that is not to the top', () => {
    const hidden = settled(run([scrolled(100), scrolled(300)]))
    expect(run([{ _tag: 'Placed', top: 50 }], false, hidden).phase).toBe(
      'Hidden',
    )
    expect(run([{ _tag: 'Placed', top: 900 }]).phase).toBe('Shown')
    // The jump is where the next scroll counts from
    expect(
      run([{ _tag: 'Placed', top: 900 }, scrolled(900 + HIDE_AFTER_PX)]).phase,
    ).toBe('Hiding')
  })

  it('stay shown under what they keep open, a scroll there counting from its turn', () => {
    const kept = (model: BarsModel, top: number) =>
      barsUpdate(scrolled(top), model, { reducedMotion: false, kept: true })[0]
    const under = kept(kept(BARS_SHOWN, 300), 900)
    expect(under).toEqual({ ...BARS_SHOWN, from: 900 })
    // Once it closes, a small move down from there does not hide them
    expect(run([scrolled(902)], false, under).phase).toBe('Shown')
    expect(run([scrolled(900 + HIDE_AFTER_PX)], false, under).phase).toBe(
      'Hiding',
    )
  })

  it('start again shown on a reset, dropping the end of a slide', () => {
    const hiding = run([scrolled(100)])
    const reset = run([{ _tag: 'Reset' }], false, hiding)
    expect(reset).toEqual({ ...BARS_SHOWN, seq: hiding.seq + 1 })
    expect(run([{ _tag: 'Settled', seq: hiding.seq }], false, reset)).toBe(
      reset,
    )
  })

  it('settle only the last slide', () => {
    const hiding = run([scrolled(100)])
    const showing = run([scrolled(0)], false, hiding)
    expect(
      run([{ _tag: 'Settled', seq: hiding.seq }], false, showing).phase,
    ).toBe('Showing')
    expect(settled(showing).phase).toBe('Shown')
  })

  it('slide nothing when the system asks for less motion', () => {
    const hidden = run([scrolled(100)], true)
    expect(hidden.phase).toBe('Hidden')
    expect(run([scrolled(0)], true, hidden).phase).toBe('Shown')
  })

  it('draw a slide of transform, and nothing to reach once hidden', () => {
    expect(barsClass('Shown')).toContain('translate-y-0')
    expect(barsClass('Hiding')).toContain('-translate-y-full')
    expect(barsClass('Hiding')).not.toContain('invisible')
    expect(barsClass('Hidden')).toContain('invisible')
    expect(barsClass('Shown')).toContain('motion-reduce:transition-none')
  })
})
