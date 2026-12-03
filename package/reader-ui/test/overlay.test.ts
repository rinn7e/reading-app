/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type Press, contentDomId } from '@rinn7e/tea-cup-drawer'
import * as O from 'fp-ts/Option'
import { describe, expect, it } from 'vitest'

import {
  AUTOFOCUS,
  type OverlayConfig,
  type OverlayModel,
  type OverlayMsg,
  type Screen,
  contentMsgOf,
  drawerConfigOf,
  getOverlayModelEq,
  initOverlay,
  isOverlayClosed,
  isOverlayOpen,
  itemOf,
  openItemOf,
  overlayUpdate,
  surfaceOf,
} from '../src/overlay/overlay'

const DESKTOP: Screen = { phone: false, reducedMotion: false }
const PHONE: Screen = { phone: true, reducedMotion: false }
const CALM_PHONE: Screen = { phone: true, reducedMotion: true }

// A page: in place on a desktop, from the right on a phone
const PAGE: OverlayConfig<string> = {
  id: 'page',
  key: (item) => item,
  aria: { label: { _tag: 'Text', value: 'Page' }, describedBy: O.none },
  desktop: 'InPlace',
  phone: 'SidePage',
  dragEdge: null,
}

// A dialog: centred on a desktop, a sheet on a phone
const DIALOG: OverlayConfig<string> = {
  ...PAGE,
  id: 'dialog',
  desktop: 'Dialog',
  phone: 'BottomSheet',
  dragEdge: null,
}

type Model = OverlayModel<string>

const run = (model: Model, ...msgs: OverlayMsg<string>[]): Model =>
  msgs.reduce((each, msg) => overlayUpdate(msg, each)[0], model)

const open = (screen: Screen, item = 'toc'): OverlayMsg<string> => ({
  _tag: 'Open',
  item,
  screen,
  skipAnimation: false,
})

// The steps of the drawer a browser sends: the next frame, the end of a
// transition, a finger
const MOUNTED = (model: Model): OverlayMsg<string> => ({
  _tag: 'DrawerMsg',
  msg: {
    _tag: 'MountFrame',
    seq: model.shown._tag === 'Drawer' ? model.shown.drawer.seq : 0,
  },
})
const ENDED: OverlayMsg<string> = {
  _tag: 'DrawerMsg',
  msg: { _tag: 'TransitionEnd' },
}

const press = (startX: number): Press => ({
  pointerType: 'touch',
  startX,
  startY: 400,
  startedAt: 0,
  startDistance: 0,
  size: 390,
  viewport: 390,
  isNoDragTarget: false,
  scrollerTakesGesture: false,
  scrollerTakesOpening: false,
  isInCrossScroller: false,
  isContentScrolling: false,
})

const finger = (from: number, to: number, ms: number): OverlayMsg<string>[] => [
  { _tag: 'DrawerMsg', msg: { _tag: 'PointerDown', press: press(from) } },
  {
    _tag: 'DrawerMsg',
    msg: { _tag: 'PointerMove', x: to, y: 400, time: ms, hasSelection: false },
  },
  { _tag: 'DrawerMsg', msg: { _tag: 'PointerUp', x: to, y: 400, time: ms } },
]

// A page slid in, at rest
const shownPage = (): Model => {
  const mounting = run(initOverlay(PAGE), open(PHONE))
  return run(mounting, MOUNTED(mounting), ENDED)
}

const animateOf = (model: Model) =>
  model.shown._tag === 'Drawer' ? model.shown.drawer.animate._tag : null

