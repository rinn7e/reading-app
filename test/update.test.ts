/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { describe, expect, it } from 'vitest'

import { type ParsedItem } from '../src/common/feed/parse'
import { type Article, type Feed, articleIdOf } from '../src/common/type/feed'
import { layoutWith } from '../src/layout/layout'
import { type Model, type Msg } from '../src/type'
import {
  MAX_ARTICLES_PER_FEED,
  STALE_MS,
  articleText,
  isStale,
  mergeFetched,
  modelWith,
  unreadCount,
  update,
  visibleArticles,
} from '../src/update'

const FEED = 'https://a.example/feed.xml'
const OTHER = 'https://b.example/feed.xml'

const item = (n: number, published: number | null = n * 1000): ParsedItem => ({
  guid: `g${n}`,
  title: `Item ${n}`,
  link: `https://a.example/${n}`,
  summary: '',
  content: '',
  published,
})

const feed = (url: string, title: string): Feed => ({
  url,
  title,
  siteUrl: null,
  addedAt: 0,
  lastFetchedAt: 0,
  error: null,
})

const article = (feedUrl: string, n: number, read = false): Article => ({
  id: articleIdOf(feedUrl, `g${n}`),
  feedUrl,
  title: `Item ${n}`,
  link: null,
  summary: '',
  published: n * 1000,
  fetchedAt: 0,
  read,
})

const ready: Model = {
  ...modelWith(layoutWith(null)),
  load: { _tag: 'Ready' },
  feeds: [feed(FEED, 'A'), feed(OTHER, 'B')],
  articles: [article(FEED, 1), article(FEED, 2, true), article(OTHER, 3)],
}

const step = (model: Model, msg: Msg) => update(msg, model)[0]

describe('merging a feed read from the web', () => {
  it('adds new items unread and keeps what was read', () => {
    const before = [article(FEED, 1, true), article(OTHER, 9)]
    const merged = mergeFetched(before, FEED, [item(1), item(2)], 5000)
    const byId = new Map(merged.articles.map((a) => [a.id, a]))
    expect(byId.get(articleIdOf(FEED, 'g1'))?.read).toBe(true)
    expect(byId.get(articleIdOf(FEED, 'g2'))).toMatchObject({
      read: false,
      fetchedAt: 5000,
    })
    // The other feed is left alone
    expect(byId.has(articleIdOf(OTHER, 'g9'))).toBe(true)
    // Only what is new or changed is saved
    expect(merged.changed.map((a) => a.id)).toContain(articleIdOf(FEED, 'g2'))
  })

  it('keeps the newest of a feed and drops the rest', () => {
    const items = Array.from({ length: MAX_ARTICLES_PER_FEED + 5 }, (_, n) =>
      item(n + 1),
    )
    const merged = mergeFetched([], FEED, items, 0)
    expect(merged.articles).toHaveLength(MAX_ARTICLES_PER_FEED)
    expect(merged.removedIds).toHaveLength(5)
    expect(merged.removedIds).toContain(articleIdOf(FEED, 'g1'))
  })

  it('reads a feed again once it is stale', () => {
    expect(isStale({ ...feed(FEED, 'A'), lastFetchedAt: null }, 0)).toBe(true)
    expect(isStale(feed(FEED, 'A'), STALE_MS + 1)).toBe(true)
    expect(isStale(feed(FEED, 'A'), STALE_MS - 1)).toBe(false)
  })
})

