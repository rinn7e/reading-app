/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { floatingSidesOf, layoutWith } from 'reader-ui/layout/layout'
import { describe, expect, it } from 'vitest'

import { LAYOUT } from '../src/app'
import { type ParsedItem } from '../src/common/feed/parse'
import { type Article, type Feed, articleIdOf } from '../src/common/type/feed'
import { type SyncStatus, isSyncing } from '../src/sync/sync'
import { ADD_FEED_DIALOG, type Model, type Msg } from '../src/type'
import {
  MAX_ARTICLES_PER_FEED,
  STALE_MS,
  SYNC_FRESH_MS,
  articleText,
  isStale,
  libraryOf,
  mergeFetched,
  modelWith,
  unreadCount,
  update,
  visibleArticles,
} from '../src/update'
import { keyOf } from './sync-key'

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
  ...modelWith(layoutWith(null, LAYOUT)),
  load: {
    _tag: 'Ready',
    library: {
      feeds: [feed(FEED, 'A'), feed(OTHER, 'B')],
      articles: [article(FEED, 1), article(FEED, 2, true), article(OTHER, 3)],
      readMarks: {},
      feedRemovals: {},
    },
  },
}

// The form that adds a feed, open with an address typed
const typing = (url: string): Model => ({
  ...ready,
  dialog: { ...ADD_FEED_DIALOG, url },
})

const addingOf = (model: Model) =>
  model.dialog?._tag === 'AddFeed' ? model.dialog.adding : null

const step = (model: Model, msg: Msg) => update(msg, model)[0]

