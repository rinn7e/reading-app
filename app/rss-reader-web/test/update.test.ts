/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { floatingSidesOf, layoutWith } from 'reader-ui/layout/layout'
import {
  DESKTOP,
  initOverlay,
  overlayUpdate,
  surfaceOf,
} from 'reader-ui/overlay/overlay'
import { ASIDE_KEY } from 'reader-ui/profile/profile'
import { AccountDeletedError } from 'reader-ui/sync/remote'
import { EMPTY_SETTINGS_BOX } from 'reader-ui/sync/settings'
import { showToast } from 'reader-ui/toast/toast'
import { type Cmd } from 'tea-cup-fp'
import { describe, expect, it, vi } from 'vitest'

import { LAYOUT, STORE } from '../src/app'
import { parseOpml, toOpml } from '../src/common/feed/opml'
import { type ParsedItem } from '../src/common/feed/parse'
import {
  type Article,
  type Feed,
  type Folder,
  articleIdOf,
} from '../src/common/type/feed'
import { feedsPanelProps } from '../src/panel/feeds'
import { CURRENT_SCHEMA_VERSION } from '../src/storage/schema'
import { type SyncStatus, isSyncing } from '../src/sync/sync'
import {
  ADD_FEED_DIALOG,
  DIALOG_OVERLAY,
  type Dialog,
  type Model,
  type Msg,
  dialogOf,
} from '../src/type'
import {
  MAX_ARTICLES_PER_FEED,
  STALE_MS,
  SYNC_FRESH_MS,
  articleText,
  decodeClosedFolders,
  exportedFeeds,
  feedDragOf,
  feedsIn,
  init,
  isStale,
  libraryOf,
  localSnapshot,
  mergeFetched,
  modelWith,
  runFailed,
  unreadCounts,
  update,
  visibleArticles,
} from '../src/update'
import { keyOf } from './sync-key'

const FEED = 'https://a.example/feed.xml'
const OTHER = 'https://b.example/feed.xml'

// The unread articles of a feed, as its row of the Feeds panel counts them
const unreadOf = (model: Model, url: string): number =>
  unreadCounts(libraryOf(model)).get(url) ?? 0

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
      folders: [],
      folderRemovals: {},
    },
  },
}

// A dialog open, as `OpenDialog` shows it on a desktop
const shownDialog = (dialog: Dialog) =>
  overlayUpdate<Dialog, never>(
    { _tag: 'Open', item: dialog, screen: DESKTOP, skipAnimation: true },
    initOverlay(DIALOG_OVERLAY),
  )[0]

// The form that adds a feed, open with an address typed
const typing = (url: string): Model => ({
  ...ready,
  dialog: shownDialog({ ...ADD_FEED_DIALOG, url }),
})

const addingOf = (model: Model) => {
  const dialog = dialogOf(model)
  return dialog?._tag === 'AddFeed' ? dialog.adding : null
}

const step = (model: Model, msg: Msg) => update(msg, model)[0]

// The messages a command sends back, once its tasks have run
const messagesOf = async (cmd: Cmd<Msg>): Promise<Msg[]> => {
  const sent: Msg[] = []
  cmd.execute((msg) => sent.push(msg))
  await new Promise((done) => setTimeout(done, 0))
  return sent
}

