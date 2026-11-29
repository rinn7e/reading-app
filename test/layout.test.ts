/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { describe, expect, it } from 'vitest'

import {
  DEFAULT_WIDTHS,
  type LayoutModel,
  type LayoutMsg,
  MAX_WIDTH,
  MIN_WIDTH,
  decodeLayout,
  growingPanel,
  layoutUpdate,
  layoutWith,
  movedTo,
  shownPanels,
} from '../src/layout/layout'

const base = layoutWith(null)
const step = (model: LayoutModel, msg: LayoutMsg) => layoutUpdate(msg, model)[0]

describe('the normal panels', () => {
  it('start as feeds, articles and content, the content taking the room', () => {
    expect(base.order).toEqual(['feeds', 'articles', 'content'])
    expect(growingPanel(base)).toBe('content')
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
    expect(growingPanel(noContent)).toBe('articles')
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
    expect(over.dragOver).toBe('content')
    expect(step(over, { _tag: 'DragEnd' }).dragOver).toBeNull()
    expect(
      step(base, { _tag: 'DragOver', panel: 'content' }).dragOver,
    ).toBeNull()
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
      ),
    ).toEqual({
      order: ['content', 'feeds', 'articles'],
      hidden: ['feeds'],
      widths: { feeds: 20, articles: 30, content: 40 },
    })
    expect(
      decodeLayout(JSON.stringify({ order: ['feeds'], hidden: [] })),
    ).toBeNull()
    expect(
      decodeLayout(
        JSON.stringify({
          order: ['feeds', 'articles', 'content'],
          hidden: ['feeds', 'articles', 'content'],
        }),
      ),
    ).toBeNull()
    expect(decodeLayout('not json')).toBeNull()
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
      )?.locked,
    ).toBe(true)
    expect(layoutWith(null).locked).toBe(false)
  })
})

describe('focus', () => {
  it('keeps the width of the reader and the layout, and leaves as it came', () => {
    const themed = step(base, { _tag: 'ToggleFloating', panel: 'theme' })
    const focused = step(themed, { _tag: 'ToggleFocus', width: 52.5 })
    expect(focused.focused).toBe(true)
    expect(focused.focusWidth).toBe(52.5)
    expect(focused.floating).toEqual([])
    expect(focused.order).toEqual(base.order)
    expect(focused.widths).toEqual(base.widths)
    expect(step(focused, { _tag: 'TogglePanel', panel: 'feeds' })).toBe(focused)
    expect(step(focused, { _tag: 'MoveBy', panel: 'feeds', step: 1 })).toBe(
      focused,
    )
    expect(step(focused, { _tag: 'ToggleFocus' }).focused).toBe(false)
  })

  it('needs the reader shown', () => {
    const noReader = step(base, { _tag: 'TogglePanel', panel: 'content' })
    expect(step(noReader, { _tag: 'ToggleFocus' })).toBe(noReader)
  })
})

describe('the floating panels', () => {
  it('show and hide from the top bar, and Escape closes the one on top', () => {
    const open = step(base, { _tag: 'ToggleFloating', panel: 'transfer' })
    expect(open.floating).toEqual(['transfer'])
    expect(step(open, { _tag: 'CloseTopFloating' }).floating).toEqual([])
    expect(step(open, { _tag: 'CloseAllFloating' }).floating).toEqual([])
    expect(
      step(open, { _tag: 'ToggleFloating', panel: 'transfer' }).floating,
    ).toEqual([])
  })
})

describe('the phone', () => {
  it('shows one panel, and goes back from the content to the feeds', () => {
    const content = step(base, { _tag: 'ShowOnPhone', panel: 'content' })
    const articles = step(content, { _tag: 'PhoneBack' })
    expect(articles.phoneView).toBe('articles')
    expect(
      step(step(articles, { _tag: 'PhoneBack' }), { _tag: 'PhoneBack' })
        .phoneView,
    ).toBe('feeds')
  })
})