describe('reading articles', () => {
  it('shows all, unread or one feed, newest first', () => {
    expect(visibleArticles(ready).map((a) => a.title)).toEqual([
      'Item 3',
      'Item 2',
      'Item 1',
    ])
    const unread = step(ready, {
      _tag: 'Select',
      selection: { _tag: 'Unread' },
    })
    expect(visibleArticles(unread).map((a) => a.title)).toEqual([
      'Item 3',
      'Item 1',
    ])
    const oneFeed = step(ready, {
      _tag: 'Select',
      selection: { _tag: 'Feed', url: FEED },
    })
    expect(visibleArticles(oneFeed)).toHaveLength(2)
  })

  it('marks an opened article read, and toggles it back', () => {
    const id = articleIdOf(FEED, 'g1')
    const opened = step(ready, { _tag: 'SelectArticle', id })
    expect(opened.selectedArticle).toBe(id)
    expect(unreadCount(opened, FEED)).toBe(0)
    expect(unreadCount(step(opened, { _tag: 'ToggleRead', id }), FEED)).toBe(1)
  })

  it('in focus, floats the articles of a picked feed, and closes on an article', () => {
    const focused = step(
      step(ready, { _tag: 'Layout', msg: { _tag: 'ToggleFocus' } }),
      { _tag: 'Layout', msg: { _tag: 'TogglePanel', panel: 'feeds' } },
    )
    const picked = step(focused, {
      _tag: 'Select',
      selection: { _tag: 'Feed', url: FEED },
    })
    expect(picked.layout.floatingSides).toContain('articles')
    const read = step(picked, {
      _tag: 'SelectArticle',
      id: articleIdOf(FEED, 'g1'),
    })
    expect(read.layout.floatingSides).toEqual([])
  })

  it('marks every article on screen read, and only those', () => {
    const oneFeed = step(ready, {
      _tag: 'Select',
      selection: { _tag: 'Feed', url: FEED },
    })
    const done = step(oneFeed, { _tag: 'MarkAllRead' })
    expect(unreadCount(done, FEED)).toBe(0)
    expect(unreadCount(done, OTHER)).toBe(1)
  })
})

describe('following feeds', () => {
  it('refuses an address it cannot read, and a feed followed already', () => {
    expect(
      step({ ...ready, addUrl: '   ' }, { _tag: 'AddSubmitted' }).adding,
    ).toEqual({ _tag: 'Failed', error: 'Type the address of a feed or a site' })
    expect(
      step({ ...ready, addUrl: 'a.example/feed.xml' }, { _tag: 'AddSubmitted' })
        .adding,
    ).toEqual({ _tag: 'Failed', error: 'You follow this feed already' })
    expect(
      step({ ...ready, addUrl: 'c.example' }, { _tag: 'AddSubmitted' }).adding,
    ).toEqual({ _tag: 'Adding' })
  })

  it('adds a feed with its articles and opens it', () => {
    const url = 'https://c.example/rss'
    const added = step(
      { ...ready, adding: { _tag: 'Adding' }, addUrl: 'c.example' },
      {
        _tag: 'FeedAdded',
        loaded: {
          url,
          feed: { title: 'C', siteUrl: 'https://c.example/', items: [item(7)] },
        },
        at: 42,
      },
    )
    expect(added.feeds.map((f) => f.title)).toEqual(['A', 'B', 'C'])
    expect(added.selection).toEqual({ _tag: 'Feed', url })
    expect(added.addUrl).toBe('')
    expect(unreadCount(added, url)).toBe(1)
  })

  it('keeps a feed that failed, with its reason', () => {
    const failed = step(
      { ...ready, fetching: [FEED] },
      { _tag: 'FeedFailed', url: FEED, error: 'answered 500', at: 9 },
    )
    expect(failed.feeds[0]).toMatchObject({ error: 'answered 500' })
    expect(failed.fetching).toEqual([])
  })

  it('removes a feed with its articles', () => {
    const removed = step(
      { ...ready, selection: { _tag: 'Feed', url: FEED } },
      { _tag: 'RemoveFeed', url: FEED },
    )
    expect(removed.feeds.map((f) => f.url)).toEqual([OTHER])
    expect(removed.articles.every((a) => a.feedUrl === OTHER)).toBe(true)
    expect(removed.selection).toEqual({ _tag: 'All' })
  })

  it('imports the feeds of an OPML file not followed yet, and reads them', () => {
    const imported = step(ready, {
      _tag: 'OpmlRead',
      subscriptions: [
        { url: FEED, title: 'A again' },
        { url: 'https://d.example/rss', title: 'D' },
      ],
      at: 1,
    })
    expect(imported.feeds.map((f) => f.title)).toEqual(['A', 'B', 'D'])
    expect(imported.fetching).toEqual(['https://d.example/rss'])
    expect(
      step(ready, {
        _tag: 'OpmlRead',
        subscriptions: [{ url: FEED, title: 'A' }],
        at: 1,
      }).notice,
    ).toBe('Every feed of this file is followed already')
  })
})

