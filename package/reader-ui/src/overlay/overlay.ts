/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as Drawer from '@rinn7e/tea-cup-drawer'
import { EqAlways, performIO_ } from '@rinn7e/tea-cup-prelude'
import * as EqClass from 'fp-ts/Eq'
import * as O from 'fp-ts/Option'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { Cmd, Sub } from 'tea-cup-fp'

import { SURFACE_UI } from './look'

// An overlay: one thing shown over the page (a dialog, a page of a phone),
// a child TEA component over `@rinn7e/tea-cup-drawer`. Its config says how
// it shows on each kind of screen, a desktop and a phone, and the screen is
// chosen when it opens and kept until it closes, so a resize does not swap
// it midway (`ScreenChanged` moves one already shown to the surface of the
// other screen, at once). Its phases (opening, open, dragged, closing) are
// the phases of the drawer, in the model; a surface with no drawer shows
// and goes at once

// The window, as an overlay needs it: whether it is as narrow as a phone
// (the breakpoint of the layout), and whether the system asks for less
// motion, which an overlay opened then follows with no slide
export interface Screen {
  phone: boolean
  reducedMotion: boolean
}

export const ScreenEq: EqClass.Eq<Screen> = EqClass.struct<Screen>({
  phone: B.Eq,
  reducedMotion: B.Eq,
})

export const DESKTOP: Screen = { phone: false, reducedMotion: false }

// The width under which the layout shows one panel at a time, the `md`
// breakpoint of Tailwind (`max-md:`), so the model and the CSS agree
export const PHONE_QUERY = '(width < 48rem)'

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

// The screen of the window now, read when it starts and on a resize
export const readScreen = (): Screen =>
  typeof window.matchMedia === 'function'
    ? {
        phone: window.matchMedia(PHONE_QUERY).matches,
        reducedMotion: window.matchMedia(REDUCED_MOTION_QUERY).matches,
      }
    : DESKTOP

// Made once: the subscriptions are built again after every message
const SCREEN_QUERIES: MediaQueryList[] =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? [PHONE_QUERY, REDUCED_MOTION_QUERY].map((query) =>
        window.matchMedia(query),
      )
    : []

// Sends the screen each time the window crosses the breakpoint, or the
// system asks for more or less motion
class ScreenSub<Msg> extends Sub<Msg> {
  constructor(private readonly toMsg: (screen: Screen) => Msg) {
    super()
  }

  private readonly onChange = () => this.dispatch(this.toMsg(readScreen()))

  protected onInit(): void {
    for (const query of SCREEN_QUERIES) {
      query.addEventListener('change', this.onChange)
    }
  }

  protected onRelease(): void {
    for (const query of SCREEN_QUERIES) {
      query.removeEventListener('change', this.onChange)
    }
  }
}

export const screenChanges = <Msg>(toMsg: (screen: Screen) => Msg): Sub<Msg> =>
  new ScreenSub(toMsg)

export type Device = 'desktop' | 'phone'

const deviceOf = (screen: Screen): Device =>
  screen.phone ? 'phone' : 'desktop'

// How an overlay shows:
// - `Dialog`: centred over the page, shown and gone at once;
// - `BottomSheet`: a drawer from the bottom, with a handle, swiped down to
//   close;
// - `SidePage`: a page from the right that takes the screen, as a native
//   app pushes one, swiped to the right to go back;
// - `InPlace`: in the layout of the owner, which draws it itself; nothing
//   slides
export type Surface = 'Dialog' | 'BottomSheet' | 'SidePage' | 'InPlace'

export interface OverlayConfig<Item> {
  // Unique among the overlays shown (the ids of the drawer)
  id: string
  // Who the payload is: a message from a payload replaced or closed since
  // carries another key, and is dropped
  key: (item: Item) => string
  aria: Drawer.AriaConfig
  desktop: Surface
  phone: Surface
  // Where a page from the right is dragged back from: anywhere on it
  // (`null`), or within this many px of its left edge, as the back swipe of
  // iOS, so a swipe elsewhere is left to its content (the pages of a book)
  dragEdge: number | null
}

