/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import {
  type LayoutConfig,
  type LayoutModel,
  type LayoutMsg,
  MAX_WIDTH,
  MIN_WIDTH,
  decodeLayout,
  floatingSidesOf,
  floatingSurfaceOf,
  growingPanel,
  isFocused,
  isPageShown,
  layoutSaved,
  layoutUpdate,
  layoutWith,
  movedTo,
  openFloatingOf,
  openPagesOf,
  phoneDepthOf,
  phoneInPlaceOf,
  phonePanelOf,
  shownPanels,
  sideOf,
  slidingPagesOf,
  storedLayoutOf,
} from '../src/layout/layout'
import { memoryStore } from '../src/store'

// The panels of the RSS reader, the first app of the layout
type Panel = 'feeds' | 'articles' | 'content'
const CONFIG: LayoutConfig<Panel> = {
  panels: ['feeds', 'articles', 'content'],
  content: 'content',
  defaultOrder: ['feeds', 'articles', 'content'],
  defaultWidths: { feeds: 16, articles: 26, content: 40 },
  growing: ['content', 'articles', 'feeds'],
  storageKey: 'layout:v1',
  phonePage: 'InPlace',
  phoneFloating: 'InPlace',
  phoneDragEdge: {},
}
const DEFAULT_WIDTHS = CONFIG.defaultWidths

const base = layoutWith(null, CONFIG)
const step = (model: LayoutModel<Panel>, msg: LayoutMsg<Panel>) =>
  layoutUpdate(msg, model, CONFIG, memoryStore())[0]

describe('the normal panels', () => {
  it('start as feeds, articles and content, the content taking the room', () => {
    expect(base.order).toEqual(['feeds', 'articles', 'content'])
    expect(growingPanel(base, CONFIG)).toBe('content')
  })

  it('hide and show, keeping the last one shown', () => {
    const noFeeds = step(base, { _tag: 'TogglePanel', panel: 'feeds' })
    expect(shownPanels(noFeeds)).toEqual(['articles', 'content'])
    const onlyContent = step(noFeeds, {
      _tag: 'TogglePanel',
      panel: 'articles',
    })
    expect(step(onlyContent, { _tag: 'TogglePanel', panel: 'content' })).toBe(
      onlyContent,
    )
    // Without the content, the articles take the room
    const noContent = step(base, { _tag: 'TogglePanel', panel: 'content' })
    expect(growingPanel(noContent, CONFIG)).toBe('articles')
  })

  it('move by dragging one icon onto another, or one place at a time', () => {
    expect(
      movedTo(['feeds', 'articles', 'content'], 'content', 'articles'),
    ).toEqual(['feeds', 'content', 'articles'])
    expect(
      movedTo(['feeds', 'articles', 'content'], 'feeds', 'content'),
    ).toEqual(['articles', 'content', 'feeds'])
    const dragged = step(step(base, { _tag: 'DragStart', panel: 'content' }), {
      _tag: 'DropOn',
      panel: 'articles',
    })
    expect(dragged.order).toEqual(['feeds', 'content', 'articles'])
    expect(dragged.dragging).toBeNull()
    // The panel under the drag shows where it goes, until the drop or the end
    const over = step(step(base, { _tag: 'DragStart', panel: 'feeds' }), {
      _tag: 'DragOver',
      panel: 'content',
    })
    expect(over.dragging).toEqual({ panel: 'feeds', over: 'content' })
    expect(step(over, { _tag: 'DragEnd' }).dragging).toBeNull()
    // No panel is under a drag that is not there, nor dropped
    expect(step(base, { _tag: 'DragOver', panel: 'content' })).toBe(base)
    expect(step(base, { _tag: 'DropOn', panel: 'content' })).toBe(base)
    expect(
      step(base, { _tag: 'MoveBy', panel: 'feeds', step: 1 }).order,
    ).toEqual(['articles', 'feeds', 'content'])
    expect(step(base, { _tag: 'MoveBy', panel: 'feeds', step: -1 })).toBe(base)
  })

  it('resize from a divider, within limits', () => {
    const start = step(base, {
      _tag: 'ResizeStart',
      panel: 'feeds',
      direction: 1,
      x: 100,
      pxPerRem: 16,
    })
    expect(step(start, { _tag: 'ResizeMove', x: 164 }).widths.feeds).toBe(
      DEFAULT_WIDTHS.feeds + 4,
    )
    expect(step(start, { _tag: 'ResizeMove', x: 5000 }).widths.feeds).toBe(
      MAX_WIDTH,
    )
    expect(step(start, { _tag: 'ResizeMove', x: -5000 }).widths.feeds).toBe(
      MIN_WIDTH,
    )
    // Dragging left widens a panel on the right of the divider
    const right = step(base, {
      _tag: 'ResizeStart',
      panel: 'articles',
      direction: -1,
      x: 500,
      pxPerRem: 16,
    })
    expect(step(right, { _tag: 'ResizeMove', x: 468 }).widths.articles).toBe(
      DEFAULT_WIDTHS.articles + 2,
    )
    expect(step(start, { _tag: 'ResizeEnd' }).resizing).toBeNull()
  })

  it('come back as kept, and fall back for a layout that is not whole', () => {
    expect(
      decodeLayout(
        JSON.stringify({
          order: ['content', 'feeds', 'articles'],
          hidden: ['feeds'],
          widths: { feeds: 20, articles: 30, content: 40 },
        }),
        CONFIG,
      ),
    ).toEqual({
      order: ['content', 'feeds', 'articles'],
      hidden: ['feeds'],
      widths: { feeds: 20, articles: 30, content: 40 },
    })
    expect(
      decodeLayout(JSON.stringify({ order: ['feeds'], hidden: [] }), CONFIG),
    ).toBeNull()
    expect(
      decodeLayout(
        JSON.stringify({
          order: ['feeds', 'articles', 'content'],
          hidden: ['feeds', 'articles', 'content'],
        }),
        CONFIG,
      ),
    ).toBeNull()
    expect(decodeLayout('not json', CONFIG)).toBeNull()
  })
})

