/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import * as A from 'fp-ts/Array'
import { isRight } from 'fp-ts/Either'
import * as EqClass from 'fp-ts/Eq'
import * as RA from 'fp-ts/ReadonlyArray'
import * as R from 'fp-ts/Record'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import * as t from 'io-ts'
import { Cmd, Task } from 'tea-cup-fp'

import { type Store } from '../store'

// The layout of the page, a child TEA component. The page is made of
// panels:
// - Normal panels fill the page side by side (feeds, articles, content).
//   On a desktop the user shows, hides and reorders them from the top bar,
//   and the layout is kept on this device.
// - Floating panels float over the page, anchored left, in the middle or
//   right, shown and hidden from the top bar (the theme, import and
//   export), or from
//   the header of the panel they belong to (the settings of the reader).
// A short task of a panel (adding a feed) is a dialog instead, opened from
// the panel.
// On a phone the layout is fixed: one normal panel at a time, from the
// feeds to the articles to the content (`phoneView`).
// A locked layout (`locked`) keeps its order and widths: no panel is
// dragged to another place or resized until it is unlocked.
// Focus (`focus`) gives the page to the reader: the other normal panels
// leave it and turn into floating panels, closed at first, that their
// icons drop over the reader from its side (`floatingSides`), one per side

// The normal panels of an app: their names, the reader among them, and
// their defaults (`P`, the names, `feeds`, `articles` and `content` in the
// RSS reader)
export interface LayoutConfig<P extends string> {
  // Every normal panel, in the order a phone goes through them, the reader
  // last
  panels: readonly P[]
  // The reader: in focus it takes the page, and it takes the room left
  content: P
  // The order on a desktop until it is changed
  defaultOrder: readonly P[]
  // The width of each, in rem; the one that takes the room left
  // (`growingPanel`) does not use its own
  defaultWidths: Record<P, number>
  // Which panel takes the room left, the first of these that is shown
  growing: readonly P[]
  // Where the layout is kept, in the store of the app
  storageKey: string
}

// The floating panels: the settings of the reader, which the reader opens
// from its header (the settings of the app are a dialog of the top bar)
export type FloatingPanel = 'reading'

export type Anchor = 'left' | 'middle' | 'right'

// Where each floating panel floats
export const FLOATING_ANCHOR: Record<FloatingPanel, Anchor> = {
  reading: 'middle',
}

export const MIN_WIDTH = 12
export const MAX_WIDTH = 48

// What the device keeps of a desktop layout; an older one has no widths
export interface StoredLayout<P extends string> {
  order: P[]
  hidden: P[]
  widths?: Record<P, number>
  locked?: boolean
}

const storedLayoutCodec = <P extends string>(config: LayoutConfig<P>) => {
  const Panel = t.keyof(
    Object.fromEntries(config.panels.map((panel) => [panel, null])) as Record<
      P,
      null
    >,
  ) as unknown as t.Type<P>
  return t.intersection([
    t.type({ order: t.array(Panel), hidden: t.array(Panel) }),
    t.partial({ widths: t.record(Panel, t.number), locked: t.boolean }),
  ])
}

// Whether the reader has the page to itself, and the other normal panels
// shown floating over it meanwhile, from their side; not kept
export type Focus<P extends string> =
  { _tag: 'Unfocused' } | { _tag: 'Focused'; floatingSides: P[] }

// The panel being dragged, by its header or its icon in the top bar, to
// move it, and the panel it is over
export interface Dragging<P extends string> {
  panel: P
  over: P | null
}

export interface LayoutModel<P extends string> {
  // The normal panels from left to right, all of them, shown or not
  order: P[]
  hidden: P[]
  // The floating panels shown, the last shown on top
  floating: FloatingPanel[]
  widths: Record<P, number>
  // Whether the order and the widths are locked against changes
  locked: boolean
  focus: Focus<P>
  dragging: Dragging<P> | null
  // The divider being dragged, to resize a panel
  resizing: Resizing<P> | null
  // The one panel a phone shows
  phoneView: P
}

// What the top bar shows of the layout: not the widths, nor where a
// dragged panel is over, so resizing or dragging a panel leaves it alone
export interface TopBarState<P extends string> {
  order: P[]
  hidden: P[]
  locked: boolean
  focus: Focus<P>
  // The panel being dragged
  dragging: P | null
  phoneView: P
}

