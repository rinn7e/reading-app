/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import {
  NO_TOOLTIP,
  TOOLTIP_MARGIN,
  type TooltipAnchor,
  type TooltipModel,
  type TooltipMsg,
  placementOf,
  tooltipSubscriptions,
  tooltipUpdate,
} from '../src/tooltip/tooltip'

const anchor: TooltipAnchor = {
  top: 300,
  bottom: 326,
  left: 400,
  right: 440,
  viewportWidth: 1000,
}

const hover = (id: string): TooltipMsg => ({
  _tag: 'Hover',
  id,
  anchor,
  content: { title: 'Search', text: null },
})

// Runs the messages in order, keeping only the model
const run = (msgs: TooltipMsg[], start: TooltipModel = NO_TOOLTIP) =>
  msgs.reduce((model, msg) => tooltipUpdate(msg, model)[0], start)

const phaseOf = (model: TooltipModel) => model.tooltip?.phase

const shown = (id: string) => run([hover(id), { _tag: 'DelayElapsed', seq: 1 }])

describe('the tooltip', () => {
  it('waits for the delay before it shows', () => {
    const waiting = run([hover('a')])
    expect(phaseOf(waiting)).toBe('Waiting')
    expect(
      phaseOf(run([{ _tag: 'DelayElapsed', seq: waiting.seq }], waiting)),
    ).toBe('Shown')
  })

  it('ignores a delay started for an older hover', () => {
    const first = run([hover('a')])
    const second = run([hover('b')], first)
    const late = run([{ _tag: 'DelayElapsed', seq: first.seq }], second)
    expect(phaseOf(late)).toBe('Waiting')
  })

  it('shows the next one at once while warm, until the cool down', () => {
    const left = run([{ _tag: 'Leave', id: 'a' }], shown('a'))
    expect(phaseOf(left)).toBe('Leaving')
    expect(left.warm).toBe(true)
    expect(phaseOf(run([hover('b')], left))).toBe('Shown')
    const cooled = run([{ _tag: 'CooledDown', seq: left.seq }], left)
    expect(cooled.warm).toBe(false)
    expect(phaseOf(run([hover('b')], cooled))).toBe('Waiting')
  })

  it('moves along a row of buttons with no wait, one shown at a time', () => {
    const along = run([{ _tag: 'Leave', id: 'a' }, hover('b')], shown('a'))
    expect(along.tooltip?.id).toBe('b')
    expect(phaseOf(along)).toBe('Shown')
    // The cool down of the one left does not end the warmth of the next
    expect(run([{ _tag: 'CooledDown', seq: along.seq - 1 }], along).warm).toBe(
      true,
    )
  })

  it('fades out before it leaves, and a late removal does nothing', () => {
    const leaving = run([{ _tag: 'Leave', id: 'a' }], shown('a'))
    expect(
      run([{ _tag: 'Removed', seq: leaving.seq }], leaving).tooltip,
    ).toBeNull()
    const next = run([hover('b')], leaving)
    expect(run([{ _tag: 'Removed', seq: leaving.seq }], next)).toEqual(next)
  })

  it('drops a tooltip still waiting at once when the pointer leaves', () => {
    const left = run([hover('a'), { _tag: 'Leave', id: 'a' }])
    expect(left.tooltip).toBeNull()
    expect(left.warm).toBe(false)
  })

  it('leaves only the tooltip of the trigger left', () => {
    const waiting = run([hover('a')])
    expect(run([{ _tag: 'Leave', id: 'b' }], waiting)).toEqual(waiting)
  })

  it('fades out on Escape and cools down, ignoring other keys', () => {
    const open = shown('a')
    expect(run([{ _tag: 'KeyDown', key: 'a' }], open)).toEqual(open)
    const escaped = run([{ _tag: 'KeyDown', key: 'Escape' }], open)
    expect(phaseOf(escaped)).toBe('Leaving')
    expect(escaped.warm).toBe(false)
  })

  it('takes a new content of its own trigger only', () => {
    const content = { title: 'Search', text: 'Now' }
    const open = shown('a')
    expect(
      run([{ _tag: 'Changed', id: 'a', content }], open).tooltip?.content,
    ).toEqual(content)
    expect(run([{ _tag: 'Changed', id: 'b', content }], open)).toEqual(open)
    const leaving = run([{ _tag: 'Leave', id: 'a' }], open)
    expect(run([{ _tag: 'Changed', id: 'a', content }], leaving)).toEqual(
      leaving,
    )
  })

  it('goes at once on a dismiss (a scroll, a resize, a press)', () => {
    const dismissed = run([{ _tag: 'Dismiss' }], shown('a'))
    expect(dismissed.tooltip).toBeNull()
    expect(dismissed.warm).toBe(false)
    expect(run([{ _tag: 'Dismiss' }], NO_TOOLTIP)).toEqual(NO_TOOLTIP)
  })
})

describe('placementOf', () => {
  it('sits above the middle of the trigger, with room on both sides', () => {
    const placement = placementOf(anchor)
    expect(placement.side).toBe('Above')
    expect(placement.middle).toBe(420)
    expect(placement.top).toBeLessThan(anchor.top)
    expect(placement.roomLeft).toBe(420 - TOOLTIP_MARGIN)
    expect(placement.roomRight).toBe(1000 - TOOLTIP_MARGIN - 420)
  })

  it('opens below near the top of the window', () => {
    const nearTop = placementOf({ ...anchor, top: 8, bottom: 40 })
    expect(nearTop.side).toBe('Below')
    expect(nearTop.top).toBeGreaterThan(40)
  })

  it('keeps inside the window at its edges', () => {
    const atLeft = placementOf({ ...anchor, left: 0, right: 10 })
    expect(atLeft.roomLeft).toBe(0)
    const atRight = placementOf({ ...anchor, left: 990, right: 1000 })
    expect(atRight.roomRight).toBe(0)
  })
})

describe('tooltipSubscriptions', () => {
  it('listens to nothing with no tooltip', () => {
    const sent: TooltipMsg[] = []
    const sub = tooltipSubscriptions(NO_TOOLTIP)
    sub.init((msg) => sent.push(msg))
    window.dispatchEvent(new Event('resize'))
    sub.release()
    expect(sent).toEqual([])
  })

  it('closes an open tooltip on a key, a scroll of any box, a resize and a press', () => {
    const sent: TooltipMsg[] = []
    const sub = tooltipSubscriptions(shown('a'))
    sub.init((msg) => sent.push(msg))
    const box = document.createElement('div')
    document.body.append(box)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    // A scroll does not bubble: caught on its way down
    box.dispatchEvent(new Event('scroll'))
    window.dispatchEvent(new Event('resize'))
    box.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    sub.release()
    window.dispatchEvent(new Event('resize'))
    box.remove()
    expect(sent).toEqual([
      { _tag: 'KeyDown', key: 'Escape' },
      { _tag: 'Dismiss' },
      { _tag: 'Dismiss' },
      { _tag: 'Dismiss' },
    ])
  })
})