describe('an overlay', () => {
  it('opens on the surface of the screen it opens on', () => {
    expect(surfaceOf(run(initOverlay(PAGE), open(DESKTOP)))).toBe('InPlace')
    expect(surfaceOf(run(initOverlay(PAGE), open(PHONE)))).toBe('SidePage')
    expect(surfaceOf(run(initOverlay(DIALOG), open(DESKTOP)))).toBe('Dialog')
    expect(surfaceOf(run(initOverlay(DIALOG), open(PHONE)))).toBe('BottomSheet')
  })

  it('shows a dialog or a page in place at once, and closes it at once', () => {
    const shown = run(initOverlay(DIALOG), open(DESKTOP, 'settings'))
    expect(openItemOf(shown)).toBe('settings')
    expect(isOverlayClosed(run(shown, { _tag: 'Close' }))).toBe(true)
  })

  it('slides a page in: mounted, then sliding, then at rest', () => {
    const mounting = run(initOverlay(PAGE), open(PHONE))
    expect(animateOf(mounting)).toBe('Mounting')
    expect(isOverlayOpen(mounting)).toBe(true)
    const sliding = run(mounting, MOUNTED(mounting))
    expect(animateOf(sliding)).toBe('AnimateIn')
    expect(animateOf(run(sliding, ENDED))).toBe('Visible')
  })

  it('shows a page restored on start at rest at once', () => {
    const restored = run(initOverlay(PAGE), {
      _tag: 'Open',
      item: 'toc',
      screen: PHONE,
      skipAnimation: true,
    })
    expect(animateOf(restored)).toBe('Visible')
  })

  it('goes back on a swipe to the right past the threshold, and is gone once it slid away', () => {
    const swiped = run(shownPage(), ...finger(4, 300, 120))
    // Closed by the user: no longer open, its payload kept while it slides
    expect(isOverlayOpen(swiped)).toBe(false)
    expect(itemOf(swiped)).toBe('toc')
    expect(openItemOf(swiped)).toBe(null)
    expect(isOverlayClosed(run(swiped, ENDED))).toBe(true)
  })

  it('springs back on a short slow swipe', () => {
    const settling = run(shownPage(), ...finger(4, 40, 800))
    expect(animateOf(settling)).toBe('Settling')
    expect(isOverlayOpen(settling)).toBe(true)
    expect(animateOf(run(settling, ENDED))).toBe('Visible')
  })

  it('follows the finger while it drags', () => {
    const dragging = run(
      shownPage(),
      { _tag: 'DrawerMsg', msg: { _tag: 'PointerDown', press: press(4) } },
      {
        _tag: 'DrawerMsg',
        msg: {
          _tag: 'PointerMove',
          x: 150,
          y: 405,
          time: 100,
          hasSelection: false,
        },
      },
      {
        _tag: 'DrawerMsg',
        msg: {
          _tag: 'PointerMove',
          x: 200,
          y: 406,
          time: 130,
          hasSelection: false,
        },
      },
    )
    expect(animateOf(dragging)).toBe('Dragging')
    // As far from its open place as the finger went
    const animate =
      dragging.shown._tag === 'Drawer' ? dragging.shown.drawer.animate : null
    expect(animate?._tag === 'Dragging' && animate.distance).toBe(196)
  })

  it('leaves a swipe steeper than 50 degrees to the scroll of the page', () => {
    const scrolled = run(
      shownPage(),
      { _tag: 'DrawerMsg', msg: { _tag: 'PointerDown', press: press(100) } },
      {
        _tag: 'DrawerMsg',
        msg: {
          _tag: 'PointerMove',
          x: 110,
          y: 600,
          time: 100,
          hasSelection: false,
        },
      },
    )
    expect(animateOf(scrolled)).toBe('Visible')
  })

  it('leaves a swipe at 55 degrees to the scroll, and drags at 45', () => {
    const move = (x: number, y: number) => ({
      _tag: 'DrawerMsg' as const,
      msg: {
        _tag: 'PointerMove' as const,
        x,
        y,
        time: 100,
        hasSelection: false,
      },
    })
    const down = {
      _tag: 'DrawerMsg' as const,
      msg: { _tag: 'PointerDown' as const, press: press(100) },
    }
    // 30 px right and 43 px down: about 55 degrees from the axis
    expect(animateOf(run(shownPage(), down, move(130, 443)))).toBe('Visible')
    // 40 px right and 40 px down: 45 degrees
    expect(animateOf(run(shownPage(), down, move(140, 440)))).toBe('Dragging')
  })

  it('leaves a page still until a finger travels the snap of a swipe', () => {
    const down = {
      _tag: 'DrawerMsg' as const,
      msg: { _tag: 'PointerDown' as const, press: press(100) },
    }
    const move = (x: number) => ({
      _tag: 'DrawerMsg' as const,
      msg: {
        _tag: 'PointerMove' as const,
        x,
        y: 400,
        time: 100,
        hasSelection: false,
      },
    })
    // 20 px across: under the 30 px of the snap, the page stays
    expect(animateOf(run(shownPage(), down, move(120)))).toBe('Visible')
    // 40 px across: the page follows the finger
    expect(animateOf(run(shownPage(), down, move(140)))).toBe('Dragging')
  })

  it('closes, and comes back from where it is when opened again while it slides away', () => {
    const closing = run(shownPage(), { _tag: 'Close' })
    expect(animateOf(closing)).toBe('AnimateOut')
    const back = run(closing, open(PHONE))
    expect(animateOf(back)).toBe('AnimateIn')
    expect(openItemOf(back)).toBe('toc')
  })

  it('takes a new payload while open, as a tab of the same dialog', () => {
    const shown = run(initOverlay(DIALOG), open(DESKTOP, 'profile'))
    expect(openItemOf(run(shown, open(DESKTOP, 'library')))).toBe('library')
  })

  it('moves at once to the surface of the other screen when the window crosses the breakpoint', () => {
    const wide = run(shownPage(), { _tag: 'ScreenChanged', screen: DESKTOP })
    expect(surfaceOf(wide)).toBe('InPlace')
    const narrow = run(wide, { _tag: 'ScreenChanged', screen: PHONE })
    expect(surfaceOf(narrow)).toBe('SidePage')
    expect(animateOf(narrow)).toBe('Visible')
    // One sliding away is gone
    const closing = run(shownPage(), { _tag: 'Close' })
    expect(
      isOverlayClosed(run(closing, { _tag: 'ScreenChanged', screen: DESKTOP })),
    ).toBe(true)
  })

  it('slides with no motion when the system asks for less', () => {
    const calm = run(initOverlay(PAGE), open(CALM_PHONE))
    expect(
      calm.shown._tag === 'Drawer' && calm.shown.drawer.config.durationMs,
    ).toBe(0)
    const usual = run(initOverlay(PAGE), open(PHONE))
    expect(
      usual.shown._tag === 'Drawer' && usual.shown.drawer.config.durationMs,
    ).toBeGreaterThan(0)
  })

  it('hands the messages of its content to the owner with their key', () => {
    expect(
      contentMsgOf<string, string>({
        _tag: 'ContentMsg',
        key: 'settings',
        msg: 'go',
      }),
    ).toEqual({ key: 'settings', msg: 'go' })
    expect(
      contentMsgOf<string, string>({
        _tag: 'DrawerMsg',
        msg: { _tag: 'ContentMsg', key: 'settings', msg: 'go' },
      }),
    ).toEqual({ key: 'settings', msg: 'go' })
    expect(contentMsgOf<string, string>({ _tag: 'Close' })).toBe(null)
  })

  it('compares what it shows', () => {
    const eq = getOverlayModelEq<string>({ equals: (x, y) => x === y })
    const shown = shownPage()
    expect(eq.equals(shown, shownPage())).toBe(true)
    expect(eq.equals(shown, run(shown, { _tag: 'Close' }))).toBe(false)
    expect(eq.equals(initOverlay(PAGE), initOverlay(PAGE))).toBe(true)
  })
})