describe('the lock', () => {
  it('keeps the order and the widths, while panels still hide and show', () => {
    const locked = step(base, { _tag: 'ToggleLock' })
    expect(locked.locked).toBe(true)
    const dragged = step(step(locked, { _tag: 'DragStart', panel: 'feeds' }), {
      _tag: 'DropOn',
      panel: 'content',
    })
    expect(dragged.order).toEqual(base.order)
    expect(step(locked, { _tag: 'MoveBy', panel: 'feeds', step: 1 })).toBe(
      locked,
    )
    const resized = step(
      step(locked, {
        _tag: 'ResizeStart',
        panel: 'feeds',
        direction: 1,
        x: 0,
        pxPerRem: 16,
      }),
      { _tag: 'ResizeMove', x: 160 },
    )
    expect(resized.widths).toEqual(base.widths)
    expect(
      shownPanels(step(locked, { _tag: 'TogglePanel', panel: 'feeds' })),
    ).toEqual(['articles', 'content'])
  })

  it('unlocks, and comes back as kept', () => {
    const locked = step(base, { _tag: 'ToggleLock' })
    expect(step(locked, { _tag: 'ToggleLock' }).locked).toBe(false)
    expect(
      decodeLayout(
        JSON.stringify({ order: base.order, hidden: [], locked: true }),
        CONFIG,
      )?.locked,
    ).toBe(true)
    expect(layoutWith(null, CONFIG).locked).toBe(false)
  })
})

