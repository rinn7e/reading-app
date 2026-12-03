/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { Cmd, Sub, Task, Time } from 'tea-cup-fp'

// The tooltip of a button of a desktop: one at a time for the whole app, a
// child TEA component kept in the root model of each app. Its content is
// data, not a view, so the model stays plain, and its phases are model
// state, as the phases of the toast are; the view only draws them

// What it says: what the button does, and more where a word is not enough
export interface TooltipContent {
  title: string
  text: string | null
}

export const TooltipContentEq: EqClass.Eq<TooltipContent> =
  EqClass.struct<TooltipContent>({
    title: S.Eq,
    text: NullableEq(S.Eq),
  })

// Where the trigger is on the screen when the pointer reached it, and how
// wide the window is then: enough to place the tooltip with no measuring
export interface TooltipAnchor {
  top: number
  bottom: number
  left: number
  right: number
  viewportWidth: number
}

export const TooltipAnchorEq: EqClass.Eq<TooltipAnchor> =
  EqClass.struct<TooltipAnchor>({
    top: N.Eq,
    bottom: N.Eq,
    left: N.Eq,
    right: N.Eq,
    viewportWidth: N.Eq,
  })

// `Waiting` while the open delay runs, then `Shown`, then `Leaving` while
// it fades out, still drawn, until `Removed`
export type TooltipPhase = 'Waiting' | 'Shown' | 'Leaving'

export interface Tooltip {
  // The trigger it belongs to, so leaving another trigger leaves it alone
  id: string
  anchor: TooltipAnchor
  content: TooltipContent
  phase: TooltipPhase
}

export const TooltipEq: EqClass.Eq<Tooltip> = EqClass.struct<Tooltip>({
  id: S.Eq,
  anchor: TooltipAnchorEq,
  content: TooltipContentEq,
  phase: S.Eq,
})

export interface TooltipModel {
  tooltip: Tooltip | null
  // Counts every change, so a timer started for an older tooltip finds a
  // newer `seq` and does nothing
  seq: number
  // A tooltip was just shown: the next one opens at once, so moving along
  // a row of buttons does not wait at each one
  warm: boolean
}

export const TooltipModelEq: EqClass.Eq<TooltipModel> =
  EqClass.struct<TooltipModel>({
    tooltip: NullableEq(TooltipEq),
    seq: N.Eq,
    warm: B.Eq,
  })

export const NO_TOOLTIP: TooltipModel = { tooltip: null, seq: 0, warm: false }

// The trigger of the open tooltip, waiting or shown, none once it leaves
export const tooltipIdOf = (model: TooltipModel): string | null =>
  model.tooltip === null || model.tooltip.phase === 'Leaving'
    ? null
    : model.tooltip.id

// The tooltip on screen: none while the open delay runs, so a hover that
// ends before it draws nothing
export const shownTooltipOf = (model: TooltipModel): Tooltip | null =>
  model.tooltip === null || model.tooltip.phase === 'Waiting'
    ? null
    : model.tooltip

export type TooltipMsg =
  // A mouse rests on a trigger
  | {
      _tag: 'Hover'
      id: string
      anchor: TooltipAnchor
      content: TooltipContent
    }
  | { _tag: 'Leave'; id: string }
  // What a trigger says changed while the mouse rests on it (why it is
  // disabled, once it no longer is)
  | { _tag: 'Changed'; id: string; content: TooltipContent }
  | { _tag: 'DelayElapsed'; seq: number }
  | { _tag: 'CooledDown'; seq: number }
  // The fade out is over: the tooltip leaves the page
  | { _tag: 'Removed'; seq: number }
  // While one is open: a key, a scroll, a resize or a press anywhere
  | { _tag: 'KeyDown'; key: string }
  | { _tag: 'Dismiss' }

// The root message that carries a tooltip message, the same in each app,
// so a trigger sends it through the root `dispatch` without knowing the
// root `Msg`
export interface TooltipRootMsg {
  readonly _tag: 'Tooltip'
  readonly msg: TooltipMsg
}

// How long the pointer rests on a trigger before its tooltip opens, how
// long it fades out (the `duration` of its view), and how long after one
// closes the next opens at once
export const OPEN_DELAY_MS = 400
export const LEAVE_MS = 150
export const COOL_DOWN_MS = 400

const afterCmd = (ms: number, msg: TooltipMsg): Cmd<TooltipMsg> =>
  Task.perform(Time.in(ms), () => msg)

const isShown = (model: TooltipModel): boolean =>
  model.tooltip?.phase === 'Shown'

// Not one already leaving
const isOpenFor = (model: TooltipModel, id: string): boolean =>
  model.tooltip !== null &&
  model.tooltip.id === id &&
  model.tooltip.phase !== 'Leaving'