// What is shown, on which device: a drawer holds its payload and its
// phases, a surface with no drawer only its payload. Never a drawer that
// is gone: once it has slid away the overlay is `Closed` again
export type Shown<Item> =
  | {
      _tag: 'Drawer'
      device: Device
      surface: 'BottomSheet' | 'SidePage'
      drawer: Drawer.Model<Item>
    }
  | { _tag: 'Fixed'; device: Device; surface: 'Dialog' | 'InPlace'; item: Item }

export interface OverlayModel<Item> {
  config: OverlayConfig<Item>
  shown: { _tag: 'Closed' } | Shown<Item>
  // The count of the last drawer, carried to the next one, so a late timer
  // of a drawer gone never matches a new one
  seq: number
}

export type OverlayMsg<Item, ItemMsg = never> =
  // `skipAnimation`: shown open at once (a page restored on start); one
  // already on screen moves as usual
  | { _tag: 'Open'; item: Item; screen: Screen; skipAnimation: boolean }
  | { _tag: 'Close' }
  // The window crossed the breakpoint
  | { _tag: 'ScreenChanged'; screen: Screen }
  // From the content, with the key of its payload: the owner runs it
  // (`contentMsgOf`), the overlay leaves it alone
  | { _tag: 'ContentMsg'; key: string; msg: ItemMsg }
  | { _tag: 'DrawerMsg'; msg: Drawer.Msg<Item, ItemMsg> }

export const initOverlay = <Item>(
  config: OverlayConfig<Item>,
): OverlayModel<Item> => ({ config, shown: { _tag: 'Closed' }, seq: 0 })

// The snap of a swipe of a page, as iOS does: with it on, a finger must
// travel `SNAP_SLOP_PX` before the page moves, then the page jumps to the
// finger and follows it; with it off, the slop of the drawer (10 px)
export const SNAP_SWIPE = true
export const SNAP_SLOP_PX = 30

// The strip at the left edge of a page from the right that drags it back
// when the page keeps the rest of its swipes for itself (`dragEdge`)
export const BACK_EDGE_PX = 30

// The drawer of a surface, with the defaults of the drawer (the distance
// and the speed of a swipe that closes it, its curve and its duration): a
// page from the right is dragged from anywhere on it at up to 50 degrees
// from its axis, so a vertical scroll stays a scroll; with less motion
// asked for, it moves at once (its phases still run, settled by the timer
// of the drawer). Each one locks the scroll of the body while it shows,
// the drawer counting the locks, so a sheet over a page gives back only its
// own
export const drawerConfigOf = <Item>(
  config: OverlayConfig<Item>,
  surface: 'BottomSheet' | 'SidePage',
  screen: Screen,
): Drawer.Config<Item> => {
  const base = Drawer.defaultConfig(
    config.id,
    config.key,
    config.aria,
    SURFACE_UI[surface],
  )
  const durationMs = screen.reducedMotion ? 0 : base.durationMs
  switch (surface) {
    case 'BottomSheet':
      return { ...base, durationMs }
    case 'SidePage':
      return {
        ...base,
        dragEdge: config.dragEdge,
        durationMs,
        direction: 'right',
        dragAngle: 50,
        dragThreshold: SNAP_SWIPE
          ? { ...base.dragThreshold, touch: SNAP_SLOP_PX }
          : base.dragThreshold,
      }
  }
}

// The payload shown, while it shows or slides away
export const itemOf = <Item>(model: OverlayModel<Item>): Item | null => {
  const shown = model.shown
  switch (shown._tag) {
    case 'Closed':
      return null
    case 'Fixed':
      return shown.item
    case 'Drawer':
      return O.toNullable(Drawer.getInternal(shown.drawer))
  }
}

// Whether it is open or opening: not while it slides away. A step that
// leaves it closed when it was open is the user closing it (a swipe, a tap
// outside a sheet)
export const isOverlayOpen = <Item>(model: OverlayModel<Item>): boolean => {
  const shown = model.shown
  switch (shown._tag) {
    case 'Closed':
      return false
    case 'Fixed':
      return true
    case 'Drawer':
      return Drawer.isOpen(shown.drawer.animate)
  }
}

// The payload while it is open, none once it closes
export const openItemOf = <Item>(model: OverlayModel<Item>): Item | null =>
  isOverlayOpen(model) ? itemOf(model) : null

export const isOverlayClosed = <Item>(model: OverlayModel<Item>): boolean =>
  model.shown._tag === 'Closed'