describe('focus', () => {
  it('floats the other panels from their icons, one per side, closed at first', () => {
    const focused = step(base, { _tag: 'ToggleFocus' })
    expect(isFocused(focused)).toBe(true)
    expect(floatingSidesOf(focused)).toEqual([])
    expect(sideOf(focused, CONFIG, 'feeds')).toBe('left')
    const feeds = step(focused, { _tag: 'TogglePanel', panel: 'feeds' })
    expect(floatingSidesOf(feeds)).toEqual(['feeds'])
    // The articles float from the same side, in place of the feeds
    const articles = step(feeds, { _tag: 'TogglePanel', panel: 'articles' })
    expect(floatingSidesOf(articles)).toEqual(['articles'])
    expect(step(articles, { _tag: 'TogglePanel', panel: 'content' })).toBe(
      articles,
    )
    expect(
      floatingSidesOf(step(articles, { _tag: 'CloseAllFloating' })),
    ).toEqual([])
    expect(
      floatingSidesOf(step(articles, { _tag: 'CloseTopFloating' })),
    ).toEqual([])
  })

  it('leaves the layout as it was', () => {
    const focused = step(base, { _tag: 'ToggleFocus' })
    expect(step(focused, { _tag: 'MoveBy', panel: 'feeds', step: 1 })).toBe(
      focused,
    )
    const left = step(step(focused, { _tag: 'TogglePanel', panel: 'feeds' }), {
      _tag: 'ToggleFocus',
    })
    expect(left.focus).toEqual({ _tag: 'Unfocused' })
    expect(left.hidden).toEqual(base.hidden)
    expect(left.order).toEqual(base.order)
  })
})

describe('the floating panels', () => {
  it('show and hide from their button, and Escape closes the one on top', () => {
    const open = step(base, { _tag: 'ToggleFloating', panel: 'reading' })
    expect(openFloatingOf(open)).toEqual(['reading'])
    expect(floatingSurfaceOf(open, 'reading')).toBe('InPlace')
    expect(openFloatingOf(step(open, { _tag: 'CloseTopFloating' }))).toEqual([])
    expect(openFloatingOf(step(open, { _tag: 'CloseAllFloating' }))).toEqual([])
    const closed = step(open, { _tag: 'ToggleFloating', panel: 'reading' })
    expect(openFloatingOf(closed)).toEqual([])
    // Closed, it shows nowhere, and opens again
    expect(floatingSurfaceOf(closed, 'reading')).toBeNull()
    expect(
      openFloatingOf(
        step(closed, { _tag: 'ToggleFloating', panel: 'reading' }),
      ),
    ).toEqual(['reading'])
  })
})

describe('the phone', () => {
  it('shows one panel, and goes back from the content to the feeds', () => {
    const content = step(base, { _tag: 'ShowOnPhone', panel: 'content' })
    expect(openPagesOf(content)).toEqual(['articles', 'content'])
    const articles = step(content, { _tag: 'PhoneBack' })
    expect(phonePanelOf(articles, CONFIG)).toBe('articles')
    expect(
      phonePanelOf(
        step(step(articles, { _tag: 'PhoneBack' }), { _tag: 'PhoneBack' }),
        CONFIG,
      ),
    ).toBe('feeds')
  })
})

describe('the pages of a phone in place', () => {
  it('keep the card of a floating panel on a move of the panels', () => {
    const phone = layoutWith(null, CONFIG, {
      phone: true,
      reducedMotion: false,
    })
    const card = step(phone, { _tag: 'ToggleFloating', panel: 'reading' })
    expect(floatingSurfaceOf(card, 'reading')).toBe('InPlace')
    expect(
      openFloatingOf(step(card, { _tag: 'ShowOnPhone', panel: 'articles' })),
    ).toEqual(['reading'])
  })
})

