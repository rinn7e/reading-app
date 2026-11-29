/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'
import { Cmd, Task } from 'tea-cup-fp'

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

export const NormalPanelCodec = t.union([
  t.literal('feeds'),
  t.literal('articles'),
  t.literal('content'),
])
export type NormalPanel = t.TypeOf<typeof NormalPanelCodec>

export type FloatingPanel = 'reading' | 'theme' | 'transfer'

export type Anchor = 'left' | 'middle' | 'right'

// Where each floating panel floats
export const FLOATING_ANCHOR: Record<FloatingPanel, Anchor> = {
  reading: 'middle',
  // The floating panels of the top bar drop from their icons, one at a time
  theme: 'right',
  transfer: 'right',
}

export const FLOATING_PANELS: FloatingPanel[] = ['reading', 'theme', 'transfer']

// The floating panels the top bar shows and hides; the others belong to a
// panel, which opens them from its header (the settings of the reader)
export const TOP_BAR_FLOATING: FloatingPanel[] = ['theme', 'transfer']

// The order of the panels on a phone, and their default order on a desktop
export const NORMAL_PANELS: NormalPanel[] = ['feeds', 'articles', 'content']

// The width of each normal panel, in rem; the one that takes the room left
// (`growingPanel`) does not use its own
const WidthsCodec = t.type({
  feeds: t.number,
  articles: t.number,
  content: t.number,
})
export type Widths = t.TypeOf<typeof WidthsCodec>

export const DEFAULT_WIDTHS: Widths = { feeds: 16, articles: 26, content: 40 }
export const MIN_WIDTH = 12
export const MAX_WIDTH = 48

// What the device keeps of a desktop layout; an older one has no widths
const StoredLayoutCodec = t.intersection([
  t.type({
    order: t.array(NormalPanelCodec),
    hidden: t.array(NormalPanelCodec),
  }),
  t.partial({ widths: WidthsCodec, locked: t.boolean }),
])
type StoredLayout = t.TypeOf<typeof StoredLayoutCodec>

const STORAGE_KEY = 'rss-reader:layout:v1'

// Whether the reader has the page to itself, and the other normal panels
// shown floating over it meanwhile, from their side; not kept
export type Focus =
  { _tag: 'Unfocused' } | { _tag: 'Focused'; floatingSides: NormalPanel[] }

// The panel being dragged, by its header or its icon in the top bar, to
// move it, and the panel it is over
export interface Dragging {
  panel: NormalPanel
  over: NormalPanel | null
}

export interface LayoutModel {
  // The normal panels from left to right, all of them, shown or not
  order: NormalPanel[]
  hidden: NormalPanel[]
  // The floating panels shown, the last shown on top
  floating: FloatingPanel[]
  widths: Widths
  // Whether the order and the widths are locked against changes
  locked: boolean
  focus: Focus
  dragging: Dragging | null
  // The divider being dragged, to resize a panel
  resizing: Resizing | null
  // The one panel a phone shows
  phoneView: NormalPanel
}

// A resize under way: the panel, its width and the pointer when it started,
// and whether moving right makes it wider (1) or narrower (-1)
export interface Resizing {
  panel: NormalPanel
  startX: number
  startWidth: number
  direction: 1 | -1
  pxPerRem: number
}

export type LayoutMsg =
  | { _tag: 'TogglePanel'; panel: NormalPanel }
  | { _tag: 'ToggleLock' }
  | { _tag: 'ToggleFocus' }
  | { _tag: 'ToggleFloating'; panel: FloatingPanel }
  // Escape: the floating panel on top closes
  | { _tag: 'CloseTopFloating' }
  // A click outside the floating panels closes them all
  | { _tag: 'CloseAllFloating' }
  | { _tag: 'DragStart'; panel: NormalPanel }
  | { _tag: 'DragEnd' }
  | { _tag: 'DragOver'; panel: NormalPanel }
  // The dragged panel takes the place of another
  | { _tag: 'DropOn'; panel: NormalPanel }
  // One place to the left or right, from the keyboard
  | { _tag: 'MoveBy'; panel: NormalPanel; step: -1 | 1 }
  // The divider between two panels grabbed, moved and let go
  | {
      _tag: 'ResizeStart'
      panel: NormalPanel
      direction: 1 | -1
      x: number
      pxPerRem: number
    }
  | { _tag: 'ResizeMove'; x: number }
  | { _tag: 'ResizeEnd' }
  | { _tag: 'ShowOnPhone'; panel: NormalPanel }
  | { _tag: 'PhoneBack' }

// A kept layout, if it names every panel once: one from an older build
// falls back to the default
export const decodeLayout = (raw: string | null): StoredLayout | null => {
  if (raw === null) {
    return null
  }
  try {
    const decoded = StoredLayoutCodec.decode(JSON.parse(raw))
    if (!isRight(decoded)) {
      return null
    }
    const { order, hidden } = decoded.right
    const complete =
      order.length === NORMAL_PANELS.length &&
      NORMAL_PANELS.every((panel) => order.includes(panel))
    const shown = order.filter((panel) => !hidden.includes(panel))
    const { widths, locked } = decoded.right
    return complete && shown.length > 0
      ? {
          order,
          hidden,
          ...(widths === undefined ? {} : { widths }),
          ...(locked === undefined ? {} : { locked }),
        }
      : null
  } catch {
    return null
  }
}