// The surface it shows on, none when closed
export const surfaceOf = <Item>(model: OverlayModel<Item>): Surface | null =>
  model.shown._tag === 'Closed' ? null : model.shown.surface

// A message of the content, from a surface with a drawer or without
export const contentMsgOf = <Item, ItemMsg>(
  msg: OverlayMsg<Item, ItemMsg>,
): { key: string; msg: ItemMsg } | null => {
  switch (msg._tag) {
    case 'ContentMsg':
      return { key: msg.key, msg: msg.msg }
    case 'DrawerMsg':
      return msg.msg._tag === 'ContentMsg'
        ? { key: msg.msg.key, msg: msg.msg.msg }
        : null
    case 'Open':
    case 'Close':
    case 'ScreenChanged':
      return null
  }
}

type Step<Item, ItemMsg> = [OverlayModel<Item>, Cmd<OverlayMsg<Item, ItemMsg>>]

// The element of a payload that takes the focus when it shows (the field of
// the search, of a form), marked `data-autofocus`. A dialog takes it with
// `autoFocus`; a modal drawer moves the focus to its sheet once it is drawn
// (`MountFrame`, `FocusFrame`), so the overlay hands it on to the field
// right after
export const AUTOFOCUS = 'data-autofocus'

const focusMarkedCmd = (id: string) =>
  performIO_(() => {
    document
      .getElementById(Drawer.contentDomId(id))
      ?.querySelector<HTMLElement>(`[${AUTOFOCUS}]`)
      ?.focus({ preventScroll: true })
  })

// A drawer message run on the drawer shown: once the drawer is gone, the
// overlay is closed (its closing commands still run)
const drawerStep = <Item, ItemMsg>(
  model: OverlayModel<Item>,
  shown: Extract<Shown<Item>, { _tag: 'Drawer' }>,
  msg: Drawer.Msg<Item, ItemMsg>,
): Step<Item, ItemMsg> => {
  const [drawer, drawerCmd] = Drawer.update(msg, shown.drawer)
  const cmd =
    msg._tag === 'MountFrame' || msg._tag === 'FocusFrame'
      ? Cmd.batch([drawerCmd, focusMarkedCmd(drawer.config.id)])
      : drawerCmd
  return [
    {
      ...model,
      shown:
        drawer.animate._tag === 'Invisible'
          ? { _tag: 'Closed' }
          : { ...shown, drawer },
      seq: drawer.seq,
    },
    cmd.map((drawerMsg): OverlayMsg<Item, ItemMsg> => ({
      _tag: 'DrawerMsg',
      msg: drawerMsg,
    })),
  ]
}

// Shows a payload on the surface the screen calls for
const showOn = <Item, ItemMsg>(
  model: OverlayModel<Item>,
  item: Item,
  screen: Screen,
  skipAnimation: boolean,
): Step<Item, ItemMsg> => {
  const device = deviceOf(screen)
  const surface = model.config[device]
  switch (surface) {
    case 'Dialog':
    case 'InPlace':
      return [
        { ...model, shown: { _tag: 'Fixed', device, surface, item } },
        Cmd.none(),
      ]
    case 'BottomSheet':
    case 'SidePage':
      return drawerStep<Item, ItemMsg>(
        model,
        {
          _tag: 'Drawer',
          device,
          surface,
          drawer: {
            ...Drawer.defaultModel(
              drawerConfigOf(model.config, surface, screen),
            ),
            seq: model.seq,
          },
        },
        skipAnimation
          ? { _tag: 'Open', internal: item, skipAnimation: true }
          : { _tag: 'Open', internal: item },
      )
  }
}

const open = <Item, ItemMsg>(
  model: OverlayModel<Item>,
  item: Item,
  screen: Screen,
  skipAnimation: boolean,
): Step<Item, ItemMsg> => {
  const shown = model.shown
  switch (shown._tag) {
    case 'Closed':
      return showOn(model, item, screen, skipAnimation)
    case 'Fixed':
      // The new payload where it is
      return [{ ...model, shown: { ...shown, item } }, Cmd.none()]
    case 'Drawer': {
      // Opened again while it slides away: it comes back from where it is,
      // with no new frame, so the overlay hands the focus to its field
      // here. One open already only takes its new payload, the focus where
      // the user left it
      const [opened, cmd] = drawerStep<Item, ItemMsg>(model, shown, {
        _tag: 'Open',
        internal: item,
      })
      return Drawer.isOpen(shown.drawer.animate)
        ? [opened, cmd]
        : [
            opened,
            Cmd.batch([
              cmd,
              focusMarkedCmd(shown.drawer.config.id).map(
                (msg): OverlayMsg<Item, ItemMsg> => ({
                  _tag: 'DrawerMsg',
                  msg,
                }),
              ),
            ]),
          ]
    }
  }
}