describe('the pages of a phone that slide in', () => {
  const SLIDING: LayoutConfig<Panel> = {
    ...CONFIG,
    phonePage: 'SidePage',
    phoneFloating: 'SidePage',
  }
  const phone = layoutWith(null, SLIDING, {
    phone: true,
    reducedMotion: false,
  })
  const go = (model: LayoutModel<Panel>, msg: LayoutMsg<Panel>) =>
    layoutUpdate(msg, model, SLIDING, memoryStore())[0]
  const ended = (name: Panel): LayoutMsg<Panel> => ({
    _tag: 'PageMsg',
    name,
    msg: { _tag: 'DrawerMsg', msg: { _tag: 'TransitionEnd' } },
  })

  it('stack each page over the one before, the first panel staying in place', () => {
    const content = go(phone, { _tag: 'ShowOnPhone', panel: 'content' })
    expect(openPagesOf(content)).toEqual(['articles', 'content'])
    expect(slidingPagesOf(content).map((page) => page.name)).toEqual([
      'articles',
      'content',
    ])
    expect(phonePanelOf(content, SLIDING)).toBe('content')
    expect(phoneInPlaceOf(content, SLIDING)).toBe('feeds')
    expect(phoneDepthOf(content)).toBe(2)
  })

  // The pages slid in, at rest
  const atRest = (model: LayoutModel<Panel>) =>
    model.pages.reduce(
      (each, page) =>
        go(
          go(each, {
            _tag: 'PageMsg',
            name: page.name,
            msg: {
              _tag: 'DrawerMsg',
              msg: {
                _tag: 'MountFrame',
                seq:
                  page.overlay.shown._tag === 'Drawer'
                    ? page.overlay.shown.drawer.seq
                    : 0,
              },
            },
          }),
          ended(page.name),
        ),
      model,
    )

  it('give a page the edge it is dragged back from, as the config of the app says', () => {
    const edged = layoutWith(
      null,
      { ...SLIDING, phoneDragEdge: { content: 30 } },
      { phone: true, reducedMotion: false },
    )
    const shown = layoutUpdate(
      { _tag: 'ShowOnPhone', panel: 'content' },
      edged,
      { ...SLIDING, phoneDragEdge: { content: 30 } },
      memoryStore(),
    )[0]
    const edgeOf = (name: Panel) =>
      shown.pages.find((page) => page.name === name)?.overlay.config.dragEdge
    expect(edgeOf('content')).toBe(30)
    expect(edgeOf('articles')).toBeNull()
  })

  it('close the page on top on back, which shows until it slid away', () => {
    const content = atRest(go(phone, { _tag: 'ShowOnPhone', panel: 'content' }))
    const back = go(content, { _tag: 'PhoneBack' })
    expect(openPagesOf(back)).toEqual(['articles'])
    expect(isPageShown(back, 'content')).toBe(true)
    const gone = go(back, ended('content'))
    expect(isPageShown(gone, 'content')).toBe(false)
    expect(slidingPagesOf(gone).map((page) => page.name)).toEqual(['articles'])
    // Opened again, its drawer counts on from the last one
    const seqOf = (model: LayoutModel<Panel>) => {
      const shown = model.pages.find((page) => page.name === 'content')?.overlay
        .shown
      return shown?._tag === 'Drawer' ? shown.drawer.seq : null
    }
    const again = go(gone, { _tag: 'ShowOnPhone', panel: 'content' })
    expect(seqOf(again)).toBeGreaterThan(seqOf(content) ?? 0)
  })

  it('show the reading settings as a page over the reader, which a move of the panels closes', () => {
    const content = go(phone, { _tag: 'ShowOnPhone', panel: 'content' })
    const reading = go(content, { _tag: 'ToggleFloating', panel: 'reading' })
    expect(floatingSurfaceOf(reading, 'reading')).toBe('SidePage')
    expect(phoneDepthOf(reading)).toBe(3)
    // Back closes it first
    expect(openFloatingOf(go(reading, { _tag: 'PhoneBack' }))).toEqual([])
    expect(openPagesOf(go(reading, { _tag: 'PhoneBack' }))).toEqual([
      'articles',
      'content',
    ])
    expect(
      openFloatingOf(go(reading, { _tag: 'ShowOnPhone', panel: 'articles' })),
    ).toEqual([])
  })

  it('show the reading settings as a sheet over the reader, which is not a page', () => {
    const sheets: LayoutConfig<Panel> = {
      ...SLIDING,
      phoneFloating: 'BottomSheet',
    }
    const next = (model: LayoutModel<Panel>, msg: LayoutMsg<Panel>) =>
      layoutUpdate(msg, model, sheets, memoryStore())[0]
    const content = next(phone, { _tag: 'ShowOnPhone', panel: 'content' })
    const reading = next(content, { _tag: 'ToggleFloating', panel: 'reading' })
    expect(floatingSurfaceOf(reading, 'reading')).toBe('BottomSheet')
    expect(openFloatingOf(reading)).toEqual(['reading'])
    // Not a page of the phone: the depth is the one of the reader
    expect(phoneDepthOf(reading)).toBe(phoneDepthOf(content))
    // Back and a move of the panels still close it first
    expect(openFloatingOf(next(reading, { _tag: 'PhoneBack' }))).toEqual([])
    expect(openPagesOf(next(reading, { _tag: 'PhoneBack' }))).toEqual([
      'articles',
      'content',
    ])
    expect(
      openFloatingOf(next(reading, { _tag: 'ShowOnPhone', panel: 'articles' })),
    ).toEqual([])
    // Also where the pages take the place of the one before
    const inPlace: LayoutConfig<Panel> = { ...sheets, phonePage: 'InPlace' }
    const there = (model: LayoutModel<Panel>, msg: LayoutMsg<Panel>) =>
      layoutUpdate(msg, model, inPlace, memoryStore())[0]
    const sheet = there(
      there(phone, { _tag: 'ShowOnPhone', panel: 'content' }),
      { _tag: 'ToggleFloating', panel: 'reading' },
    )
    expect(floatingSurfaceOf(sheet, 'reading')).toBe('BottomSheet')
    expect(
      openFloatingOf(there(sheet, { _tag: 'ShowOnPhone', panel: 'articles' })),
    ).toEqual([])
  })

  it('stay in place on a desktop, and slide over the first panel once the window is narrow', () => {
    const desktop = layoutWith(null, SLIDING)
    const content = go(desktop, { _tag: 'ShowOnPhone', panel: 'content' })
    expect(slidingPagesOf(content)).toEqual([])
    expect(phoneInPlaceOf(content, SLIDING)).toBe('content')
    const narrow = go(content, {
      _tag: 'ScreenChanged',
      screen: { phone: true, reducedMotion: false },
    })
    expect(slidingPagesOf(narrow).map((page) => page.name)).toEqual([
      'articles',
      'content',
    ])
    expect(phoneInPlaceOf(narrow, SLIDING)).toBe('feeds')
  })
})