export const layoutWith = (stored: StoredLayout | null): LayoutModel => ({
  order: stored?.order ?? NORMAL_PANELS,
  hidden: stored?.hidden ?? [],
  widths: stored?.widths ?? DEFAULT_WIDTHS,
  locked: stored?.locked ?? false,
  focus: { _tag: 'Unfocused' },
  floating: [],
  dragging: null,
  resizing: null,
  phoneView: 'feeds',
})

export const initLayout = (): LayoutModel =>
  layoutWith(decodeLayout(localStorage.getItem(STORAGE_KEY)))

export const isFocused = (model: LayoutModel): boolean =>
  model.focus._tag === 'Focused'

// The normal panels floating over the reader, none out of focus
export const floatingSidesOf = (model: LayoutModel): NormalPanel[] => {
  switch (model.focus._tag) {
    case 'Unfocused':
      return []
    case 'Focused':
      return model.focus.floatingSides
  }
}

// The floating panels of focus closed, focus kept
const withoutFloatingSides = (focus: Focus): Focus => {
  switch (focus._tag) {
    case 'Unfocused':
      return focus
    case 'Focused':
      return { _tag: 'Focused', floatingSides: [] }
  }
}

export const shownPanels = (model: LayoutModel): NormalPanel[] =>
  model.order.filter((panel) => !model.hidden.includes(panel))

// The side of the reader a panel floats from in focus: the side it is on
export const sideOf = (
  model: LayoutModel,
  panel: NormalPanel,
): 'left' | 'right' =>
  model.order.indexOf(panel) < model.order.indexOf('content') ? 'left' : 'right'

// The panel that takes the room left: the content when it is shown, else
// the articles, else the feeds
export const growingPanel = (model: LayoutModel): NormalPanel | undefined => {
  const shown = shownPanels(model)
  return (['content', 'articles', 'feeds'] as const).find((panel) =>
    shown.includes(panel),
  )
}

// The order with a panel moved to the place of another: the others shift
export const movedTo = (
  order: NormalPanel[],
  panel: NormalPanel,
  target: NormalPanel,
): NormalPanel[] => {
  const to = order.indexOf(target)
  if (panel === target || to < 0) {
    return order
  }
  const rest = order.filter((each) => each !== panel)
  return [...rest.slice(0, to), panel, ...rest.slice(to)]
}

const saveCmd = (model: LayoutModel): Cmd<LayoutMsg> =>
  Task.attempt(
    Task.fromLambda(() =>
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          order: model.order,
          hidden: model.hidden,
          widths: model.widths,
          locked: model.locked,
        }),
      ),
    ),
    // A layout that cannot be kept is only lost on the next visit
    (): LayoutMsg => ({ _tag: 'DragEnd' }),
  )

const withOrder = (
  model: LayoutModel,
  order: NormalPanel[],
): [LayoutModel, Cmd<LayoutMsg>] => {
  const next = { ...model, order, dragging: null }
  return [next, saveCmd(next)]
}

// What a locked layout refuses: moving a panel and resizing one
const MOVES_OR_RESIZES: LayoutMsg['_tag'][] = [
  'DragStart',
  'DragOver',
  'DropOn',
  'MoveBy',
  'ResizeStart',
]

export const layoutUpdate = (
  msg: LayoutMsg,
  model: LayoutModel,
): [LayoutModel, Cmd<LayoutMsg>] => {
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
      return [next, saveCmd(next)]
    }
    case 'TogglePanel': {
      // In focus the reader stays, and the others float over it, one per
      // side
      if (model.focus._tag === 'Focused') {
        if (msg.panel === 'content') {
          return [model, Cmd.none()]
        }
        const side = sideOf(model, msg.panel)
        const sides = model.focus.floatingSides
        return [
          {
            ...model,
            // One floating panel of the top bar at a time
            floating: sides.includes(msg.panel)
              ? model.floating
              : model.floating.filter(
                  (panel) => !TOP_BAR_FLOATING.includes(panel),
                ),
            focus: {
              _tag: 'Focused',
              floatingSides: sides.includes(msg.panel)
                ? sides.filter((panel) => panel !== msg.panel)
                : [
                    ...sides.filter((panel) => sideOf(model, panel) !== side),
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
      return [next, saveCmd(next)]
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
          // A panel of the top bar takes the place of a panel floating in
          // focus
          focus: TOP_BAR_FLOATING.includes(msg.panel)
            ? withoutFloatingSides(model.focus)
            : model.focus,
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
        : withOrder(
            model,
            movedTo(model.order, model.dragging.panel, msg.panel),
          )
    case 'MoveBy': {
      const target = model.order[model.order.indexOf(msg.panel) + msg.step]
      return target === undefined
        ? [model, Cmd.none()]
        : withOrder(model, movedTo(model.order, msg.panel, target))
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
      return [next, saveCmd(next)]
    }
    case 'ShowOnPhone':
      return [{ ...model, phoneView: msg.panel }, Cmd.none()]
    case 'PhoneBack': {
      const index = NORMAL_PANELS.indexOf(model.phoneView)
      return [
        {
          ...model,
          phoneView: NORMAL_PANELS[Math.max(0, index - 1)] ?? 'feeds',
        },
        Cmd.none(),
      ]
    }
  }
}