export const topBarStateOf = <P extends string>(
  model: LayoutModel<P>,
): TopBarState<P> => ({
  order: model.order,
  hidden: model.hidden,
  locked: model.locked,
  focus: model.focus,
  dragging: model.dragging?.panel ?? null,
  phoneView: model.phoneView,
})

export const FocusEq: EqClass.Eq<Focus<string>> = EqClass.fromEquals((x, y) => {
  switch (x._tag) {
    case 'Unfocused':
      return y._tag === 'Unfocused'
    case 'Focused':
      return (
        y._tag === 'Focused' &&
        A.getEq(S.Eq).equals(x.floatingSides, y.floatingSides)
      )
  }
})

export const TopBarStateEq: EqClass.Eq<TopBarState<string>> = EqClass.struct<
  TopBarState<string>
>({
  order: A.getEq(S.Eq),
  hidden: A.getEq(S.Eq),
  locked: B.Eq,
  focus: FocusEq,
  dragging: NullableEq(S.Eq),
  phoneView: S.Eq,
})

// The panels of an app never change while it runs, but a config is still
// compared by what it says
export const LayoutConfigEq: EqClass.Eq<LayoutConfig<string>> = EqClass.struct<
  LayoutConfig<string>
>({
  panels: RA.getEq(S.Eq),
  content: S.Eq,
  defaultOrder: RA.getEq(S.Eq),
  defaultWidths: R.getEq(N.Eq),
  growing: RA.getEq(S.Eq),
  storageKey: S.Eq,
})

// A resize under way: the panel, its width and the pointer when it started,
// and whether moving right makes it wider (1) or narrower (-1)
export interface Resizing<P extends string> {
  panel: P
  startX: number
  startWidth: number
  direction: 1 | -1
  pxPerRem: number
}

export type LayoutMsg<P extends string> =
  | { _tag: 'TogglePanel'; panel: P }
  | { _tag: 'ToggleLock' }
  | { _tag: 'ToggleFocus' }
  | { _tag: 'ToggleFloating'; panel: FloatingPanel }
  // Escape: the floating panel on top closes
  | { _tag: 'CloseTopFloating' }
  // A click outside the floating panels closes them all
  | { _tag: 'CloseAllFloating' }
  | { _tag: 'DragStart'; panel: P }
  | { _tag: 'DragEnd' }
  | { _tag: 'DragOver'; panel: P }
  // The dragged panel takes the place of another
  | { _tag: 'DropOn'; panel: P }
  // One place to the left or right, from the keyboard
  | { _tag: 'MoveBy'; panel: P; step: -1 | 1 }
  // The divider between two panels grabbed, moved and let go
  | {
      _tag: 'ResizeStart'
      panel: P
      direction: 1 | -1
      x: number
      pxPerRem: number
    }
  | { _tag: 'ResizeMove'; x: number }
  | { _tag: 'ResizeEnd' }
  | { _tag: 'ShowOnPhone'; panel: P }
  | { _tag: 'PhoneBack' }

// A kept layout, if it names every panel once: one from an older build
// falls back to the default
export const decodeLayout = <P extends string>(
  raw: string | null,
  config: LayoutConfig<P>,
): StoredLayout<P> | null => {
  if (raw === null) {
    return null
  }
  try {
    const decoded = storedLayoutCodec(config).decode(JSON.parse(raw))
    if (!isRight(decoded)) {
      return null
    }
    const { order, hidden, widths, locked } = decoded.right
    const complete =
      order.length === config.panels.length &&
      config.panels.every((panel) => order.includes(panel))
    const widthsComplete =
      widths === undefined ||
      config.panels.every((panel) => typeof widths[panel] === 'number')
    const shown = order.filter((panel) => !hidden.includes(panel))
    return complete && shown.length > 0
      ? {
          order,
          hidden,
          ...(widths === undefined || !widthsComplete ? {} : { widths }),
          ...(locked === undefined ? {} : { locked }),
        }
      : null
  } catch {
    return null
  }
}

export const layoutWith = <P extends string>(
  stored: StoredLayout<P> | null,
  config: LayoutConfig<P>,
): LayoutModel<P> => ({
  order: stored?.order ?? [...config.defaultOrder],
  hidden: stored?.hidden ?? [],
  widths: stored?.widths ?? config.defaultWidths,
  locked: stored?.locked ?? false,
  focus: { _tag: 'Unfocused' },
  floating: [],
  dragging: null,
  resizing: null,
  phoneView: config.panels[0] as P,
})