describe('reading the library kept on this device', () => {
  it('holds it once read, and reads the stale feeds again', () => {
    const loading: Model = {
      ...modelWith(layoutWith(null, LAYOUT)),
      // A place of the URL that is not kept here
      selection: { _tag: 'Feed', url: 'https://gone.example/feed' },
      selectedArticle: { id: 'gone', copied: false },
    }
    const mark = { id: articleIdOf(FEED, 'g1'), read: true, at: 5 }
    const loaded = step(loading, {
      _tag: 'Loaded',
      stored: {
        feeds: [feed(OTHER, 'B'), { ...feed(FEED, 'A'), lastFetchedAt: null }],
        articles: [article(FEED, 1, true)],
        readMarks: [mark],
        feedRemovals: [{ url: 'https://gone.example/feed', at: 3 }],
      },
      at: STALE_MS - 1,
    })
    expect(loaded.load).toEqual({
      _tag: 'Ready',
      library: {
        feeds: [{ ...feed(FEED, 'A'), lastFetchedAt: null }, feed(OTHER, 'B')],
        articles: [article(FEED, 1, true)],
        readMarks: { [mark.id]: mark },
        feedRemovals: { 'https://gone.example/feed': 3 },
      },
    })
    // Only the feed never read is stale
    expect(loaded.fetching).toEqual([FEED])
    expect(loaded.selection).toEqual({ _tag: 'All' })
    expect(loaded.selectedArticle).toBeNull()
  })
})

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
    expect(opened.selectedArticle).toEqual({ id, copied: false })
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
    expect(floatingSidesOf(picked.layout)).toContain('articles')
    const read = step(picked, {
      _tag: 'SelectArticle',
      id: articleIdOf(FEED, 'g1'),
    })
    expect(floatingSidesOf(read.layout)).toEqual([])
  })

  it('shows a copy only on the article it was made of', () => {
    const id = articleIdOf(FEED, 'g1')
    const opened = step(ready, { _tag: 'SelectArticle', id })
    expect(step(opened, { _tag: 'ArticleCopied', id }).selectedArticle).toEqual(
      { id, copied: true },
    )
    // A copy that ends after another article was opened
    expect(
      step(opened, { _tag: 'ArticleCopied', id: articleIdOf(FEED, 'g2') })
        .selectedArticle,
    ).toEqual({ id, copied: false })
  })

  it('keeps the copy of the article shown when the URL lands on it again', () => {
    const id = articleIdOf(FEED, 'g1')
    const copied = step(step(ready, { _tag: 'SelectArticle', id }), {
      _tag: 'ArticleCopied',
      id,
    })
    expect(
      step(copied, {
        _tag: 'UrlChanged',
        appUrl: { selection: { _tag: 'All' }, article: id },
      }).selectedArticle,
    ).toEqual({ id, copied: true })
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
    expect(addingOf(step(typing('   '), { _tag: 'AddSubmitted' }))).toEqual({
      _tag: 'Failed',
      error: 'Type the address of a feed or a site',
    })
    expect(
      addingOf(step(typing('a.example/feed.xml'), { _tag: 'AddSubmitted' })),
    ).toEqual({ _tag: 'Failed', error: 'You follow this feed already' })
    expect(
      addingOf(step(typing('c.example'), { _tag: 'AddSubmitted' })),
    ).toEqual({ _tag: 'Adding' })
  })

  it('opens the form empty, and keeps it only while its dialog is open', () => {
    const typed = step(
      step(ready, { _tag: 'OpenDialog', dialog: { _tag: 'AddFeed' } }),
      { _tag: 'AddUrlChanged', url: 'c.example' },
    )
    expect(typed.dialog).toEqual({ ...ADD_FEED_DIALOG, url: 'c.example' })
    const closed = step(typed, { _tag: 'CloseDialog' })
    expect(step(closed, { _tag: 'AddUrlChanged', url: 'x' })).toBe(closed)
    expect(
      step(closed, { _tag: 'OpenDialog', dialog: { _tag: 'AddFeed' } }).dialog,
    ).toEqual(ADD_FEED_DIALOG)
  })

  it('tells the form when the address led to a feed followed already', () => {
    const adding: Model = {
      ...ready,
      dialog: { _tag: 'AddFeed', url: 'a.example', adding: { _tag: 'Adding' } },
    }
    const loaded = {
      url: FEED,
      feed: { title: 'A', siteUrl: null, items: [] },
    }
    expect(
      addingOf(step(adding, { _tag: 'FeedAdded', loaded, at: 1 })),
    ).toEqual({ _tag: 'Failed', error: 'You follow this feed already' })
    expect(
      addingOf(step(adding, { _tag: 'AddFailed', error: 'answered 404' })),
    ).toEqual({ _tag: 'Failed', error: 'answered 404' })
    // A failure that comes once the dialog is closed has no form to tell
    expect(step(ready, { _tag: 'AddFailed', error: 'answered 404' })).toBe(
      ready,
    )
  })

  it('changes nothing of the library before it is read', () => {
    const loading = modelWith(layoutWith(null, LAYOUT))
    expect(
      addingOf(
        step(
          { ...loading, dialog: { ...ADD_FEED_DIALOG, url: 'c.example' } },
          { _tag: 'AddSubmitted' },
        ),
      ),
    ).toEqual({ _tag: 'Failed', error: 'Your feeds are not read yet' })
    expect(step(loading, { _tag: 'MarkAllRead' })).toBe(loading)
    expect(
      step(loading, { _tag: 'OpmlRead', subscriptions: [], at: 1 }).notice,
    ).toBe('Your feeds are not read yet')
  })

  it('adds a feed with its articles and opens it', () => {
    const url = 'https://c.example/rss'
    const added = step(
      {
        ...ready,
        dialog: {
          _tag: 'AddFeed',
          url: 'c.example',
          adding: { _tag: 'Adding' },
        },
      },
      {
        _tag: 'FeedAdded',
        loaded: {
          url,
          feed: {
            title: 'Aa',
            siteUrl: 'https://c.example/',
            items: [item(7)],
          },
        },
        at: 42,
      },
    )
    // In its place by title, not last
    expect(libraryOf(added).feeds.map((f) => f.title)).toEqual(['A', 'Aa', 'B'])
    expect(added.selection).toEqual({ _tag: 'Feed', url })
    expect(added.dialog).toBeNull()
    expect(unreadCount(added, url)).toBe(1)
  })

  it('keeps a feed that failed, with its reason', () => {
    const failed = step(
      { ...ready, fetching: [FEED] },
      { _tag: 'FeedFailed', url: FEED, error: 'answered 500', at: 9 },
    )
    expect(libraryOf(failed).feeds[0]).toMatchObject({ error: 'answered 500' })
    expect(failed.fetching).toEqual([])
  })

  it('removes a feed with its articles', () => {
    const removed = step(
      { ...ready, selection: { _tag: 'Feed', url: FEED } },
      { _tag: 'RemoveFeed', url: FEED },
    )
    expect(libraryOf(removed).feeds.map((f) => f.url)).toEqual([OTHER])
    expect(libraryOf(removed).articles.every((a) => a.feedUrl === OTHER)).toBe(
      true,
    )
    expect(removed.selection).toEqual({ _tag: 'All' })
  })

  it('closes the article shown when its feed goes, and only then', () => {
    const shownOf = (id: string) =>
      step(step(ready, { _tag: 'SelectArticle', id }), {
        _tag: 'RemoveFeed',
        url: FEED,
      }).selectedArticle
    expect(shownOf(articleIdOf(FEED, 'g1'))).toBeNull()
    expect(shownOf(articleIdOf(OTHER, 'g3'))).toEqual({
      id: articleIdOf(OTHER, 'g3'),
      copied: false,
    })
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
    expect(libraryOf(imported).feeds.map((f) => f.title)).toEqual([
      'A',
      'B',
      'D',
    ])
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
  const KEY = keyOf('acid-acorn-abacus-agent-alarm-album')
  const syncing: Model = {
    ...ready,
    sync: {
      _tag: 'KeyOn',
      key: KEY,
      showKey: false,
      copied: false,
      status: { _tag: 'Syncing', again: false },
      deletion: { _tag: 'None' },
      replacing: false,
    },
  }

  it('replaces this device with the synced data after a join with Replace', () => {
    const later = Date.now() + 1000
    const joining: Model = {
      ...syncing,
      sync: { ...syncing.sync, replacing: true } as Model['sync'],
    }
    const pulled = step(joining, {
      _tag: 'SyncPulled',
      at: later,
      pulled: {
        version: 1,
        snapshot: {
          v: 2,
          feeds: {
            'https://new.example/feed': {
              title: 'New',
              siteUrl: null,
              addedAt: later - 10,
              removedAt: null,
            },
          },
          read: {},
          profile: { name: 'Work', seed: 9, at: 5 },
        },
      },
    })
    const library = libraryOf(pulled)
    // Only the synced feed: the ones of this device are gone, articles too
    expect(library.feeds.map((f) => f.url)).toEqual([
      'https://new.example/feed',
    ])
    expect(library.articles).toEqual([])
    expect(pulled.profile).toMatchObject({ name: 'Work', seed: 9 })
    expect(pulled.sync).toMatchObject({ replacing: false })
  })

  it('takes the synced name with Replace, even a random one', () => {
    const joining: Model = {
      ...syncing,
      profile: { name: 'Mine', seed: 1, introduced: true, changedAt: 999 },
      sync: { ...syncing.sync, replacing: true } as Model['sync'],
    }
    const pulled = step(joining, {
      _tag: 'SyncPulled',
      at: Date.now(),
      pulled: {
        version: 1,
        snapshot: {
          v: 2,
          feeds: {},
          read: {},
          profile: { name: 'Gentle Tiger', seed: 4, at: 0 },
        },
      },
    })
    expect(pulled.profile).toMatchObject({ name: 'Gentle Tiger', seed: 4 })
  })

  it('merges a join with Replace when nothing is synced yet', () => {
    const joining: Model = {
      ...syncing,
      sync: { ...syncing.sync, replacing: true } as Model['sync'],
    }
    const pulled = step(joining, {
      _tag: 'SyncPulled',
      at: Date.now(),
      pulled: { version: null, snapshot: null },
    })
    expect(libraryOf(pulled).feeds).toEqual(libraryOf(ready).feeds)
    expect(pulled.sync).toMatchObject({ replacing: false })
  })

  it('takes in the feeds, removals and marks of the others', () => {
    const later = Date.now() + 1000
    const pulled = step(syncing, {
      _tag: 'SyncPulled',
      at: later,
      pulled: {
        version: 3,
        snapshot: {
          v: 2,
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
          profile: { name: 'Work', seed: 9, at: later - 2 },
        },
      },
    })
    const library = libraryOf(pulled)
    // The name chosen on the other device, later than this one's
    expect(pulled.profile).toMatchObject({
      name: 'Work',
      seed: 9,
      changedAt: later - 2,
    })
    expect(library.feeds.map((f) => f.url).sort()).toEqual(
      [FEED, 'https://new.example/feed'].sort(),
    )
    expect(pulled.fetching).toContain('https://new.example/feed')
    expect(library.articles.some((a) => a.feedUrl === OTHER)).toBe(false)
    expect(
      library.articles.find((a) => a.id === articleIdOf(FEED, 'g1'))?.read,
    ).toBe(true)
    expect(library.feedRemovals[OTHER]).toBe(later - 5)
  })

  it('runs a queued sync even when a delete from the server failed meanwhile', () => {
    const queued = step(syncing, { _tag: 'SyncNow' })
    const refused = step(queued, {
      _tag: 'Sync',
      msg: { _tag: 'DeleteFailed', error: 'Cannot reach' },
    })
    const pushed = step(refused, {
      _tag: 'SyncPushed',
      pushed: { _tag: 'Stored', version: 4 },
      at: Date.now(),
    })
    expect(pushed.sync).toMatchObject({
      status: { _tag: 'Syncing', again: false },
    })
  })

  it('ends the sync when the server has nothing new, and runs a queued one', () => {
    const now = Date.now()
    const asked = step(syncing, { _tag: 'SyncNow' })
    expect(asked.sync).toMatchObject({
      status: { _tag: 'Syncing', again: true },
    })
    const pushed = step(asked, {
      _tag: 'SyncPushed',
      pushed: { _tag: 'Stored', version: 4 },
      at: now,
    })
    // The queued sync starts at once
    expect(pushed.sync).toMatchObject({
      status: { _tag: 'Syncing', again: false },
    })
    expect(
      step(syncing, { _tag: 'SyncRunFailed', error: 'Cannot reach' }).sync,
    ).toMatchObject({ status: { _tag: 'Failed', error: 'Cannot reach' } })
  })

  it('starts a sync only after the last change of a burst', () => {
    const idle: Model = {
      ...syncing,
      sync: {
        _tag: 'KeyOn',
        key: KEY,
        showKey: false,
        copied: false,
        status: { _tag: 'Idle' },
        deletion: { _tag: 'None' },
        replacing: false,
      },
      syncSeq: 2,
    }
    expect(step(idle, { _tag: 'SyncDue', seq: 1 })).toBe(idle)
    expect(step(idle, { _tag: 'SyncDue', seq: 2 }).sync).toMatchObject({
      status: { _tag: 'Syncing' },
    })
  })

  it('syncs now and then, unless one ran a moment ago or runs', () => {
    const synced = (status: SyncStatus): Model => ({
      ...syncing,
      sync: {
        _tag: 'KeyOn',
        key: KEY,
        showKey: false,
        copied: false,
        status,
        deletion: { _tag: 'None' },
        replacing: false,
      },
    })
    const startsAt = (model: Model, at: number) =>
      isSyncing(step(model, { _tag: 'SyncTick', at }).sync)
    const fresh = synced({ _tag: 'Synced', at: 1000 })
    expect(
      step(fresh, { _tag: 'SyncTick', at: 1000 + SYNC_FRESH_MS - 1 }),
    ).toBe(fresh)
    expect(startsAt(fresh, 1000 + SYNC_FRESH_MS)).toBe(true)
    expect(step(syncing, { _tag: 'SyncTick', at: 0 })).toBe(syncing)
    expect(startsAt(synced({ _tag: 'Idle' }), 0)).toBe(true)
    expect(startsAt(synced({ _tag: 'Failed', error: 'x' }), 0)).toBe(true)
  })
})

describe('the settings dialog', () => {
  it('opens on a tab, and moves between its tabs', () => {
    const open = step(ready, {
      _tag: 'OpenDialog',
      dialog: { _tag: 'Settings', tab: 'customize' },
    })
    expect(open.dialog).toEqual({ _tag: 'Settings', tab: 'customize' })
    expect(open.profile.introduced).toBe(true)
    // Opening the settings asks the Worker for its release, once it answers
    expect(open.workerVersion).toEqual({ _tag: 'Loading' })
    const known = step(open, {
      _tag: 'WorkerVersionLoaded',
      deployed: { version: '0.1.0', commit: null },
    })
    expect(known.workerVersion._tag).toBe('Known')
    expect(
      step(known, {
        _tag: 'OpenDialog',
        dialog: { _tag: 'Settings', tab: 'profile' },
      }).workerVersion,
    ).toBe(known.workerVersion)
    expect(
      step(open, { _tag: 'ShowSettingsTab', tab: 'profile' }).dialog,
    ).toEqual({ _tag: 'Settings', tab: 'profile' })
    // With no settings open, a tab opens nothing
    expect(step(ready, { _tag: 'ShowSettingsTab', tab: 'profile' })).toBe(ready)
  })
})
