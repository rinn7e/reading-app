/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import type * as React from 'react'
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { layoutWith } from 'reader-ui/layout/layout'
import { initSearch } from 'reader-ui/search/search'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LAYOUT } from '../src/app'
import { type Article, type Feed, articleIdOf } from '../src/common/type/feed'
import { type Model, type Msg } from '../src/type'
import { modelWith, update } from '../src/update'
import { appView } from '../src/view'
import { keyOf } from './sync-key'

// Which memo components a message redraws: every `memo` of the page counts
// the renders of its view, by the name of the view (`FeedRowView`), and a
// message redraws the page as tea-cup does, with the model `update` gives
// and a new `dispatch`

const { renders } = vi.hoisted(() => ({ renders: new Map<string, number>() }))

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof React>()
  return {
    ...react,
    memo: <P extends object>(
      view: (props: P) => React.ReactNode,
      equals: (a: P, b: P) => boolean,
    ) => {
      const counted = (props: P) => {
        renders.set(view.name, (renders.get(view.name) ?? 0) + 1)
        return view(props)
      }
      return react.memo(counted, equals)
    },
  }
})

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const A = 'https://a.example/feed.xml'
const B = 'https://b.example/feed.xml'

const feed = (url: string, title: string, folder: string | null): Feed => ({
  url,
  title,
  siteUrl: null,
  addedAt: 0,
  lastFetchedAt: 0,
  error: null,
  ...(folder === null ? {} : { folder: { id: folder, at: 1 } }),
})

const article = (feedUrl: string, n: number, read: boolean): Article => ({
  id: articleIdOf(feedUrl, `g${n}`),
  feedUrl,
  title: `Item ${n}`,
  link: `https://a.example/${n}`,
  summary: `Summary ${n}`,
  published: n * 1000,
  fetchedAt: 0,
  read,
  content: `<p>The text of item ${n}. It has two sentences.</p>`,
})

const A1 = articleIdOf(A, 'g1')
const B3 = articleIdOf(B, 'g3')

const start: Model = {
  ...modelWith(layoutWith(null, LAYOUT)),
  load: {
    _tag: 'Ready',
    library: {
      feeds: [feed(A, 'A', 'news'), feed(B, 'B', null)],
      articles: [
        article(A, 1, false),
        article(A, 2, true),
        article(B, 3, false),
      ],
      readMarks: {},
      feedRemovals: {},
      folders: [{ id: 'news', name: 'News', at: 1 }],
      folderRemovals: {},
    },
  },
  sync: {
    _tag: 'KeyOn',
    key: keyOf('acid-acorn-abacus-agent-alarm-album'),
    showKey: false,
    copied: false,
    status: { _tag: 'Idle' },
    replacing: false,
    joining: false,
    leaving: { _tag: 'None' },
  },
}

let root: Root
let container: HTMLElement
let sent: Msg[]

const show = (model: Model) =>
  act(() =>
    root.render(
      appView({
        model,
        // A new one on each render, as tea-cup makes
        dispatch: (msg) => {
          sent.push(msg)
        },
      }),
    ),
  )

// The model after these messages, each one shown in turn, and the memo
// components they redrew, all of them together
const run = (model: Model, msgs: Msg[]) => {
  renders.clear()
  const after = msgs.reduce((before, msg) => {
    const [next] = update(msg, before)
    show(next)
    return next
  }, model)
  return { model: after, redrawn: Object.fromEntries(renders) }
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  // jsdom has none; the settings read whether the system is dark
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  sent = []
})

afterEach(() => {
  vi.unstubAllGlobals()
  act(() => root.unmount())
  container.remove()
})

// The page with the article A1 open (read now), as each case starts
const reading = (): Model => {
  show(start)
  return run(start, [{ _tag: 'SelectArticle', id: A1 }]).model
}