// Closes the tooltip. A shown one fades out first (`Leaving`, then
// `Removed`), and while `warm` the next one opens at once, until the cool
// down; one still waiting just goes
const closed = (
  model: TooltipModel,
  warm: boolean,
): [TooltipModel, Cmd<TooltipMsg>] => {
  const seq = model.seq + 1
  return model.tooltip !== null && isShown(model)
    ? [
        { tooltip: { ...model.tooltip, phase: 'Leaving' }, seq, warm },
        Cmd.batch([
          afterCmd(LEAVE_MS, { _tag: 'Removed', seq }),
          warm
            ? afterCmd(COOL_DOWN_MS, { _tag: 'CooledDown', seq })
            : Cmd.none(),
        ]),
      ]
    : [{ tooltip: null, seq, warm: warm && model.warm }, Cmd.none()]
}

export const tooltipUpdate = (
  msg: TooltipMsg,
  model: TooltipModel,
): [TooltipModel, Cmd<TooltipMsg>] => {
  switch (msg._tag) {
    case 'Hover': {
      const seq = model.seq + 1
      const phase: TooltipPhase =
        model.warm || isShown(model) ? 'Shown' : 'Waiting'
      return [
        {
          tooltip: {
            id: msg.id,
            anchor: msg.anchor,
            content: msg.content,
            phase,
          },
          seq,
          warm: model.warm,
        },
        phase === 'Waiting'
          ? afterCmd(OPEN_DELAY_MS, { _tag: 'DelayElapsed', seq })
          : Cmd.none(),
      ]
    }
    case 'Leave':
      return isOpenFor(model, msg.id)
        ? closed(model, true)
        : [model, Cmd.none()]
    case 'Changed':
      return [
        model.tooltip !== null && isOpenFor(model, msg.id)
          ? { ...model, tooltip: { ...model.tooltip, content: msg.content } }
          : model,
        Cmd.none(),
      ]
    case 'DelayElapsed':
      return [
        msg.seq === model.seq && model.tooltip?.phase === 'Waiting'
          ? { ...model, tooltip: { ...model.tooltip, phase: 'Shown' } }
          : model,
        Cmd.none(),
      ]
    case 'Removed':
      return [
        msg.seq === model.seq && model.tooltip?.phase === 'Leaving'
          ? { ...model, tooltip: null }
          : model,
        Cmd.none(),
      ]
    case 'CooledDown':
      return [
        msg.seq === model.seq ? { ...model, warm: false } : model,
        Cmd.none(),
      ]
    case 'KeyDown':
      return msg.key === 'Escape' && model.tooltip !== null
        ? closed(model, false)
        : [model, Cmd.none()]
    // The tooltip goes at once, with no fade: the page under it moved, or a
    // press went to the page
    case 'Dismiss':
      return model.tooltip === null
        ? [model, Cmd.none()]
        : [{ tooltip: null, seq: model.seq + 1, warm: false }, Cmd.none()]
  }
}

// The window events that close an open tooltip, listened to only while one
// is there: a key, a scroll (of the page or of a box such as a panel,
// caught in the capture phase), a resize and a press
class DismissSub extends Sub<TooltipMsg> {
  private readonly onKey = (event: KeyboardEvent) =>
    this.dispatch({ _tag: 'KeyDown', key: event.key })

  private readonly onDismiss = () => this.dispatch({ _tag: 'Dismiss' })

  protected onInit(): void {
    window.addEventListener('keydown', this.onKey)
    window.addEventListener('scroll', this.onDismiss, {
      capture: true,
      passive: true,
    })
    window.addEventListener('resize', this.onDismiss)
    window.addEventListener('pointerdown', this.onDismiss, { capture: true })
  }

  protected onRelease(): void {
    window.removeEventListener('keydown', this.onKey)
    window.removeEventListener('scroll', this.onDismiss, { capture: true })
    window.removeEventListener('resize', this.onDismiss)
    window.removeEventListener('pointerdown', this.onDismiss, {
      capture: true,
    })
  }
}

export const tooltipSubscriptions = (model: TooltipModel): Sub<TooltipMsg> =>
  model.tooltip === null ? Sub.none() : new DismissSub()

// --- Placement

// Its gap to the trigger, the least room it keeps to the edges of the
// window, and below how much room above the trigger it opens below instead
const GAP = 6
export const TOOLTIP_MARGIN = 8
const ROOM_ABOVE = 80
// The widest it gets: a short title takes only its own width
export const TOOLTIP_MAX_WIDTH = 260

// Where it goes, from the anchor alone: the middle of the trigger, which
// the arrow points at, the side, and how far the box may move left or
// right of that middle and stay inside the window (the view centres the
// box on the middle, within those bounds, with CSS: its width is not known
// here)
export interface TooltipPlacement {
  side: 'Above' | 'Below'
  middle: number
  // The top of the box below, or its bottom above
  top: number
  // How far the left edge of the box may go left of the middle, and how
  // far its right edge may go right of it
  roomLeft: number
  roomRight: number
}

export const placementOf = (anchor: TooltipAnchor): TooltipPlacement => {
  const middle = (anchor.left + anchor.right) / 2
  const side = anchor.top >= ROOM_ABOVE ? 'Above' : 'Below'
  return {
    side,
    middle,
    top: side === 'Above' ? anchor.top - GAP : anchor.bottom + GAP,
    roomLeft: Math.max(0, middle - TOOLTIP_MARGIN),
    roomRight: Math.max(0, anchor.viewportWidth - TOOLTIP_MARGIN - middle),
  }
}