describe('reading the library kept on this device', () => {
  it('holds it once read, and reads the stale feeds again', () => {
    const loading: Model = {
      ...modelWith(layoutWith(null, LAYOUT)),
      // A place of the URL that is not kept here
      selection: { _tag: 'Feed', url: 'https://gone.example/feed' },
      selectedArticle: { id: 'gone', copied: false, marks: [] },
    }
    const mark = { id: articleIdOf(FEED, 'g1'), read: true, at: 5 }
    const loaded = step(loading, {
      _tag: 'Loaded',
      stored: {
        feeds: [feed(OTHER, 'B'), { ...feed(FEED, 'A'), lastFetchedAt: null }],
        articles: [article(FEED, 1, true)],
        readMarks: [mark],
        feedRemovals: [{ url: 'https://gone.example/feed', at: 3 }],
        folders: [],
        folderRemovals: [],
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
        folders: [],
        folderRemovals: {},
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
    expect(opened.selectedArticle).toEqual({ id, copied: false, marks: [] })
    expect(unreadOf(opened, FEED)).toBe(0)
    expect(unreadOf(step(opened, { _tag: 'ToggleRead', id }), FEED)).toBe(1)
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
      { id, copied: true, marks: [] },
    )
    // A copy that ends after another article was opened
    expect(
      step(opened, { _tag: 'ArticleCopied', id: articleIdOf(FEED, 'g2') })
        .selectedArticle,
    ).toEqual({ id, copied: false, marks: [] })
  })

  it('says the feeds were exported once the file is written', async () => {
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: () => 'blob:feeds',
      revokeObjectURL: () => undefined,
    })
    // jsdom does not follow the link of the download
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined)
    const sent: Msg[] = []
    update({ _tag: 'ExportOpml' }, ready)[1].execute((msg) => sent.push(msg))
    await new Promise((done) => setTimeout(done, 0))
    vi.unstubAllGlobals()
    expect(click).toHaveBeenCalledTimes(1)
    click.mockRestore()
    expect(sent).toEqual([
      { _tag: 'Toast', msg: showToast('Feeds exported', 'Done') },
    ])
  })

  it('answers a copy of an article with a toast, or says why it failed', async () => {
    const id = articleIdOf(FEED, 'g1')
    const opened = step(ready, { _tag: 'SelectArticle', id })
    const copied = step(opened, { _tag: 'ArticleCopied', id })
    expect(copied.toast.toast?.text).toBe('Article copied')
    expect(copied.toast.toast?.tone).toBe('Done')
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: {
        writeText: () => Promise.reject(new Error('Write permission denied')),
        write: () => Promise.reject(new Error('Write permission denied')),
      },
    })
    const sent: Msg[] = []
    update({ _tag: 'CopyArticle', id }, opened)[1].execute((msg) =>
      sent.push(msg),
    )
    await new Promise((done) => setTimeout(done, 0))
    vi.unstubAllGlobals()
    expect(sent).toEqual([
      {
        _tag: 'Toast',
        msg: showToast(
          'Could not copy the article (Write permission denied)',
          'Failed',
        ),
      },
    ])
    // Told by the toast, not the notice
    const failed = step(opened, sent[0] ?? { _tag: 'NoOp' })
    expect(failed.notice).toBeNull()
    expect(failed.toast.toast?.tone).toBe('Failed')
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
    ).toEqual({ id, copied: true, marks: [] })
  })

  it('marks every article on screen read, and only those', () => {
    const oneFeed = step(ready, {
      _tag: 'Select',
      selection: { _tag: 'Feed', url: FEED },
    })
    const done = step(oneFeed, { _tag: 'MarkAllRead' })
    expect(unreadOf(done, FEED)).toBe(0)
    expect(unreadOf(done, OTHER)).toBe(1)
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
    expect(dialogOf(typed)).toEqual({ ...ADD_FEED_DIALOG, url: 'c.example' })
    const closed = step(typed, { _tag: 'CloseDialog' })
    expect(step(closed, { _tag: 'AddUrlChanged', url: 'x' })).toBe(closed)
    expect(
      dialogOf(
        step(closed, { _tag: 'OpenDialog', dialog: { _tag: 'AddFeed' } }),
      ),
    ).toEqual(ADD_FEED_DIALOG)
  })

  it('tells the form when the address led to a feed followed already', () => {
    const adding: Model = {
      ...ready,
      dialog: shownDialog({
        _tag: 'AddFeed',
        url: 'a.example',
        adding: { _tag: 'Adding' },
      }),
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
          {
            ...loading,
            dialog: shownDialog({ ...ADD_FEED_DIALOG, url: 'c.example' }),
          },
          { _tag: 'AddSubmitted' },
        ),
      ),
    ).toEqual({ _tag: 'Failed', error: 'Your feeds are not read yet' })
    expect(step(loading, { _tag: 'MarkAllRead' })).toBe(loading)
    expect(
      step(loading, {
        _tag: 'OpmlRead',
        subscriptions: [],
        folderIds: {},
        at: 1,
      }).notice,
    ).toBe('Your feeds are not read yet')
  })

  it('adds a feed with its articles and opens it', () => {
    const url = 'https://c.example/rss'
    const added = step(
      {
        ...ready,
        dialog: shownDialog({
          _tag: 'AddFeed',
          url: 'c.example',
          adding: { _tag: 'Adding' },
        }),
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
    expect(dialogOf(added)).toBeNull()
    expect(unreadOf(added, url)).toBe(1)
  })

  it('says how many articles a refresh brought once its last feed answers', () => {
    const refreshing = step(ready, { _tag: 'RefreshAll' })
    expect(refreshing.fetching).toEqual([FEED, OTHER])
    // The first feed answers with a new article: nothing said yet
    const one = step(refreshing, {
      _tag: 'FeedFetched',
      url: FEED,
      loaded: {
        url: FEED,
        feed: { title: 'A', siteUrl: null, items: [item(1), item(9)] },
      },
      at: 10,
    })
    expect(one.toast.toast).toBeNull()
    // The last one fails: the count of the press
    const done = step(one, {
      _tag: 'FeedFailed',
      url: OTHER,
      error: 'answered 500',
      at: 11,
    })
    expect(done.toast.toast).toMatchObject({
      text: '1 new article',
      tone: 'Done',
    })
    expect(done.refreshing).toBeNull()
    // Nothing new: said too, as nothing on screen changes
    const nothing = [OTHER, FEED].reduce(
      (model, url) =>
        step(model, { _tag: 'FeedFailed', url, error: 'offline', at: 12 }),
      step(ready, { _tag: 'RefreshAll' }),
    )
    expect(nothing.toast.toast).toMatchObject({
      text: 'No new articles',
      tone: 'Info',
    })
  })

  it('says nothing for feeds read by anything but the refresh button', () => {
    const failed = step(
      { ...ready, fetching: [FEED] },
      { _tag: 'FeedFailed', url: FEED, error: 'answered 500', at: 9 },
    )
    expect(failed.toast.toast).toBeNull()
    // No feed: nothing to read, nothing waits
    const empty = step(
      {
        ...ready,
        load: { _tag: 'Ready', library: { ...libraryOf(ready), feeds: [] } },
      },
      { _tag: 'RefreshAll' },
    )
    expect(empty.refreshing).toBeNull()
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
      marks: [],
    })
  })

  it('imports the feeds of an OPML file not followed yet, and reads them', () => {
    const imported = step(ready, {
      _tag: 'OpmlRead',
      subscriptions: [
        { url: FEED, title: 'A again', folder: null },
        { url: 'https://d.example/rss', title: 'D', folder: null },
      ],
      folderIds: {},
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
        subscriptions: [{ url: FEED, title: 'A', folder: null }],
        folderIds: {},
        at: 1,
      }).toast.toast,
    ).toMatchObject({
      text: 'Every feed of this file is followed already',
      tone: 'Info',
    })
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
      replacing: false,
      joining: false,
      leaving: { _tag: 'None' },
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
          v: 5,
          feeds: {
            'https://new.example/feed': {
              title: 'New',
              siteUrl: null,
              addedAt: later - 10,
              removedAt: null,
              folder: null,
              folderAt: 0,
            },
          },
          read: {},
          profile: { name: 'Work', seed: 9, at: 5 },
          folders: {},
          settings: EMPTY_SETTINGS_BOX,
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
      profile: { name: 'Mine', seed: 1, changedAt: 999 },
      sync: { ...syncing.sync, replacing: true } as Model['sync'],
    }
    const pulled = step(joining, {
      _tag: 'SyncPulled',
      at: Date.now(),
      pulled: {
        version: 1,
        snapshot: {
          v: 5,
          feeds: {},
          read: {},
          profile: { name: 'Gentle Tiger', seed: 4, at: 0 },
          folders: {},
          settings: EMPTY_SETTINGS_BOX,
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
          v: 5,
          feeds: {
            'https://new.example/feed': {
              title: 'New',
              siteUrl: null,
              addedAt: later - 10,
              removedAt: null,
              folder: null,
              folderAt: 0,
            },
            [OTHER]: {
              title: 'B',
              siteUrl: null,
              addedAt: 0,
              removedAt: later - 5,
              folder: null,
              folderAt: 0,
            },
          },
          read: { [articleIdOf(FEED, 'g1')]: [1, later - 1] },
          profile: { name: 'Work', seed: 9, at: later - 2 },
          folders: {},
          settings: EMPTY_SETTINGS_BOX,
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

  it('runs a queued sync even when a delete of the account failed meanwhile', () => {
    const queued = step(syncing, { _tag: 'SyncNow' })
    const asked = step(queued, {
      _tag: 'Sync',
      msg: { _tag: 'LeaveAsked', leave: 'DeleteAccount' },
    })
    const deleting = step(asked, {
      _tag: 'Sync',
      msg: { _tag: 'LeaveConfirmed', anyway: false },
    })
    expect(deleting.sync).toMatchObject({ leaving: { _tag: 'Deleting' } })
    const refused = step(deleting, {
      _tag: 'Sync',
      msg: { _tag: 'LeaveFailed', error: 'Cannot reach' },
    })
    const pushed = step(refused, {
      _tag: 'SyncPushed',
      pushed: { _tag: 'Stored', version: 4 },
      at: Date.now(),
    })
    expect(pushed.sync).toMatchObject({
      status: { _tag: 'Syncing', again: false },
      leaving: {
        _tag: 'Failed',
        leave: 'DeleteAccount',
        error: 'Cannot reach',
      },
    })
  })

  it('logs out only after a last sync that sends what changed here', () => {
    const idle: Model = {
      ...syncing,
      sync: {
        ...syncing.sync,
        status: { _tag: 'Synced', at: 1 },
      } as Model['sync'],
    }
    const asked = step(idle, {
      _tag: 'Sync',
      msg: { _tag: 'LeaveAsked', leave: 'LogOut' },
    })
    const confirmed = step(asked, {
      _tag: 'Sync',
      msg: { _tag: 'LeaveConfirmed', anyway: false },
    })
    // The last sync starts: nothing is cleared yet
    expect(confirmed.sync).toMatchObject({
      leaving: { _tag: 'LastSync' },
      status: { _tag: 'Syncing', again: false },
    })
    // Something changed during it: one more sync follows before clearing
    const changed = step(confirmed, { _tag: 'SyncNow' })
    const first = step(changed, {
      _tag: 'SyncPushed',
      pushed: { _tag: 'Stored', version: 4 },
      at: 5,
    })
    expect(first.sync).toMatchObject({
      leaving: { _tag: 'LastSync' },
      status: { _tag: 'Syncing', again: false },
    })
    // The last one over: this device is cleared
    const last = step(first, {
      _tag: 'SyncPushed',
      pushed: { _tag: 'Stored', version: 5 },
      at: 6,
    })
    expect(last.sync).toMatchObject({
      leaving: { _tag: 'Clearing', leave: 'LogOut' },
    })
  })

  it('clears nothing when the last sync of a log out fails, unless asked to', () => {
    const asked = step(syncing, {
      _tag: 'Sync',
      msg: { _tag: 'LeaveAsked', leave: 'LogOut' },
    })
    const confirmed = step(asked, {
      _tag: 'Sync',
      msg: { _tag: 'LeaveConfirmed', anyway: false },
    })
    const failed = step(confirmed, {
      _tag: 'SyncRunFailed',
      error: 'Cannot reach the sync server',
    })
    expect(failed.sync).toMatchObject({
      leaving: {
        _tag: 'LastSyncFailed',
        error: 'Cannot reach the sync server',
      },
    })
    expect(
      step(failed, {
        _tag: 'Sync',
        msg: { _tag: 'LeaveConfirmed', anyway: true },
      }).sync,
    ).toMatchObject({ leaving: { _tag: 'Clearing', leave: 'LogOut' } })
  })

  it('logs out when the account was deleted on another device', () => {
    const msg = runFailed(new AccountDeletedError())
    expect(msg).toEqual({ _tag: 'Sync', msg: { _tag: 'AccountDeleted' } })
    const gone = step(syncing, msg)
    // Logged out: this device is being cleared, and the key stays until
    // the clearing removes it
    expect(gone.sync).toEqual({
      _tag: 'Off',
      joinKey: '',
      joinError: null,
      confirmReplace: false,
      leaving: { _tag: 'Clearing', leave: 'AccountGone' },
    })
    // Any other failure is said, and sync stays on
    expect(runFailed(new TypeError('fetch failed'))).toEqual({
      _tag: 'SyncRunFailed',
      error: 'Cannot reach the sync server',
    })
  })

  it('drops the answers of a sync a page out of date started before', () => {
    const outdated: Model = { ...syncing, outdated: true }
    expect(
      step(outdated, {
        _tag: 'SyncPushed',
        pushed: { _tag: 'Stored', version: 4 },
        at: 5,
      }),
    ).toEqual(outdated)
    expect(
      step(outdated, { _tag: 'Sync', msg: { _tag: 'AccountDeleted' } }),
    ).toEqual(outdated)
    expect(
      step(outdated, {
        _tag: 'SyncPulled',
        pulled: { snapshot: null, version: null },
        at: 5,
      }),
    ).toEqual(outdated)
  })

  it('syncs nothing in a page another tab made out of date', () => {
    const outdated: Model = {
      ...syncing,
      outdated: true,
      sync: {
        ...syncing.sync,
        status: { _tag: 'Synced', at: 1 },
      } as Model['sync'],
    }
    expect(step(outdated, { _tag: 'SyncNow' }).sync).toEqual(outdated.sync)
    // A log out there clears with no last sync
    const asked = step(outdated, {
      _tag: 'Sync',
      msg: { _tag: 'LeaveAsked', leave: 'LogOut' },
    })
    expect(
      step(asked, {
        _tag: 'Sync',
        msg: { _tag: 'LeaveConfirmed', anyway: false },
      }).sync,
    ).toMatchObject({ leaving: { _tag: 'Clearing', leave: 'LogOut' } })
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
        replacing: false,
        joining: false,
        leaving: { _tag: 'None' },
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
        replacing: false,
        joining: false,
        leaving: { _tag: 'None' },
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

describe('the profile of the sync account', () => {
  const KEY = keyOf('acid-acorn-abacus-agent-alarm-album')
  const chosen = { name: 'Work', seed: 9, changedAt: 50 }
  const keyOn = (joining: boolean): Model['sync'] => ({
    _tag: 'KeyOn',
    key: KEY,
    showKey: false,
    copied: false,
    status: { _tag: 'Syncing', again: false },
    replacing: false,
    joining,
    leaving: { _tag: 'None' },
  })
  const pulledWith = (
    model: Model,
    profile: { name: string; seed: number; at: number } | null,
  ) =>
    update(
      {
        _tag: 'SyncPulled',
        at: Date.now(),
        pulled: {
          version: 1,
          snapshot: {
            v: 5,
            feeds: {},
            read: {},
            profile,
            folders: {},
            settings: EMPTY_SETTINGS_BOX,
          },
        },
      },
      model,
    )

  it('is none at the start with no account, whatever is kept', () => {
    localStorage.setItem('rss-reader:schema', String(CURRENT_SCHEMA_VERSION))
    localStorage.setItem(
      'rss-reader:profile:v1',
      JSON.stringify({ name: 'Mine', seed: 2 }),
    )
    expect(init()[0].profile).toBeNull()
    localStorage.setItem(
      'rss-reader:sync:v1',
      JSON.stringify({ key: 'acid-acorn-abacus-agent-alarm-album' }),
    )
    expect(init()[0].profile).toEqual({ name: 'Mine', seed: 2, changedAt: 0 })
    localStorage.clear()
  })

  it('is made with the key when an account is created', async () => {
    const [created, cmd] = update(
      { _tag: 'Sync', msg: { _tag: 'KeyCreated', key: KEY } },
      ready,
    )
    expect(created.sync._tag).toBe('KeyOn')
    const made = (await messagesOf(cmd)).find(
      (msg) => msg._tag === 'Profile' && msg.msg._tag === 'Made',
    )
    expect(made).toBeDefined()
    const withProfile = step(created, made as Msg)
    expect(withProfile.profile).toMatchObject({ changedAt: 0 })
    // It goes to the box at the next sync
    expect(withProfile.syncSeq).toBe(created.syncSeq + 1)
  })

  it('is not made when an account is joined: it comes from the box', async () => {
    const [joined, cmd] = update(
      { _tag: 'Sync', msg: { _tag: 'JoinSubmitted', replace: false } },
      {
        ...ready,
        sync: { ...ready.sync, joinKey: KEY } as Model['sync'],
      },
    )
    expect(joined.sync).toMatchObject({ _tag: 'KeyOn', joining: true })
    expect(joined.profile).toBeNull()
    expect(
      (await messagesOf(cmd)).some(
        (msg) => msg._tag === 'Profile' && msg.msg._tag === 'Made',
      ),
    ).toBe(false)
    const [pulled] = pulledWith(
      { ...joined, sync: keyOn(true) },
      { name: 'Work', seed: 9, at: 50 },
    )
    expect(pulled.profile).toEqual(chosen)
  })

  it('is made for an account joined with none in its box', async () => {
    const [pulled, cmd] = pulledWith({ ...ready, sync: keyOn(true) }, null)
    expect(pulled.profile).toBeNull()
    const made = (await messagesOf(cmd)).find(
      (msg) => msg._tag === 'Profile' && msg.msg._tag === 'Made',
    )
    expect(step(pulled, made as Msg).profile).toMatchObject({ changedAt: 0 })
  })

  it('is taken by a device joining from the box, even a random one', () => {
    // A random profile of the box (never chosen) wins over none
    const [pulled] = pulledWith(
      { ...ready, sync: keyOn(true) },
      { name: 'Gentle Tiger', seed: 4, at: 0 },
    )
    expect(pulled.profile).toMatchObject({ name: 'Gentle Tiger', seed: 4 })
  })

  it('forgets the one set aside once the first sync of a join went well', async () => {
    const removed = vi.spyOn(STORE, 'remove').mockImplementation(() => {})
    const written = vi.spyOn(STORE, 'write').mockImplementation(() => {})
    const [pulled, pullCmd] = pulledWith(
      { ...ready, sync: keyOn(true) },
      { name: 'Work', seed: 9, at: 50 },
    )
    await messagesOf(pullCmd)
    // The account may yet refuse this device: kept until the join goes well
    expect(removed).not.toHaveBeenCalledWith(ASIDE_KEY)
    const [pushed, cmd] = update(
      {
        _tag: 'SyncPushed',
        pushed: { _tag: 'Stored', version: 2 },
        at: Date.now(),
      },
      pulled,
    )
    expect(pushed.sync).toMatchObject({ _tag: 'KeyOn', joining: false })
    expect(pushed.profile).toEqual(chosen)
    await messagesOf(cmd)
    expect(removed).toHaveBeenCalledWith(ASIDE_KEY)
    removed.mockRestore()
    written.mockRestore()
  })

  it('keeps the one set aside when a join over a box with no profile is refused', async () => {
    const removed = vi.spyOn(STORE, 'remove').mockImplementation(() => {})
    const written = vi.spyOn(STORE, 'write').mockImplementation(() => {})
    const [pulled, pullCmd] = pulledWith({ ...ready, sync: keyOn(true) }, null)
    const made = (await messagesOf(pullCmd)).find(
      (msg) => msg._tag === 'Profile' && msg.msg._tag === 'Made',
    )
    const [withMade, madeCmd] = update(made as Msg, pulled)
    expect(withMade.profile).not.toBeNull()
    await messagesOf(madeCmd)
    // Still joining: the account may yet refuse this device
    expect(removed).not.toHaveBeenCalledWith(ASIDE_KEY)
    const refused = step(withMade, {
      _tag: 'Sync',
      msg: { _tag: 'AccountDeleted' },
    })
    expect(refused.profile).toBeNull()
    removed.mockRestore()
    written.mockRestore()
  })

  it('is dropped when a join is refused after its first pull, the account deleted', () => {
    // The first pull took the profile of the account; the push then finds
    // it deleted on another device
    const [pulled] = pulledWith(
      { ...ready, sync: keyOn(true) },
      { name: 'Work', seed: 9, at: 50 },
    )
    expect(pulled.profile).toEqual(chosen)
    const refused = step(pulled, {
      _tag: 'Sync',
      msg: { _tag: 'AccountDeleted' },
    })
    expect(refused.sync).toMatchObject({
      _tag: 'Off',
      leaving: { _tag: 'None' },
    })
    expect(refused.profile).toBeNull()
  })

  it('is dropped when sync is turned off during a join not synced yet', () => {
    const joining: Model = { ...ready, sync: keyOn(true), profile: chosen }
    const off = step(joining, { _tag: 'Sync', msg: { _tag: 'TurnOff' } })
    expect(off.sync._tag).toBe('Off')
    expect(off.profile).toBeNull()
  })

  it('is set aside when sync is turned off on this device', () => {
    const on: Model = { ...ready, sync: keyOn(false), profile: chosen }
    const off = step(on, { _tag: 'Sync', msg: { _tag: 'TurnOff' } })
    expect(off.sync._tag).toBe('Off')
    expect(off.profile).toBeNull()
  })
})

describe('the dialog on the screen of the window', () => {
  it('moves to a sheet when the window becomes as narrow as a phone, and back', () => {
    const open = step(ready, {
      _tag: 'OpenDialog',
      dialog: { _tag: 'Settings', tab: 'customize' },
    })
    expect(surfaceOf(open.dialog)).toBe('Dialog')
    const phone = step(open, {
      _tag: 'Layout',
      msg: {
        _tag: 'ScreenChanged',
        screen: { phone: true, reducedMotion: false },
      },
    })
    expect(surfaceOf(phone.dialog)).toBe('BottomSheet')
    expect(dialogOf(phone)).toEqual({ _tag: 'Settings', tab: 'customize' })
    const wide = step(phone, {
      _tag: 'Layout',
      msg: { _tag: 'ScreenChanged', screen: DESKTOP },
    })
    expect(surfaceOf(wide.dialog)).toBe('Dialog')
  })
})

describe('the settings dialog', () => {
  it('opens on a tab, and moves between its tabs', () => {
    const open = step(ready, {
      _tag: 'OpenDialog',
      dialog: { _tag: 'Settings', tab: 'customize' },
    })
    expect(dialogOf(open)).toEqual({ _tag: 'Settings', tab: 'customize' })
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
      dialogOf(step(open, { _tag: 'ShowSettingsTab', tab: 'profile' })),
    ).toEqual({ _tag: 'Settings', tab: 'profile' })
    // With no settings open, a tab opens nothing
    expect(step(ready, { _tag: 'ShowSettingsTab', tab: 'profile' })).toBe(ready)
  })
})

describe('folders', () => {
  const news: Folder = { id: 'f-news', name: 'News', at: 1 }
  const tech: Folder = { id: 'f-tech', name: 'Tech', at: 1 }
  const library = libraryOf(ready)
  // FEED in News, OTHER in none
  const filed: Model = {
    ...ready,
    load: {
      _tag: 'Ready',
      library: {
        ...library,
        feeds: library.feeds.map((each) =>
          each.url === FEED
            ? { ...each, folder: { id: news.id, at: 2 } }
            : each,
        ),
        folders: [news, tech],
      },
    },
  }
  const naming = (model: Model, id: string | null, name: string): Model => ({
    ...model,
    dialog: shownDialog({ _tag: 'NameFolder', id, name, error: null }),
  })
  const errorOf = (model: Model) => {
    const dialog = dialogOf(model)
    return dialog?._tag === 'NameFolder' ? dialog.error : undefined
  }

  it('takes a name that is typed and not taken, whatever its case', () => {
    expect(
      errorOf(step(naming(filed, null, '  '), { _tag: 'FolderSubmitted' })),
    ).toBe('Type a name for the folder')
    expect(
      errorOf(step(naming(filed, null, 'news'), { _tag: 'FolderSubmitted' })),
    ).toBe('There is a folder of this name already')
    // Its own name, renamed in another case
    expect(
      dialogOf(
        step(naming(filed, news.id, 'NEWS'), { _tag: 'FolderSubmitted' }),
      ),
    ).toBeNull()
    // The name typed clears the error
    const fixed = step(
      {
        ...naming(filed, null, 'news'),
        dialog: shownDialog({
          _tag: 'NameFolder',
          id: null,
          name: 'news',
          error: 'x',
        }),
      },
      { _tag: 'FolderNameChanged', name: 'Music' },
    )
    expect(dialogOf(fixed)).toEqual({
      _tag: 'NameFolder',
      id: null,
      name: 'Music',
      error: null,
    })
  })

  it('drops the rename of a folder removed meanwhile', async () => {
    const [closed, cmd] = update(
      { _tag: 'FolderSubmitted' },
      naming(filed, 'gone', 'Back'),
    )
    expect(dialogOf(closed)).toBeNull()
    expect(await messagesOf(cmd)).toEqual([])
  })

  it('makes and renames a folder, kept by name', () => {
    const made = step(filed, {
      _tag: 'FolderNamed',
      folder: { id: 'f-art', name: 'Art', at: 5 },
    })
    expect(libraryOf(made).folders.map((f) => f.name)).toEqual([
      'Art',
      'News',
      'Tech',
    ])
    const renamed = step(made, {
      _tag: 'FolderNamed',
      folder: { ...news, name: 'World', at: 6 },
    })
    expect(libraryOf(renamed).folders.map((f) => f.id)).toEqual([
      'f-art',
      'f-tech',
      'f-news',
    ])
    // Its feeds stay in it
    expect(feedsIn(libraryOf(renamed), news.id).map((f) => f.url)).toEqual([
      FEED,
    ])
  })

  it('opens the dialog of a rename with the name of the folder', () => {
    expect(
      step(filed, {
        _tag: 'OpenDialog',
        dialog: { _tag: 'RenameFolder', id: news.id },
      }).dialog.shown,
    ).toMatchObject({
      _tag: 'Fixed',
      item: { _tag: 'NameFolder', id: news.id, name: 'News', error: null },
    })
  })

  it('lists the articles of all the feeds of a folder, with its unread count', () => {
    const selected = step(filed, {
      _tag: 'Select',
      selection: { _tag: 'Folder', id: news.id },
    })
    expect(visibleArticles(selected).map((a) => a.feedUrl)).toEqual([
      FEED,
      FEED,
    ])
    const panel = feedsPanelProps(filed, { draggable: false }, () => undefined)
    expect(
      panel.folders.map((row) => ({ id: row.folder.id, count: row.count })),
    ).toEqual([
      { id: news.id, count: 1 },
      { id: tech.id, count: 0 },
    ])
    expect(panel.unread).toBe(unreadOf(filed, FEED) + unreadOf(filed, OTHER))
  })

  it('moves a feed into a folder and out of any', () => {
    const into = step(filed, {
      _tag: 'FeedMoved',
      url: OTHER,
      folder: { id: tech.id, at: 3 },
    })
    expect(feedsIn(libraryOf(into), tech.id).map((f) => f.url)).toEqual([OTHER])
    const out = step(into, {
      _tag: 'FeedMoved',
      url: FEED,
      folder: { id: null, at: 4 },
    })
    expect(feedsIn(libraryOf(out), null).map((f) => f.url)).toEqual([FEED])
  })

  it('takes a feed whose folder is gone as in none', () => {
    const orphan = step(filed, {
      _tag: 'FeedMoved',
      url: OTHER,
      folder: { id: 'gone', at: 3 },
    })
    expect(feedsIn(libraryOf(orphan), null).map((f) => f.url)).toEqual([OTHER])
  })

  it('drags a feed onto a folder, unless the layout is locked', async () => {
    // A drag ends the menu open
    const dragging = step(
      {
        ...filed,
        feedsPanel: { _tag: 'Menu', menu: { _tag: 'Feed', url: OTHER } },
      },
      { _tag: 'FeedDragStart', url: OTHER },
    )
    expect(feedDragOf(dragging)).toEqual({ url: OTHER, over: null })
    const over = step(dragging, {
      _tag: 'FeedDragOver',
      over: { folderId: tech.id },
    })
    expect(feedDragOf(over)?.over).toEqual({ folderId: tech.id })
    const [dropped, cmd] = update(
      { _tag: 'FeedDropped', target: { folderId: tech.id } },
      over,
    )
    expect(dropped.feedsPanel).toEqual({ _tag: 'Idle' })
    expect(await messagesOf(cmd)).toEqual([
      {
        _tag: 'FeedMoved',
        url: OTHER,
        folder: { id: tech.id, at: expect.any(Number) },
      },
    ])
    // Dropped on the folder it is in: nothing to do
    const same = update(
      { _tag: 'FeedDropped', target: { folderId: news.id } },
      step(filed, { _tag: 'FeedDragStart', url: FEED }),
    )
    expect(same[0].feedsPanel).toEqual({ _tag: 'Idle' })
    expect(same[1]).toEqual(update({ _tag: 'NoOp' }, filed)[1])
    const locked: Model = {
      ...filed,
      layout: { ...filed.layout, locked: true },
    }
    expect(
      feedDragOf(step(locked, { _tag: 'FeedDragStart', url: OTHER })),
    ).toBeNull()
    const lockedMidDrag = {
      ...dragging,
      layout: { ...dragging.layout, locked: true },
    }
    const [refused, refusedCmd] = update(
      { _tag: 'FeedDropped', target: { folderId: tech.id } },
      lockedMidDrag,
    )
    expect(refused.feedsPanel).toEqual({ _tag: 'Idle' })
    expect(refusedCmd).toEqual(update({ _tag: 'NoOp' }, filed)[1])
  })

  it('removes a folder and keeps its feeds, out of any folder', () => {
    const shown = {
      ...step(filed, {
        _tag: 'Select',
        selection: { _tag: 'Folder', id: news.id },
      }),
      closedFolders: [news.id, tech.id],
    }
    const removed = step(shown, {
      _tag: 'FolderRemoved',
      removal: { id: news.id, at: 9 },
    })
    const after = libraryOf(removed)
    expect(after.folders).toEqual([tech])
    expect(after.feeds.find((f) => f.url === FEED)?.folder).toEqual({
      id: null,
      at: 9,
    })
    expect(after.folderRemovals).toEqual({ [news.id]: 9 })
    expect(removed.selection).toEqual({ _tag: 'All' })
    expect(removed.closedFolders).toEqual([tech.id])
  })

  describe('removing every feed at once', () => {
    const now = Date.now()
    const mark = { id: articleIdOf(FEED, 'g2'), read: true, at: 5 }
    // Folders closed and shown, an article open, a mark and a removal kept
    const shown: Model = {
      ...filed,
      load: {
        _tag: 'Ready',
        library: {
          ...libraryOf(filed),
          readMarks: { [mark.id]: mark },
          feedRemovals: { 'https://gone.example/feed': 3 },
          folderRemovals: { 'f-gone': 4 },
        },
      },
      selection: { _tag: 'Folder', id: news.id },
      selectedArticle: {
        id: articleIdOf(FEED, 'g1'),
        copied: false,
        marks: [],
      },
      closedFolders: [news.id],
    }

    it('closes the dialog and stamps the time of the removal', async () => {
      const asked: Model = {
        ...shown,
        dialog: shownDialog({ _tag: 'RemoveAllFeeds' }),
      }
      const [closed, cmd] = update({ _tag: 'RemoveAllFeeds' }, asked)
      expect(dialogOf(closed)).toBeNull()
      // Nothing goes before the time is stamped
      expect(libraryOf(closed)).toEqual(libraryOf(asked))
      const sent = await messagesOf(cmd)
      expect(sent).toMatchObject([{ _tag: 'AllFeedsRemoved' }])
    })

    it('removes every feed, article and folder, each with its removal, and nothing else', () => {
      const removed = step(shown, { _tag: 'AllFeedsRemoved', at: now })
      expect(libraryOf(removed)).toEqual({
        feeds: [],
        articles: [],
        folders: [],
        readMarks: { [mark.id]: mark },
        feedRemovals: {
          'https://gone.example/feed': 3,
          [FEED]: now,
          [OTHER]: now,
        },
        folderRemovals: { 'f-gone': 4, [news.id]: now, [tech.id]: now },
      })
      expect(removed.selection).toEqual({ _tag: 'All' })
      expect(removed.selectedArticle).toBeNull()
      expect(removed.closedFolders).toEqual([])
      // The profile, sync, theme, reading settings and layout stay
      expect({
        ...removed,
        load: shown.load,
        selection: shown.selection,
        selectedArticle: shown.selectedArticle,
        closedFolders: shown.closedFolders,
      }).toEqual(shown)
    })

    const syncingOf = (model: Model): Model => ({
      ...model,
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
    })

    it('keeps the sync key and the profile, and syncs once', async () => {
      const synced: Model = {
        ...syncingOf(shown),
        profile: { name: 'Work', seed: 3, changedAt: 4 },
      }
      const [removed, cmd] = update(
        { _tag: 'AllFeedsRemoved', at: now },
        synced,
      )
      expect(removed.sync).toEqual(synced.sync)
      expect(removed.profile).toEqual(synced.profile)
      expect(removed.syncSeq).toBe(synced.syncSeq + 1)
      vi.useFakeTimers()
      try {
        const sent: Msg[] = []
        cmd.execute((msg) => sent.push(msg))
        await vi.runAllTimersAsync()
        expect(sent.filter((msg) => msg._tag === 'SyncDue')).toEqual([
          { _tag: 'SyncDue', seq: synced.syncSeq + 1 },
        ])
      } finally {
        vi.useRealTimers()
      }
    })

    it('removes them on another device of the sync key, and an import brings them back on both', () => {
      const pulledFrom = (model: Model, other: Model, at: number): Model =>
        step(syncingOf(model), {
          _tag: 'SyncPulled',
          at,
          pulled: {
            version: 2,
            snapshot: localSnapshot(libraryOf(other), null),
          },
        })
      const here = step(shown, { _tag: 'AllFeedsRemoved', at: now })
      const there = pulledFrom(filed, here, now + 1)
      expect(libraryOf(there).feeds).toEqual([])
      expect(libraryOf(there).articles).toEqual([])
      expect(libraryOf(there).folders).toEqual([])
      expect(libraryOf(there).feedRemovals).toMatchObject({
        [FEED]: now,
        [OTHER]: now,
      })
      // Imported again here, after the removal
      const imported = step(here, {
        _tag: 'OpmlRead',
        subscriptions: [
          { url: FEED, title: 'A', folder: 'News' },
          { url: OTHER, title: 'B', folder: null },
        ],
        folderIds: { News: 'f-news-2' },
        at: now + 10,
      })
      expect(libraryOf(imported).feeds.map((f) => f.url)).toEqual([FEED, OTHER])
      expect(
        feedsIn(libraryOf(imported), 'f-news-2').map((f) => f.url),
      ).toEqual([FEED])
      const back = pulledFrom(there, imported, now + 11)
      expect(libraryOf(back).feeds.map((f) => f.url)).toEqual([FEED, OTHER])
      expect(libraryOf(back).folders.map((f) => f.id)).toEqual(['f-news-2'])
      expect(feedsIn(libraryOf(back), 'f-news-2').map((f) => f.url)).toEqual([
        FEED,
      ])
    })
  })

  it('opens and closes a folder', () => {
    const closed = step(filed, { _tag: 'ToggleFolder', id: news.id })
    expect(closed.closedFolders).toEqual([news.id])
    expect(
      step(closed, { _tag: 'ToggleFolder', id: news.id }).closedFolders,
    ).toEqual([])
  })

  it('imports the feeds of a file in their folders', () => {
    const imported = step(filed, {
      _tag: 'OpmlRead',
      subscriptions: [
        // Followed already, in News: it stays there
        { url: FEED, title: 'A', folder: 'Tech' },
        // A folder here, named in another case
        { url: 'https://c.example/rss', title: 'C', folder: 'NEWS' },
        // A folder not here yet, named twice
        { url: 'https://d.example/rss', title: 'D', folder: 'Music' },
        { url: 'https://e.example/rss', title: 'E', folder: 'music' },
        { url: 'https://f.example/rss', title: 'F', folder: null },
      ],
      folderIds: {
        Music: 'f-music',
        music: 'f-music-2',
        Tech: 'unused',
        NEWS: 'unused',
      },
      at: 7,
    })
    const after = libraryOf(imported)
    expect(after.folders.map((f) => [f.id, f.name])).toEqual([
      ['f-music', 'Music'],
      ['f-news', 'News'],
      ['f-tech', 'Tech'],
    ])
    expect(feedsIn(after, news.id).map((f) => f.url)).toEqual([
      FEED,
      'https://c.example/rss',
    ])
    expect(feedsIn(after, 'f-music').map((f) => f.url)).toEqual([
      'https://d.example/rss',
      'https://e.example/rss',
    ])
    expect(feedsIn(after, null).map((f) => f.url)).toEqual([
      OTHER,
      'https://f.example/rss',
    ])
  })

  it('exports the feeds of each folder, then the ones in none', () => {
    expect(exportedFeeds(libraryOf(filed))).toEqual([
      { url: FEED, title: 'A', folder: 'News' },
      { url: OTHER, title: 'B', folder: null },
    ])
  })

  it('imports an export into an empty reader with the same folders', () => {
    const file = parseOpml(toOpml(exportedFeeds(libraryOf(filed))))
    const empty: Model = {
      ...ready,
      load: {
        _tag: 'Ready',
        library: { ...libraryOf(ready), feeds: [], articles: [], folders: [] },
      },
    }
    const imported = step(empty, {
      _tag: 'OpmlRead',
      subscriptions: typeof file === 'string' ? [] : file,
      folderIds: { News: 'f-new-news' },
      at: 1,
    })
    const after = libraryOf(imported)
    expect(after.folders.map((f) => f.name)).toEqual(['News'])
    expect(feedsIn(after, 'f-new-news').map((f) => f.url)).toEqual([FEED])
    expect(feedsIn(after, null).map((f) => f.url)).toEqual([OTHER])
  })

  it('falls back to all the articles for a folder that is not here', () => {
    const [shown] = update(
      {
        _tag: 'UrlChanged',
        appUrl: { selection: { _tag: 'Folder', id: 'gone' }, article: null },
      },
      filed,
    )
    expect(shown.selection).toEqual({ _tag: 'All' })
    const [kept] = update(
      {
        _tag: 'UrlChanged',
        appUrl: { selection: { _tag: 'Folder', id: news.id }, article: null },
      },
      filed,
    )
    expect(kept.selection).toEqual({ _tag: 'Folder', id: news.id })
  })

  it('takes the folders of the other devices from a sync', () => {
    const syncing: Model = {
      ...filed,
      selection: { _tag: 'Folder', id: tech.id },
      closedFolders: [news.id, tech.id],
      feedsPanel: { _tag: 'Menu', menu: { _tag: 'Folder', id: tech.id } },
      sync: {
        _tag: 'KeyOn',
        key: keyOf('acid-acorn-acre-acts-afar-affix'),
        showKey: false,
        copied: false,
        status: { _tag: 'Syncing', again: false },
        replacing: false,
        joining: false,
        leaving: { _tag: 'None' },
      },
    }
    const later = Date.now() + 1000
    const pulled = step(syncing, {
      _tag: 'SyncPulled',
      at: later,
      pulled: {
        version: 2,
        snapshot: {
          v: 5,
          feeds: {
            // Moved out of News on another device
            [FEED]: {
              title: 'A',
              siteUrl: null,
              addedAt: 0,
              removedAt: null,
              folder: null,
              folderAt: later - 10,
            },
            'https://new.example/feed': {
              title: 'New',
              siteUrl: null,
              addedAt: later - 10,
              removedAt: null,
              folder: 'f-music',
              folderAt: later - 10,
            },
          },
          read: {},
          profile: null,
          folders: {
            'f-music': { name: 'Music', at: later - 20, removedAt: null },
            // Removed on another device, while it is shown here
            [tech.id]: { name: '', at: 0, removedAt: later - 5 },
          },
          settings: EMPTY_SETTINGS_BOX,
        },
      },
    })
    const after = libraryOf(pulled)
    expect(after.folders.map((f) => f.name)).toEqual(['Music', 'News'])
    expect(feedsIn(after, null).map((f) => f.url)).toEqual([FEED, OTHER])
    expect(feedsIn(after, 'f-music').map((f) => f.url)).toEqual([
      'https://new.example/feed',
    ])
    expect(after.folderRemovals).toEqual({ [tech.id]: later - 5 })
    // Its menu, open here, closes with it
    expect(pulled.feedsPanel).toEqual({ _tag: 'Idle' })
    expect(pulled.selection).toEqual({ _tag: 'All' })
    // No longer kept closed
    expect(pulled.closedFolders).toEqual([news.id])
  })
})

describe('the folders closed in the Feeds panel', () => {
  it('reads what was kept, and opens every folder otherwise', () => {
    expect(decodeClosedFolders('{"closed":["a"]}')).toEqual(['a'])
    expect(decodeClosedFolders(null)).toEqual([])
    expect(decodeClosedFolders('{"closed":3}')).toEqual([])
    expect(decodeClosedFolders('not json')).toEqual([])
  })
})