describe('the layout of another device of the sync key', () => {
  it('is taken whole when it names every panel, and kept', async () => {
    const layout = {
      order: ['content', 'feeds', 'articles'],
      hidden: ['articles'],
      widths: { feeds: 14, articles: 20, content: 30 },
      locked: true,
    }
    const store = memoryStore()
    const [taken, cmd] = layoutUpdate(
      { _tag: 'Restore', layout },
      base,
      CONFIG,
      store,
    )
    expect(storedLayoutOf(taken)).toEqual(layout)
    cmd.execute(() => undefined)
    await new Promise((done) => setTimeout(done, 0))
    expect(JSON.parse(store.read(CONFIG.storageKey) ?? 'null')).toEqual(layout)
  })

  it('leaves no panel floating on a side of the layout before, in focus', () => {
    const focused = step(step(base, { _tag: 'ToggleFocus' }), {
      _tag: 'TogglePanel',
      panel: 'feeds',
    })
    expect(floatingSidesOf(focused)).toEqual(['feeds'])
    const taken = step(focused, {
      _tag: 'Restore',
      layout: { order: ['content', 'articles', 'feeds'], hidden: [] },
    })
    expect(isFocused(taken)).toBe(true)
    expect(floatingSidesOf(taken)).toEqual([])
  })

  it('leaves the layout as it is when it cannot be read', () => {
    expect(step(base, { _tag: 'Restore', layout: { order: ['x'] } })).toBe(base)
    expect(step(base, { _tag: 'Restore', layout: undefined })).toBe(base)
  })

  it('counts as changed here once a move or a resize ends', () => {
    const hidden = step(base, { _tag: 'TogglePanel', panel: 'feeds' })
    expect(layoutSaved(base, hidden)).toBe(true)
    const resizing = step(base, {
      _tag: 'ResizeStart',
      panel: 'feeds',
      x: 0,
      direction: 1,
      pxPerRem: 16,
    })
    const moved = step(resizing, { _tag: 'ResizeMove', x: 32 })
    expect(layoutSaved(resizing, moved)).toBe(false)
    expect(layoutSaved(moved, step(moved, { _tag: 'ResizeEnd' }))).toBe(true)
    expect(layoutSaved(base, step(base, { _tag: 'ToggleFocus' }))).toBe(false)
  })
})