describe('a message redraws only the views whose props it changes', () => {
  it('the first render draws every view on screen once', () => {
    renders.clear()
    show(start)
    expect(Object.fromEntries(renders)).toEqual({
      TopBarView: 1,
      FeedsPanelView: 1,
      // B, then A inside its folder
      FeedRowView: 2,
      ArticlesPanelView: 1,
      ArticleRowView: 3,
      ReaderPanelView: 1,
      // The drawer of the dialog, closed: the view of the package draws
      // twice as it mounts
      DrawerComponent: 2,
      ToastView: 1,
      TooltipView: 1,
    })
  })

  it('a tooltip opening, shown, left and removed redraws no panel', () => {
    const page = reading()
    const button = container.querySelector('[aria-label="Add a feed"]')!
    // The pointer of a mouse onto the button, as React hears it
    const over = new MouseEvent('pointerover', { bubbles: true })
    Object.defineProperty(over, 'pointerType', { value: 'mouse' })
    act(() => button.dispatchEvent(over))
    const hover = sent.find((msg) => msg._tag === 'Tooltip')
    expect(hover).toMatchObject({
      _tag: 'Tooltip',
      msg: { _tag: 'Hover', id: 'feeds:add' },
    })
    const waiting = run(page, [hover!])
    expect(waiting.redrawn).toEqual({})
    const shown = run(waiting.model, [
      { _tag: 'Tooltip', msg: { _tag: 'DelayElapsed', seq: 1 } },
    ])
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(
      'Add a feed',
    )
    const gone = run(shown.model, [
      { _tag: 'Tooltip', msg: { _tag: 'Leave', id: 'feeds:add' } },
      { _tag: 'Tooltip', msg: { _tag: 'Removed', seq: 2 } },
    ])
    expect([shown.redrawn, gone.redrawn]).toEqual([
      { TooltipView: 1 },
      { TooltipView: 2 },
    ])
  })

  it('a copy of the article redraws the reader for its check, and the toast', () => {
    const shown = run(reading(), [{ _tag: 'SelectArticle', id: B3 }])
    const copied = run(shown.model, [{ _tag: 'ArticleCopied', id: B3 }])
    expect(copied.redrawn).toEqual({ ReaderPanelView: 1, ToastView: 1 })
    expect(
      run(copied.model, [
        { _tag: 'Toast', msg: { _tag: 'Next', seq: copied.model.toast.seq } },
      ]).redrawn,
    ).toEqual({ ToastView: 1 })
  })

  it('selecting an unread article: its row, the row left, its count and the reader', () => {
    const { redrawn } = run(reading(), [{ _tag: 'SelectArticle', id: B3 }])
    expect(redrawn).toEqual({
      // The unread count of B
      FeedsPanelView: 1,
      FeedRowView: 1,
      ArticlesPanelView: 1,
      ArticleRowView: 2,
      ReaderPanelView: 1,
      ArticleContentView: 1,
    })
  })

  it('selecting an article already read leaves the Feeds panel alone', () => {
    const { redrawn } = run(reading(), [
      { _tag: 'SelectArticle', id: articleIdOf(A, 'g2') },
    ])
    expect(redrawn).toEqual({
      ArticlesPanelView: 1,
      ArticleRowView: 2,
      ReaderPanelView: 1,
      ArticleContentView: 1,
    })
  })

  it('a favicon that fails to load says so', () => {
    show(start)
    const icon = container.querySelector('li img')
    expect(icon).toBeInstanceOf(HTMLImageElement)
    act(() => icon?.dispatchEvent(new Event('error')))
    expect(sent).toEqual([
      { _tag: 'IconFailed', icon: icon?.getAttribute('src') },
    ])
  })

  it('a favicon that fails redraws the rows of its site and the reader showing one', () => {
    const { redrawn } = run(reading(), [
      { _tag: 'IconFailed', icon: 'https://a.example/favicon.ico' },
    ])
    expect(redrawn).toEqual({
      ArticlesPanelView: 1,
      // The two articles of A, not the one of B
      ArticleRowView: 2,
      ReaderPanelView: 1,
    })
  })

  // The reader keeps no place in an article, so a scroll sends no message:
  // this keeps it so, as a message per scroll event would redraw the page
  it('scrolling the reader sends nothing and redraws nothing', () => {
    reading()
    renders.clear()
    const scroller = container.querySelector('article')?.parentElement
    expect(scroller).toBeInstanceOf(HTMLElement)
    act(() => {
      scroller?.dispatchEvent(new Event('scroll'))
    })
    expect(sent).toEqual([])
    expect(Object.fromEntries(renders)).toEqual({})
  })

  it('resizing a panel redraws no view inside the panels', () => {
    const { redrawn } = run(reading(), [
      {
        _tag: 'Layout',
        msg: {
          _tag: 'ResizeStart',
          panel: 'feeds',
          direction: 1,
          x: 100,
          pxPerRem: 16,
        },
      },
      { _tag: 'Layout', msg: { _tag: 'ResizeMove', x: 140 } },
    ])
    expect(redrawn).toEqual({})
  })

  it('dragging a panel redraws the top bar once, not while it moves', () => {
    const started = run(reading(), [
      { _tag: 'Layout', msg: { _tag: 'DragStart', panel: 'feeds' } },
    ])
    // Its icon fades while its panel is dragged
    expect(started.redrawn).toEqual({ TopBarView: 1 })
    expect(
      run(started.model, [
        { _tag: 'Layout', msg: { _tag: 'DragOver', panel: 'articles' } },
        { _tag: 'Layout', msg: { _tag: 'DragOver', panel: 'content' } },
      ]).redrawn,
    ).toEqual({})
  })

  it('typing in a dialog redraws the dialog alone', () => {
    const opened = run(reading(), [
      { _tag: 'OpenDialog', dialog: { _tag: 'AddFeed' } },
    ])
    expect(opened.redrawn).toEqual({ DialogView: 1 })
    expect(
      run(opened.model, [{ _tag: 'AddUrlChanged', url: 'a' }]).redrawn,
    ).toEqual({ DialogView: 1 })
    const folder = run(opened.model, [
      { _tag: 'CloseDialog' },
      { _tag: 'OpenDialog', dialog: { _tag: 'NewFolder' } },
    ])
    expect(
      run(folder.model, [{ _tag: 'FolderNameChanged', name: 'T' }]).redrawn,
    ).toEqual({ DialogView: 1 })
  })

  it('a step of the search kept, with its dialog closed, redraws nothing', () => {
    const request = { words: ['item'], scope: null, field: 'both' as const }
    const page: Model = {
      ...reading(),
      search: {
        ...initSearch<string>(null),
        query: 'item',
        run: { _tag: 'Done', request, hits: [], total: 3, skipped: 0 },
      },
    }
    show(page)
    const after = run(page, [
      { _tag: 'Search', msg: { _tag: 'Scrolled', top: 40, request } },
    ])
    expect(after.model.search.scroll).toBe(40)
    expect(after.redrawn).toEqual({})
  })

  it('typing the name of the profile redraws the profile and the top bar', () => {
    // A profile is there with a sync account only
    const settings = run(
      { ...reading(), profile: { name: 'Mine', seed: 1, changedAt: 0 } },
      [{ _tag: 'OpenDialog', dialog: { _tag: 'Settings', tab: 'profile' } }],
    )
    const { redrawn } = run(settings.model, [
      { _tag: 'Profile', msg: { _tag: 'SetName', name: 'Work' } },
    ])
    expect(redrawn).toEqual({
      // The name shows on the settings button
      TopBarView: 1,
      DialogView: 1,
      ProfileContentView: 1,
    })
  })

  it('a sync tick redraws nothing, and only the dialog while the settings show it', () => {
    const at = Date.now()
    expect(run(reading(), [{ _tag: 'SyncTick', at }]).redrawn).toEqual({})
    const settings = run(reading(), [
      { _tag: 'OpenDialog', dialog: { _tag: 'Settings', tab: 'profile' } },
    ])
    expect(run(settings.model, [{ _tag: 'SyncTick', at }]).redrawn).toEqual({
      DialogView: 1,
    })
  })

  it('selecting an article leaves the open settings alone', () => {
    const settings = run(reading(), [
      { _tag: 'OpenDialog', dialog: { _tag: 'Settings', tab: 'profile' } },
    ])
    expect(
      run(settings.model, [{ _tag: 'SelectArticle', id: articleIdOf(A, 'g2') }])
        .redrawn,
    ).toEqual({
      ArticlesPanelView: 1,
      ArticleRowView: 2,
      ReaderPanelView: 1,
      ArticleContentView: 1,
    })
  })

  it('selecting an article leaves the open reading settings alone', () => {
    const open = run(reading(), [
      { _tag: 'Layout', msg: { _tag: 'ToggleFloating', panel: 'reading' } },
    ])
    expect(open.redrawn).toEqual({ ReaderPanelView: 1, ReadingSettingsView: 1 })
    expect(
      run(open.model, [{ _tag: 'SelectArticle', id: articleIdOf(A, 'g2') }])
        .redrawn,
    ).toEqual({
      ArticlesPanelView: 1,
      ArticleRowView: 2,
      ReaderPanelView: 1,
      ArticleContentView: 1,
    })
  })

  it('a sync tick leaves the Customize tab alone', () => {
    const customize = run(reading(), [
      { _tag: 'OpenDialog', dialog: { _tag: 'Settings', tab: 'customize' } },
    ])
    expect(customize.redrawn).toEqual({
      // Its settings button shows the settings open
      TopBarView: 1,
      DialogView: 1,
      ThemeSettingsView: 1,
    })
    expect(
      run(customize.model, [{ _tag: 'SyncTick', at: Date.now() }]).redrawn,
    ).toEqual({ DialogView: 1 })
  })

  it('making the id and kind of this device redraws only the dialog showing its devices', () => {
    const before = reading()
    const model: Model = {
      ...before,
      settingsSync: {
        ...before.settingsSync,
        device: null,
      },
    }
    const told: Msg = {
      _tag: 'SettingsSync',
      msg: {
        _tag: 'DeviceMade',
        device: { id: 'mac-id', name: 'Mac', kind: 'computer' },
      },
    }
    expect(run(model, [told]).redrawn).toEqual({})
    const settings = run(model, [
      { _tag: 'OpenDialog', dialog: { _tag: 'Settings', tab: 'profile' } },
    ])
    expect(run(settings.model, [told]).redrawn).toEqual({ DialogView: 1 })
  })
})