describe('the focus of a sheet', () => {
  it('goes to its field marked to take it, once the drawer has moved it to the sheet', async () => {
    const content = document.createElement('div')
    content.id = contentDomId(DIALOG.id)
    content.tabIndex = -1
    content.innerHTML = `<button>Close</button><input ${AUTOFOCUS}="" />`
    document.body.append(content)
    try {
      const opened = run(initOverlay(DIALOG), open(PHONE))
      const [, cmd] = overlayUpdate(MOUNTED(opened), opened)
      cmd.execute(() => undefined)
      await new Promise((done) => setTimeout(done, 0))
      expect(document.activeElement).toBe(content.querySelector('input'))
      // Closed, then opened again while it slides away: the field again
      const button = content.querySelector('button')
      button?.focus()
      const closing = run(opened, MOUNTED(opened), { _tag: 'Close' })
      const [, again] = overlayUpdate(open(PHONE), closing)
      again.execute(() => undefined)
      await new Promise((done) => setTimeout(done, 0))
      expect(document.activeElement).toBe(content.querySelector('input'))
      // Open already, a new payload leaves the focus where it is
      button?.focus()
      const shown = run(closing, open(PHONE), ENDED)
      const [, same] = overlayUpdate(open(PHONE, 'other'), shown)
      same.execute(() => undefined)
      await new Promise((done) => setTimeout(done, 0))
      expect(document.activeElement).toBe(button)
    } finally {
      content.remove()
    }
  })
})

describe('the edge a page from the right is dragged back from', () => {
  const dragEdgeOf = (config: OverlayConfig<string>) =>
    drawerConfigOf(config, 'SidePage', PHONE).dragEdge

  it('is anywhere on it by default', () => {
    expect(dragEdgeOf(PAGE)).toBeNull()
  })

  it('is the strip at its left edge for a page that keeps its swipes', () => {
    expect(dragEdgeOf({ ...PAGE, dragEdge: 30 })).toBe(30)
  })
})
