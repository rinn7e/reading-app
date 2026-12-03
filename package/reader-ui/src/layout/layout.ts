/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq, UndefinableEq } from '@rinn7e/tea-cup-prelude'
import * as A from 'fp-ts/Array'
import { isRight } from 'fp-ts/Either'
import * as EqClass from 'fp-ts/Eq'
import * as O from 'fp-ts/Option'
import * as RA from 'fp-ts/ReadonlyArray'
import * as R from 'fp-ts/Record'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import * as t from 'io-ts'
import { Cmd, Sub, Task } from 'tea-cup-fp'

import {
  DESKTOP,
  type OverlayConfig,
  type OverlayModel,
  type OverlayMsg,
  type Screen,
  ScreenEq,
  type Surface,
  initOverlay,
  isOverlayClosed,
  isOverlayOpen,
  overlaySubscriptions,
  overlayUpdate,
  surfaceOf,
} from '../overlay/overlay'
import { type Store } from '../store'

// The layout of the page, a child TEA component. The page is made of
// panels:
// - Normal panels fill the page side by side (feeds, articles, content).
//   On a desktop the user shows, hides and reorders them from the top bar,
//   and the layout is kept on this device, and in the box of the sync key
//   in the entry of this device (`reader-ui/sync/settings`).
// - Floating panels float over the page, anchored left, in the middle or
//   right, shown and hidden from the top bar (the theme, import and
//   export), or from
//   the header of the panel they belong to (the settings of the reader).
// A short task of a panel (adding a feed) is a dialog instead, opened from
// the panel.
// On a phone the layout is fixed: one normal panel at a time, from the
// feeds to the articles to the content. Each panel after the first is a
// page over the one before (`pages`), and a floating panel a page over
// them: an overlay (`reader-ui/overlay`) that slides in from the right and
// is swiped back (`SidePage`, the ebook reader), or takes the place of the
// one before (`InPlace`, the RSS reader), as `phonePage` of the app says. On
// a desktop the pages are in place, and only say which panel a phone would
// show, so a window made narrow shows it at once.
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
  // How a page of a phone shows: sliding in over the one before
  // (`SidePage`), or in its place (`InPlace`)
  phonePage: Surface
  // How a floating panel shows on a phone: a page as `phonePage` says, or
  // a sheet from the bottom over the page (`BottomSheet`), which is not a
  // page of the phone, so it adds none to its depth (`phoneDepthOf`)
  phoneFloating: Surface
  // The pages of a phone dragged back only from their left edge (this many
  // px), as they keep the other swipes for themselves (the reader, which
  // turns its pages); every other page is dragged back from anywhere
  phoneDragEdge: Partial<Record<P, number>>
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

// A page of a phone over the first panel, a normal panel or a floating
// one, named by its panel, which is also its payload. Once opened it stays,
// closed or not, so the count of its drawer goes on from one opening to the
// next, and a late timer of the last one never matches a new one
export interface Page<N extends string> {
  name: N
  overlay: OverlayModel<N>
}

// The id of the title of a page, which names its overlay
export const pageTitleId = (name: string): string => `page-title-${name}`

const pageConfig = <N extends string>(
  name: N,
  phone: Surface,
  dragEdge: number | null,
): OverlayConfig<N> => ({
  id: `page-${name}`,
  key: (page) => page,
  aria: {
    label: { _tag: 'ElementId', id: pageTitleId(name) },
    describedBy: O.none,
  },
  desktop: 'InPlace',
  phone,
  dragEdge,
})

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
  // The floating panels shown, the last shown on top: in place over the
  // panels on a desktop (the panel they belong to draws them), a page on a
  // phone
  floating: Page<FloatingPanel>[]
  widths: Record<P, number>
  // Whether the order and the widths are locked against changes
  locked: boolean
  focus: Focus<P>
  dragging: Dragging<P> | null
  // The divider being dragged, to resize a panel
  resizing: Resizing<P> | null
  // The panels a phone shows over the first, in the order it goes through
  // them (`LayoutConfig.panels`): the last one open is on top
  pages: Page<P>[]
  // The window, which the pages open for
  screen: Screen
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
  // The panel a phone shows under the pages that slide over it, which the
  // top bar names
  phoneView: P
}