export const initLayout = <P extends string>(
  config: LayoutConfig<P>,
  store: Store,
): LayoutModel<P> =>
  layoutWith(decodeLayout(store.read(config.storageKey), config), config)

export const isFocused = <P extends string>(
  model: Pick<LayoutModel<P>, 'focus'>,
): boolean => model.focus._tag === 'Focused'

// The normal panels floating over the reader, none out of focus
export const floatingSidesOf = <P extends string>(
  model: Pick<LayoutModel<P>, 'focus'>,
): P[] => {
  switch (model.focus._tag) {
    case 'Unfocused':
      return []
    case 'Focused':
      return model.focus.floatingSides
  }
}

// The floating panels of focus closed, focus kept
const withoutFloatingSides = <P extends string>(focus: Focus<P>): Focus<P> => {
  switch (focus._tag) {
    case 'Unfocused':
      return focus
    case 'Focused':
      return { _tag: 'Focused', floatingSides: [] }
  }
}

export const shownPanels = <P extends string>(model: LayoutModel<P>): P[] =>
  model.order.filter((panel) => !model.hidden.includes(panel))

// The side of the reader a panel floats from in focus: the side it is on
export const sideOf = <P extends string>(
  model: LayoutModel<P>,
  config: LayoutConfig<P>,
  panel: P,
): 'left' | 'right' =>
  model.order.indexOf(panel) < model.order.indexOf(config.content)
    ? 'left'
    : 'right'

// The panel that takes the room left: the first of `growing` shown
export const growingPanel = <P extends string>(
  model: LayoutModel<P>,
  config: LayoutConfig<P>,
): P | undefined => {
  const shown = shownPanels(model)
  return config.growing.find((panel) => shown.includes(panel))
}

// The order with a panel moved to the place of another: the others shift
export const movedTo = <P extends string>(
  order: P[],
  panel: P,
  target: P,
): P[] => {
  const to = order.indexOf(target)
  if (panel === target || to < 0) {
    return order
  }
  const rest = order.filter((each) => each !== panel)
  return [...rest.slice(0, to), panel, ...rest.slice(to)]
}

const saveCmd = <P extends string>(
  model: LayoutModel<P>,
  config: LayoutConfig<P>,
  store: Store,
): Cmd<LayoutMsg<P>> =>
  Task.attempt(
    Task.fromLambda(() =>
      store.write(config.storageKey, {
        order: model.order,
        hidden: model.hidden,
        widths: model.widths,
        locked: model.locked,
      }),
    ),
    // A layout that cannot be kept is only lost on the next visit
    (): LayoutMsg<P> => ({ _tag: 'DragEnd' }),
  )

// What a locked layout refuses: moving a panel and resizing one
const MOVES_OR_RESIZES: LayoutMsg<string>['_tag'][] = [
  'DragStart',
  'DragOver',
  'DropOn',
  'MoveBy',
  'ResizeStart',
]