const close = <Item, ItemMsg>(
  model: OverlayModel<Item>,
): Step<Item, ItemMsg> => {
  const shown = model.shown
  switch (shown._tag) {
    case 'Closed':
      return [model, Cmd.none()]
    case 'Fixed':
      return [{ ...model, shown: { _tag: 'Closed' } }, Cmd.none()]
    case 'Drawer':
      return drawerStep(model, shown, { _tag: 'Close' })
  }
}

// The window crossed the breakpoint: what shows moves to the surface of the
// other screen at once, with its payload; a drawer sliding away is gone
const moveToScreen = <Item, ItemMsg>(
  model: OverlayModel<Item>,
  screen: Screen,
): Step<Item, ItemMsg> => {
  const shown = model.shown
  if (shown._tag === 'Closed' || shown.device === deviceOf(screen)) {
    return [model, Cmd.none()]
  }
  switch (shown._tag) {
    case 'Fixed':
      return showOn(
        { ...model, shown: { _tag: 'Closed' } },
        shown.item,
        screen,
        true,
      )
    case 'Drawer': {
      const item = Drawer.getInternal(shown.drawer)
      if (!Drawer.isOpen(shown.drawer.animate) || O.isNone(item)) {
        return drawerStep(model, shown, { _tag: 'TransitionEnd' })
      }
      return showOn(
        { ...model, shown: { _tag: 'Closed' } },
        item.value,
        screen,
        true,
      )
    }
  }
}

export const overlayUpdate = <Item, ItemMsg>(
  msg: OverlayMsg<Item, ItemMsg>,
  model: OverlayModel<Item>,
): Step<Item, ItemMsg> => {
  switch (msg._tag) {
    case 'Open':
      return open(model, msg.item, msg.screen, msg.skipAnimation)
    case 'Close':
      return close(model)
    case 'ScreenChanged':
      return moveToScreen(model, msg.screen)
    case 'ContentMsg':
      return [model, Cmd.none()]
    case 'DrawerMsg':
      return model.shown._tag === 'Drawer'
        ? drawerStep(model, model.shown, msg.msg)
        : // From a drawer gone since
          [model, Cmd.none()]
  }
}

// A drawer follows a drag of its own
export const overlaySubscriptions = <Item, ItemMsg>(
  model: OverlayModel<Item>,
): Sub<OverlayMsg<Item, ItemMsg>> =>
  model.shown._tag === 'Drawer'
    ? Drawer.subscriptions(model.shown.drawer).map(
        (msg): OverlayMsg<Item, ItemMsg> => ({ _tag: 'DrawerMsg', msg }),
      )
    : Sub.none()

const DeviceEq: EqClass.Eq<Device> = S.Eq

const getShownEq = <Item>(
  itemEq: EqClass.Eq<Item>,
): EqClass.Eq<OverlayModel<Item>['shown']> => {
  const drawerEq = Drawer.getModelEq(itemEq)
  return EqClass.fromEquals((x, y) => {
    switch (x._tag) {
      case 'Closed':
        return y._tag === 'Closed'
      case 'Fixed':
        return (
          y._tag === 'Fixed' &&
          DeviceEq.equals(x.device, y.device) &&
          S.Eq.equals(x.surface, y.surface) &&
          itemEq.equals(x.item, y.item)
        )
      case 'Drawer':
        return (
          y._tag === 'Drawer' &&
          DeviceEq.equals(x.device, y.device) &&
          S.Eq.equals(x.surface, y.surface) &&
          drawerEq.equals(x.drawer, y.drawer)
        )
    }
  })
}

// The config never changes while the overlay lives
export const getOverlayModelEq = <Item>(
  itemEq: EqClass.Eq<Item>,
): EqClass.Eq<OverlayModel<Item>> =>
  EqClass.struct<OverlayModel<Item>>({
    config: EqAlways,
    shown: getShownEq(itemEq),
    seq: N.Eq,
  })