describe('copying an article', () => {
  it('copies its title, feed and link, and its text in paragraphs', () => {
    const copied = articleText(
      {
        ...article(FEED, 1),
        title: 'A title',
        link: 'https://a.example/1',
        content:
          '<p>First <b>bold</b>   line.</p><blockquote><p>Quoted</p></blockquote><ul><li>One</li><li>Two</li></ul>',
      },
      'A',
    )
    expect(copied).toBe(
      'A title\n\nA · https://a.example/1\n\nFirst bold line.\n\nQuoted\n\nOne\n\nTwo',
    )
  })

  it('copies the summary of an article with no content', () => {
    expect(
      articleText({ ...article(FEED, 1), title: 'T', summary: 'Short' }, ''),
    ).toBe('T\n\nShort')
  })
})

describe('syncing with the other devices', () => {
  const KEY = 'acid-acorn-abacus-agent-alarm-album'
  const syncing: Model = {
    ...ready,
    sync: {
      _tag: 'KeyOn',
      key: KEY,
      showKey: false,
      copied: false,
      status: { _tag: 'Syncing' },
      again: false,
      deleting: false,
    },
  }

  it('takes in the feeds, removals and marks of the others', () => {
    const later = Date.now() + 1000
    const pulled = step(syncing, {
      _tag: 'SyncPulled',
      at: later,
      pulled: {
        version: 3,
        snapshot: {
          v: 1,
          feeds: {
            'https://new.example/feed': {
              title: 'New',
              siteUrl: null,
              addedAt: later - 10,
              removedAt: null,
            },
            [OTHER]: {
              title: 'B',
              siteUrl: null,
              addedAt: 0,
              removedAt: later - 5,
            },
          },
          read: { [articleIdOf(FEED, 'g1')]: [1, later - 1] },
        },
      },
    })
    expect(pulled.feeds.map((f) => f.url).sort()).toEqual(
      [FEED, 'https://new.example/feed'].sort(),
    )
    expect(pulled.fetching).toContain('https://new.example/feed')
    expect(pulled.articles.some((a) => a.feedUrl === OTHER)).toBe(false)
    expect(
      pulled.articles.find((a) => a.id === articleIdOf(FEED, 'g1'))?.read,
    ).toBe(true)
    expect(pulled.feedRemovals[OTHER]).toBe(later - 5)
  })

  it('ends the sync when the server has nothing new, and runs a queued one', () => {
    const now = Date.now()
    const asked = step(syncing, { _tag: 'SyncNow' })
    expect(asked.sync).toMatchObject({ again: true })
    const pushed = step(asked, {
      _tag: 'SyncPushed',
      pushed: { _tag: 'Stored', version: 4 },
      at: now,
    })
    // The queued sync starts at once
    expect(pushed.sync).toMatchObject({
      status: { _tag: 'Syncing' },
      again: false,
    })
    expect(
      step(syncing, { _tag: 'SyncRunFailed', error: 'Cannot reach' }).sync,
    ).toMatchObject({ status: { _tag: 'Failed', error: 'Cannot reach' } })
  })

  it('starts a sync only after the last change of a burst', () => {
    const idle: Model = {
      ...syncing,
      sync: { ...syncing.sync, status: { _tag: 'Idle' } } as Model['sync'],
      syncSeq: 2,
    }
    expect(step(idle, { _tag: 'SyncDue', seq: 1 })).toBe(idle)
    expect(step(idle, { _tag: 'SyncDue', seq: 2 }).sync).toMatchObject({
      status: { _tag: 'Syncing' },
    })
  })
})