export const layoutUpdate = <P extends string>(
  msg: LayoutMsg<P>,
  model: LayoutModel<P>,
  config: LayoutConfig<P>,
  store: Store,
): [LayoutModel<P>, Cmd<LayoutMsg<P>>] => {
  const save = (next: LayoutModel<P>) => saveCmd(next, config, store)
  const withOrder = (order: P[]): [LayoutModel<P>, Cmd<LayoutMsg<P>>] => {
    const next = { ...model, order, dragging: null }
    return [next, save(next)]
  }
  if (
    (model.locked || isFocused(model)) &&
    MOVES_OR_RESIZES.includes(msg._tag)
  ) {
    return [model, Cmd.none()]
  }
  switch (msg._tag) {
    case 'ToggleFocus':
      return [
        {
          ...model,
          focus: isFocused(model)
            ? { _tag: 'Unfocused' }
            : { _tag: 'Focused', floatingSides: [] },
          dragging: null,
          resizing: null,
        },
        Cmd.none(),
      ]
    case 'ToggleLock': {
      const next = {
        ...model,
        locked: !model.locked,
        dragging: null,
        resizing: null,
      }
      return [next, save(next)]
    }
    case 'TogglePanel': {
      // In focus the reader stays, and the others float over it, one per
      // side
      if (model.focus._tag === 'Focused') {
        if (msg.panel === config.content) {
          return [model, Cmd.none()]
        }
        const side = sideOf(model, config, msg.panel)
        const sides = model.focus.floatingSides
        return [
          {
            ...model,
            focus: {
              _tag: 'Focused',
              floatingSides: sides.includes(msg.panel)
                ? sides.filter((panel) => panel !== msg.panel)
                : [
                    ...sides.filter(
                      (panel) => sideOf(model, config, panel) !== side,
                    ),
                    msg.panel,
                  ],
            },
          },
          Cmd.none(),
        ]
      }
      const hidden = model.hidden.includes(msg.panel)
        ? model.hidden.filter((panel) => panel !== msg.panel)
        : [...model.hidden, msg.panel]
      // The last panel shown stays
      if (model.order.every((panel) => hidden.includes(panel))) {
        return [model, Cmd.none()]
      }
      const next = { ...model, hidden }
      return [next, save(next)]
    }
    case 'ToggleFloating': {
      if (model.floating.includes(msg.panel)) {
        return [
          {
            ...model,
            floating: model.floating.filter((panel) => panel !== msg.panel),
          },
          Cmd.none(),
        ]
      }
      // One floating panel per side
      const anchor = FLOATING_ANCHOR[msg.panel]
      return [
        {
          ...model,
          floating: [
            ...model.floating.filter(
              (panel) => FLOATING_ANCHOR[panel] !== anchor,
            ),
            msg.panel,
          ],
        },
        Cmd.none(),
      ]
    }
    case 'CloseTopFloating':
      return [
        model.floating.length > 0
          ? { ...model, floating: model.floating.slice(0, -1) }
          : model.focus._tag === 'Focused'
            ? {
                ...model,
                focus: {
                  _tag: 'Focused',
                  floatingSides: model.focus.floatingSides.slice(0, -1),
                },
              }
            : model,
        Cmd.none(),
      ]
    case 'CloseAllFloating':
      return [
        { ...model, floating: [], focus: withoutFloatingSides(model.focus) },
        Cmd.none(),
      ]
    case 'DragStart':
      return [
        { ...model, dragging: { panel: msg.panel, over: null } },
        Cmd.none(),
      ]
    case 'DragEnd':
      return [{ ...model, dragging: null }, Cmd.none()]
    case 'DragOver':
      return model.dragging === null || model.dragging.over === msg.panel
        ? [model, Cmd.none()]
        : [
            { ...model, dragging: { ...model.dragging, over: msg.panel } },
            Cmd.none(),
          ]
    case 'DropOn':
      return model.dragging === null
        ? [model, Cmd.none()]
        : withOrder(movedTo(model.order, model.dragging.panel, msg.panel))
    case 'MoveBy': {
      const target = model.order[model.order.indexOf(msg.panel) + msg.step]
      return target === undefined
        ? [model, Cmd.none()]
        : withOrder(movedTo(model.order, msg.panel, target))
    }
    case 'ResizeStart':
      return [
        {
          ...model,
          resizing: {
            panel: msg.panel,
            startX: msg.x,
            startWidth: model.widths[msg.panel],
            direction: msg.direction,
            pxPerRem: msg.pxPerRem,
          },
        },
        Cmd.none(),
      ]
    case 'ResizeMove': {
      const resizing = model.resizing
      if (resizing === null) {
        return [model, Cmd.none()]
      }
      const width =
        resizing.startWidth +
        (resizing.direction * (msg.x - resizing.startX)) / resizing.pxPerRem
      return [
        {
          ...model,
          widths: {
            ...model.widths,
            [resizing.panel]:
              Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)) * 4) /
              4,
          },
        },
        Cmd.none(),
      ]
    }
    case 'ResizeEnd': {
      if (model.resizing === null) {
        return [model, Cmd.none()]
      }
      const next = { ...model, resizing: null }
      return [next, save(next)]
    }
    case 'ShowOnPhone':
      return [{ ...model, phoneView: msg.panel }, Cmd.none()]
    case 'PhoneBack': {
      const index = config.panels.indexOf(model.phoneView)
      return [
        {
          ...model,
          phoneView: config.panels[Math.max(0, index - 1)] ?? model.phoneView,
        },
        Cmd.none(),
      ]
    }
  }
}