export const topBarStateOf = <P extends string>(
  model: LayoutModel<P>,
  config: LayoutConfig<P>,
): TopBarState<P> => ({
  order: model.order,
  hidden: model.hidden,
  locked: model.locked,
  focus: model.focus,
  dragging: model.dragging?.panel ?? null,
  phoneView: phoneInPlaceOf(model, config),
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
  phonePage: S.Eq,
  phoneFloating: S.Eq,
  phoneDragEdge: R.getEq(UndefinableEq(N.Eq)),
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
  // `instant`: shown at once (the place of the URL on start)
  | { _tag: 'ToggleFloating'; panel: FloatingPanel; instant?: true }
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
  // The pages of a phone up to this panel open, the others closed; on a
  // phone the floating ones too. `instant`: shown at once (the place of the
  // URL on start)
  | { _tag: 'ShowOnPhone'; panel: P; instant?: true }
  // The page on top closes: the back button of a phone
  | { _tag: 'PhoneBack' }
  | { _tag: 'PageMsg'; name: P; msg: OverlayMsg<P> }
  | { _tag: 'FloatingMsg'; name: FloatingPanel; msg: OverlayMsg<FloatingPanel> }
  // The window crossed the breakpoint, or asked for less motion: what is
  // shown moves to the surface of that screen at once
  | { _tag: 'ScreenChanged'; screen: Screen }
  // The layout of another device of the sync key, as it keeps it
  // (`StoredLayout`), taken by "Set up like" (`reader-ui/sync/settings`);
  // one this release cannot read leaves the layout as it is
  | { _tag: 'Restore'; layout: unknown }
  // Another tab stored this layout: shown here, not written again
  | { _tag: 'Followed'; layout: unknown }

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
  screen: Screen = DESKTOP,
): LayoutModel<P> => ({
  order: stored?.order ?? [...config.defaultOrder],
  hidden: stored?.hidden ?? [],
  widths: stored?.widths ?? config.defaultWidths,
  locked: stored?.locked ?? false,
  focus: { _tag: 'Unfocused' },
  floating: [],
  dragging: null,
  resizing: null,
  pages: [],
  screen,
})

export const initLayout = <P extends string>(
  config: LayoutConfig<P>,
  store: Store,
  screen: Screen,
): LayoutModel<P> =>
  layoutWith(
    decodeLayout(store.read(config.storageKey), config),
    config,
    screen,
  )

// The floating panels open, the last on top: not one sliding away
export const openFloatingOf = <P extends string>(
  model: Pick<LayoutModel<P>, 'floating'>,
): FloatingPanel[] =>
  model.floating
    .filter((page) => isOverlayOpen(page.overlay))
    .map((page) => page.name)

export const isFloatingOpen = <P extends string>(
  model: Pick<LayoutModel<P>, 'floating'>,
  panel: FloatingPanel,
): boolean => openFloatingOf(model).includes(panel)

// How a floating panel shows: in place (a card of the panel it belongs
// to), or as a page of a phone; none when it does not show
export const floatingSurfaceOf = <P extends string>(
  model: Pick<LayoutModel<P>, 'floating'>,
  panel: FloatingPanel,
): Surface | null => {
  const page = model.floating.find((each) => each.name === panel)
  return page === undefined ? null : surfaceOf(page.overlay)
}

// The panel a phone starts on: every app has one
const firstPanel = <P extends string>(config: LayoutConfig<P>): P =>
  config.panels[0] as P

// The pages of a phone open, in order: not one sliding away
export const openPagesOf = <P extends string>(model: LayoutModel<P>): P[] =>
  model.pages
    .filter((page) => isOverlayOpen(page.overlay))
    .map((page) => page.name)

// The panel a phone shows on top
export const phonePanelOf = <P extends string>(
  model: LayoutModel<P>,
  config: LayoutConfig<P>,
): P => openPagesOf(model).at(-1) ?? firstPanel(config)

// The panel a phone shows in the layout, under the pages that slide over
// it: the last page in place, else the first panel
export const phoneInPlaceOf = <P extends string>(
  model: LayoutModel<P>,
  config: LayoutConfig<P>,
): P =>
  model.pages
    .filter(
      (page) =>
        isOverlayOpen(page.overlay) && surfaceOf(page.overlay) === 'InPlace',
    )
    .map((page) => page.name)
    .at(-1) ?? firstPanel(config)

const sliding = <N extends string>(pages: Page<N>[]): Page<N>[] =>
  pages.filter((page) => {
    const surface = surfaceOf(page.overlay)
    return surface === 'SidePage' || surface === 'BottomSheet'
  })

// The pages of normal panels drawn over the layout, sliding in, open or
// sliding away
export const slidingPagesOf = <P extends string>(
  model: LayoutModel<P>,
): Page<P>[] => sliding(model.pages)

// The pages of floating panels drawn over the layout
export const slidingFloatingOf = <P extends string>(
  model: LayoutModel<P>,
): Page<FloatingPanel>[] => sliding(model.floating)

// Whether the page of a panel shows at all, open or sliding away
export const isPageShown = <P extends string>(
  model: LayoutModel<P>,
  panel: P,
): boolean =>
  model.pages.some(
    (page) => page.name === panel && !isOverlayClosed(page.overlay),
  )

// How many pages a phone shows over the first panel, the floating ones
// shown as pages too, not as a sheet: back goes down one
export const phoneDepthOf = <P extends string>(model: LayoutModel<P>): number =>
  openPagesOf(model).length +
  openFloatingOf(model).filter(
    (panel) => floatingSurfaceOf(model, panel) !== 'BottomSheet',
  ).length

export const screenOf = <P extends string>(model: LayoutModel<P>): Screen =>
  model.screen

// A page given a message, made the first time it opens, in the order
// `rank` gives
const pageStep = <N extends string>(
  pages: Page<N>[],
  name: N,
  msg: OverlayMsg<N>,
  phone: Surface,
  rank: (name: N) => number,
  dragEdge: number | null = null,
): [Page<N>[], Cmd<OverlayMsg<N>>] => {
  const page = pages.find((each) => each.name === name) ?? {
    name,
    overlay: initOverlay(pageConfig(name, phone, dragEdge)),
  }
  const [overlay, cmd] = overlayUpdate<N, never>(msg, page.overlay)
  return [
    [...pages.filter((each) => each.name !== name), { name, overlay }].sort(
      (x, y) => rank(x.name) - rank(y.name),
    ),
    cmd,
  ]
}

// Floating panels keep the order they were shown in, the one opened last
// on top
const floatingRank =
  <P extends string>(model: LayoutModel<P>, opened: FloatingPanel | null) =>
  (name: FloatingPanel): number => {
    const at = model.floating.findIndex((page) => page.name === name)
    return name === opened || at < 0 ? model.floating.length : at
  }

type LayoutStep<P extends string> = [LayoutModel<P>, Cmd<LayoutMsg<P>>]

const withPage = <P extends string>(
  [model, cmd]: LayoutStep<P>,
  config: LayoutConfig<P>,
  name: P,
  msg: OverlayMsg<P>,
): LayoutStep<P> => {
  const [pages, pageCmd] = pageStep(
    model.pages,
    name,
    msg,
    config.phonePage,
    (panel) => config.panels.indexOf(panel),
    config.phoneDragEdge[name] ?? null,
  )
  return [
    { ...model, pages },
    Cmd.batch([
      cmd,
      pageCmd.map((sub): LayoutMsg<P> => ({ _tag: 'PageMsg', name, msg: sub })),
    ]),
  ]
}

const withFloating = <P extends string>(
  [model, cmd]: LayoutStep<P>,
  config: LayoutConfig<P>,
  name: FloatingPanel,
  msg: OverlayMsg<FloatingPanel>,
): LayoutStep<P> => {
  const [floating, floatingCmd] = pageStep(
    model.floating,
    name,
    msg,
    config.phoneFloating,
    floatingRank(model, msg._tag === 'Open' ? name : null),
  )
  return [
    { ...model, floating },
    Cmd.batch([
      cmd,
      floatingCmd.map((sub): LayoutMsg<P> => ({
        _tag: 'FloatingMsg',
        name,
        msg: sub,
      })),
    ]),
  ]
}

const openMsg = <N extends string>(
  name: N,
  screen: Screen,
  instant: boolean,
): OverlayMsg<N> => ({
  _tag: 'Open',
  item: name,
  screen,
  skipAnimation: instant,
})

const CLOSE = { _tag: 'Close' } as const

// Every floating panel closes
const closeFloating = <P extends string>(
  step: LayoutStep<P>,
  config: LayoutConfig<P>,
  names: FloatingPanel[],
): LayoutStep<P> =>
  names.reduce<LayoutStep<P>>(
    (acc, name) => withFloating(acc, config, name, CLOSE),
    step,
  )

// The pages up to `panel` open, the others closed, and on a phone whose
// pages slide the floating ones closed with them (they are pages over
// them); a card drawn in place stays, as before
const showOnPhone = <P extends string>(
  model: LayoutModel<P>,
  config: LayoutConfig<P>,
  panel: P,
  instant: boolean,
): LayoutStep<P> => {
  const upTo = config.panels.indexOf(panel)
  const open = openPagesOf(model)
  const moved = config.panels.slice(1).reduce<LayoutStep<P>>(
    (step, name) => {
      const wanted = config.panels.indexOf(name) <= upTo
      return wanted === open.includes(name)
        ? step
        : withPage(
            step,
            config,
            name,
            wanted ? openMsg(name, model.screen, instant) : CLOSE,
          )
    },
    [model, Cmd.none()],
  )
  // Pages that slide close the floating panels over them, and so does any
  // move under a sheet, which belongs to the page it was opened on
  return model.screen.phone &&
    (config.phonePage === 'SidePage' || config.phoneFloating === 'BottomSheet')
    ? closeFloating(moved, config, openFloatingOf(model))
    : moved
}

// The page on top closes: a floating one first
const phoneBack = <P extends string>(
  model: LayoutModel<P>,
  config: LayoutConfig<P>,
): LayoutStep<P> => {
  const floating = openFloatingOf(model).at(-1)
  if (floating !== undefined) {
    return withFloating([model, Cmd.none()], config, floating, CLOSE)
  }
  const page = openPagesOf(model).at(-1)
  return page === undefined
    ? [model, Cmd.none()]
    : withPage([model, Cmd.none()], config, page, CLOSE)
}

// What is shown moves to the surfaces of the new screen
const screenChanged = <P extends string>(
  model: LayoutModel<P>,
  config: LayoutConfig<P>,
  screen: Screen,
): LayoutStep<P> => {
  if (ScreenEq.equals(model.screen, screen)) {
    return [model, Cmd.none()]
  }
  const msg = { _tag: 'ScreenChanged', screen } as const
  const start: LayoutStep<P> = [{ ...model, screen }, Cmd.none()]
  const paged = model.pages.reduce<LayoutStep<P>>(
    (step, page) => withPage(step, config, page.name, msg),
    start,
  )
  return model.floating.reduce<LayoutStep<P>>(
    (step, page) => withFloating(step, config, page.name, msg),
    paged,
  )
}

// The drawers of the pages follow a drag of their own
export const layoutSubscriptions = <P extends string>(
  model: LayoutModel<P>,
): Sub<LayoutMsg<P>> =>
  Sub.batch([
    ...model.pages.map((page) =>
      overlaySubscriptions<P, never>(page.overlay).map((msg): LayoutMsg<P> => ({
        _tag: 'PageMsg',
        name: page.name,
        msg,
      })),
    ),
    ...model.floating.map((page) =>
      overlaySubscriptions<FloatingPanel, never>(page.overlay).map(
        (msg): LayoutMsg<P> => ({ _tag: 'FloatingMsg', name: page.name, msg }),
      ),
    ),
  ])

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

// What the device keeps of a layout, also what the box of the sync key
// carries for this device
export const storedLayoutOf = <P extends string>(
  model: LayoutModel<P>,
): StoredLayout<P> => ({
  order: model.order,
  hidden: model.hidden,
  widths: model.widths,
  locked: model.locked,
})

// Whether a step changed the layout this device keeps: not while a panel
// is being resized, only once it is let go
export const layoutSaved = <P extends string>(
  before: LayoutModel<P>,
  after: LayoutModel<P>,
): boolean =>
  after.resizing === null &&
  (before.resizing !== null ||
    JSON.stringify(storedLayoutOf(before)) !==
      JSON.stringify(storedLayoutOf(after)))

const saveCmd = <P extends string>(
  model: LayoutModel<P>,
  config: LayoutConfig<P>,
  store: Store,
): Cmd<LayoutMsg<P>> =>
  Task.attempt(
    Task.fromLambda(() =>
      store.write(config.storageKey, storedLayoutOf(model)),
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
      const shown = openFloatingOf(model)
      if (shown.includes(msg.panel)) {
        return withFloating([model, Cmd.none()], config, msg.panel, CLOSE)
      }
      // One floating panel per side, the one shown last on top
      const anchor = FLOATING_ANCHOR[msg.panel]
      const others = closeFloating(
        [model, Cmd.none()],
        config,
        shown.filter((panel) => FLOATING_ANCHOR[panel] === anchor),
      )
      return withFloating(
        others,
        config,
        msg.panel,
        openMsg(msg.panel, model.screen, msg.instant === true),
      )
    }
    case 'CloseTopFloating': {
      const top = openFloatingOf(model).at(-1)
      if (top !== undefined) {
        return withFloating([model, Cmd.none()], config, top, CLOSE)
      }
      return [
        model.focus._tag === 'Focused'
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
    }
    case 'CloseAllFloating': {
      const [closed, cmd] = closeFloating(
        [model, Cmd.none()],
        config,
        openFloatingOf(model),
      )
      return [{ ...closed, focus: withoutFloatingSides(closed.focus) }, cmd]
    }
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
      return showOnPhone(model, config, msg.panel, msg.instant === true)
    case 'PhoneBack':
      return phoneBack(model, config)
    case 'PageMsg':
      return withPage([model, Cmd.none()], config, msg.name, msg.msg)
    case 'FloatingMsg':
      return withFloating([model, Cmd.none()], config, msg.name, msg.msg)
    case 'ScreenChanged':
      return screenChanged(model, config, msg.screen)
    case 'Restore':
    case 'Followed': {
      const stored = decodeLayout(JSON.stringify(msg.layout), config)
      if (stored === null) {
        return [model, Cmd.none()]
      }
      const next = {
        ...model,
        order: stored.order,
        hidden: stored.hidden,
        widths: stored.widths ?? model.widths,
        locked: stored.locked ?? false,
        // A panel floats from its side in the order before: none floats
        focus: isFocused(model)
          ? { _tag: 'Focused' as const, floatingSides: [] }
          : model.focus,
        dragging: null,
        resizing: null,
      }
      return [next, msg._tag === 'Restore' ? save(next) : Cmd.none()]
    }
  }
}
