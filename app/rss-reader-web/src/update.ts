/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { sanitizeHtml } from 'reader-ui/html/sanitize'
import { htmlToParagraphs } from 'reader-ui/html/text'
import {
  type LayoutModel,
  type LayoutMsg,
  floatingSidesOf,
  initLayout,
  isFocused,
  layoutUpdate,
} from 'reader-ui/layout/layout'
import {
  DEFAULT_PROFILE,
  type ProfileModel,
  displayName,
  fileNameOf,
  loadProfile,
  profileUpdate,
} from 'reader-ui/profile/profile'
import {
  DEFAULT_READING,
  type Reading,
  initReading,
  readingUpdate,
} from 'reader-ui/reading/reading'
import {
  DEFAULT_THEME,
  type ThemeModel,
  loadTheme,
  themeUpdate,
} from 'reader-ui/theme/theme'
import { Cmd, Task, Time } from 'tea-cup-fp'

import { APP_NAME, LAYOUT, type NormalPanel, PROFILE_ENV, STORE } from './app'
import {
  type LoadedFeed,
  defaultDeps,
  loadFeed,
  normalizeAddress,
} from './common/feed/fetch'
import { parseOpml, toOpml } from './common/feed/opml'
import { type ParsedItem } from './common/feed/parse'
import {
  type Article,
  type Feed,
  articleContent,
  articleIdOf,
  articleTime,
} from './common/type/feed'
import { loadAll, removeFeed, saveChanges } from './storage/db'
import { pullSnapshot, pushSnapshot } from './sync/remote'
import {
  EMPTY_SNAPSHOT,
  type FeedRemoval,
  type ReadMark,
  type Snapshot,
  changesOf,
  mergeSnapshots,
  sameSnapshot,
  snapshotOf,
} from './sync/snapshot'
import {
  type SyncModel,
  type SyncMsg,
  initSync,
  isSyncQueued,
  isSyncing,
  lastSyncedAt,
  syncUpdate,
} from './sync/sync'
import {
  ADD_FEED_DIALOG,
  type AddFeedDialog,
  type Dialog,
  type DialogRequest,
  type Library,
  type Model,
  type Msg,
  type SelectedArticle,
  type Selection,
} from './type'
import {
  type AppUrl,
  type UrlWrite,
  appUrlOf,
  decodeAppUrl,
  encodeAppUrl,
  urlWriteOf,
} from './url'
import { fetchWorkerVersion } from './version'

// A feed is read again from the web when the page opens, once it is older
// than this
export const STALE_MS = 15 * 60 * 1000
// The articles kept per feed, the newest; older ones are dropped
export const MAX_ARTICLES_PER_FEED = 200
// A sync starts this long after the last change, so a burst of changes
// (reading one article after another) makes one sync
export const SYNC_DELAY_MS = 15 * 1000
// Now and then, and when the page comes back, a sync brings the changes of
// the other devices, unless one ran this recently
export const SYNC_EVERY_MS = 5 * 60 * 1000
export const SYNC_FRESH_MS = 60 * 1000

export const modelWith = (
  layout: LayoutModel<NormalPanel>,
  reading: Reading = DEFAULT_READING,
  sync: SyncModel = {
    _tag: 'Off',
    joinKey: '',
    joinError: null,
    confirmReplace: false,
  },
  theme: ThemeModel = DEFAULT_THEME,
  profile: ProfileModel = DEFAULT_PROFILE,
): Model => ({
  layout,
  reading,
  sync,
  theme,
  profile,
  load: { _tag: 'Loading' },
  selection: { _tag: 'All' },
  selectedArticle: null,
  dialog: null,
  fetching: [],
  notice: null,
  syncSeq: 0,
  outdated: false,
  workerVersion: { _tag: 'Unknown' },
})

export const init = (): [Model, Cmd<Msg>] => [
  modelWith(
    initLayout(LAYOUT, STORE),
    initReading(STORE),
    initSync(),
    loadTheme(STORE),
    loadProfile(PROFILE_ENV),
  ),
  loadCmd(),
]

// --- The URL (`src/url.ts`)

// The reader moved to a place: the articles on screen and the article open,
// and on a phone the panel that shows it. Once the feeds are loaded, a feed
// or an article that is not there falls back to all the articles
export const showPlace = (model: Model, appUrl: AppUrl): Model => {
  const ready = model.load._tag === 'Ready'
  const all: Selection = { _tag: 'All' }
  const selection =
    ready &&
    appUrl.selection._tag === 'Feed' &&
    feedOf(model, appUrl.selection.url) === undefined
      ? all
      : appUrl.selection
  const article =
    ready &&
    appUrl.article !== null &&
    !libraryOf(model).articles.some((each) => each.id === appUrl.article)
      ? null
      : appUrl.article
  const phonePanel =
    article !== null
      ? 'content'
      : model.layout.phoneView === 'content'
        ? 'articles'
        : model.layout.phoneView
  return layoutStep(
    { ...model, selection, selectedArticle: selected(model, article) },
    { _tag: 'ShowOnPhone', panel: phonePanel },
  )
}

// The page opens on the place of its URL, and the URL is corrected to how
// that place is spelled
export const initWrapper = (): [Model, Cmd<Msg>] => {
  const [model, cmd] = init()
  const shown = showPlace(model, decodeAppUrl(window.location.search))
  return [
    shown,
    Cmd.batch([
      urlCmd({ _tag: 'ReplaceUrl', search: encodeAppUrl(appUrlOf(shown)) }),
      cmd,
    ]),
  ]
}

// The one wrapper around `update`: after every step the URL follows the
// model (`urlWriteOf`). Its command answers only `NoOp`, so it never writes
// twice
export const withUrl = (
  msg: Msg,
  before: Model,
  [model, cmd]: [Model, Cmd<Msg>],
): [Model, Cmd<Msg>] => {
  const write = urlWriteOf(msg, before, model)
  return write === null
    ? [model, cmd]
    : [model, Cmd.batch([urlCmd(write), cmd])]
}

export const updateWrapper = (msg: Msg, model: Model): [Model, Cmd<Msg>] =>
  withUrl(msg, model, update(msg, model))

// Pushes or replaces the entry of the history (no popstate fires for it),
// on the path the page is served from
const urlCmd = (write: UrlWrite): Cmd<Msg> =>
  Task.perform(
    Task.succeed(null).map(() => {
      const url = `${window.location.pathname}${write.search}`
      switch (write._tag) {
        case 'PushUrl':
          window.history.pushState(null, '', url)
          break
        case 'ReplaceUrl':
          window.history.replaceState(null, '', url)
          break
      }
    }),
    (): Msg => ({ _tag: 'NoOp' }),
  )

// A step of the layout, from the page itself
const layoutStep = (model: Model, msg: LayoutMsg<NormalPanel>): Model => ({
  ...model,
  layout: layoutUpdate(msg, model.layout, LAYOUT, STORE)[0],
})

// --- Reading the model

const EMPTY_LIBRARY: Library = {
  feeds: [],
  articles: [],
  readMarks: {},
  feedRemovals: {},
}

// The library to show: before it is read there is nothing to show. Only
// for reading: a step that changes the library starts from `onLibrary`
export const libraryOf = (model: Model): Library =>
  model.load._tag === 'Ready' ? model.load.library : EMPTY_LIBRARY

// The article to show: the one shown already keeps whether it was copied
const selected = (model: Model, id: string | null): SelectedArticle | null =>
  id === null
    ? null
    : model.selectedArticle?.id === id
      ? model.selectedArticle
      : { id, copied: false }

// The feed of the article shown, if any
const selectedFeedUrl = (model: Model): string | undefined =>
  libraryOf(model).articles.find(
    (article) => article.id === model.selectedArticle?.id,
  )?.feedUrl

export const isStale = (feed: Feed, now: number): boolean =>
  feed.lastFetchedAt === null || now - feed.lastFetchedAt > STALE_MS

const newestFirst = (a: Article, b: Article) => articleTime(b) - articleTime(a)

// The articles on screen, newest first
export const visibleArticles = (model: Model): Article[] =>
  libraryOf(model)
    .articles.filter((article) => {
      switch (model.selection._tag) {
        case 'All':
          return true
        case 'Unread':
          return !article.read
        case 'Feed':
          return article.feedUrl === model.selection.url
      }
    })
    .sort(newestFirst)

export const unreadCount = (model: Model, feedUrl?: string): number =>
  libraryOf(model).articles.filter(
    (article) =>
      !article.read && (feedUrl === undefined || article.feedUrl === feedUrl),
  ).length

export const feedOf = (model: Model, url: string): Feed | undefined =>
  libraryOf(model).feeds.find((feed) => feed.url === url)

// --- Pure sub-updaters

const withLibrary = (model: Model, library: Library): Model => ({
  ...model,
  load: { _tag: 'Ready', library },
})

// A step that changes the library, the one way to the library of `Load`
// `Ready`: before the library is read there is none to change (no feed is
// read from the web, no article shown, before), so the step is left out or
// says why (`notReady`)
const onLibrary = (
  model: Model,
  step: (library: Library) => [Model, Cmd<Msg>],
  notReady: () => [Model, Cmd<Msg>] = () => [model, Cmd.none()],
): [Model, Cmd<Msg>] =>
  model.load._tag === 'Ready' ? step(model.load.library) : notReady()

// A change of the form that adds a feed, while its dialog is open
const withAddForm = (
  model: Model,
  change: (form: AddFeedDialog) => AddFeedDialog,
): Model =>
  model.dialog?._tag === 'AddFeed'
    ? { ...model, dialog: change(model.dialog) }
    : model

const dialogOf = (request: DialogRequest): Dialog => {
  switch (request._tag) {
    case 'AddFeed':
      return ADD_FEED_DIALOG
    case 'RemoveFeed':
    case 'Settings':
      return request
  }
}

const addFailed = (model: Model, error: string): Model =>
  withAddForm(model, (form) => ({
    ...form,
    adding: { _tag: 'Failed', error },
  }))

// The articles after a feed was read: an item seen before keeps whether it
// was read and when it was first seen, a new one is unread, and the feed
// keeps its `MAX_ARTICLES_PER_FEED` newest. What to save and to remove comes
// with it
export const mergeFetched = (
  articles: Article[],
  feedUrl: string,
  items: ParsedItem[],
  now: number,
  // Marks synced from another device: a new article read there is read
  readMarks: Record<string, ReadMark> = {},
): { articles: Article[]; changed: Article[]; removedIds: string[] } => {
  const known = new Map(
    articles
      .filter((article) => article.feedUrl === feedUrl)
      .map((article) => [article.id, article]),
  )
  const fetched = new Map<string, Article>()
  for (const item of items) {
    const id = articleIdOf(feedUrl, item.guid)
    const before = known.get(id)
    fetched.set(id, {
      id,
      feedUrl,
      title: item.title,
      link: item.link,
      summary: item.summary,
      content: item.content,
      published: item.published,
      fetchedAt: before?.fetchedAt ?? now,
      read: before?.read ?? readMarks[id]?.read ?? false,
    })
  }
  const merged = [...new Map([...known, ...fetched]).values()].sort(newestFirst)
  const kept = merged.slice(0, MAX_ARTICLES_PER_FEED)
  const keptIds = new Set(kept.map((article) => article.id))
  const changed = [...fetched.values()].filter((article) => {
    const before = known.get(article.id)
    return (
      keptIds.has(article.id) &&
      (before === undefined ||
        before.title !== article.title ||
        before.link !== article.link ||
        before.summary !== article.summary ||
        before.content !== article.content ||
        before.published !== article.published)
    )
  })
  return {
    articles: [
      ...articles.filter((article) => article.feedUrl !== feedUrl),
      ...kept,
    ],
    changed,
    removedIds: merged
      .filter((article) => !keptIds.has(article.id))
      .map((article) => article.id),
  }
}

const withRead = (
  library: Library,
  isTarget: (article: Article) => boolean,
  read: (article: Article) => boolean,
): [Library, Article[]] => {
  const articles = library.articles.map((article) =>
    isTarget(article) && article.read !== read(article)
      ? { ...article, read: read(article) }
      : article,
  )
  const changed = articles.filter(
    (article, index) => article !== library.articles[index],
  )
  return [{ ...library, articles }, changed]
}

// A feed read from the web, new or known: its title and state, and its
// articles merged
const applyFetched = (
  model: Model,
  library: Library,
  feed: Feed,
  loaded: LoadedFeed,
  at: number,
  // The order of the feeds after it, as they were by default
  order: (feeds: Feed[]) => Feed[] = (feeds) => feeds,
): [Model, Cmd<Msg>] => {
  const nextFeed: Feed = {
    ...feed,
    title: loaded.feed.title,
    siteUrl: loaded.feed.siteUrl,
    lastFetchedAt: at,
    error: null,
  }
  const merged = mergeFetched(
    library.articles,
    feed.url,
    loaded.feed.items,
    at,
    library.readMarks,
  )
  const exists = library.feeds.some((known) => known.url === feed.url)
  return [
    {
      ...withLibrary(model, {
        ...library,
        feeds: order(
          exists
            ? library.feeds.map((known) =>
                known.url === feed.url ? nextFeed : known,
              )
            : [...library.feeds, nextFeed],
        ),
        articles: merged.articles,
      }),
      fetching: model.fetching.filter((url) => url !== feed.url),
    },
    saveCmd({
      feeds: [nextFeed],
      articles: merged.changed,
      removedArticleIds: merged.removedIds,
    }),
  ]
}

const startFetching = (model: Model, urls: string[]): [Model, Cmd<Msg>] => {
  const todo = urls.filter((url) => !model.fetching.includes(url))
  return [
    { ...model, fetching: [...model.fetching, ...todo] },
    Cmd.batch(todo.map(fetchFeedCmd)),
  ]
}

// --- Sync

const syncStep = (model: Model, msg: SyncMsg): Model => ({
  ...model,
  sync: syncUpdate(msg, model.sync)[0],
})

// A change to sync: the sync starts once no other change came for a while
const syncSoon = ([model, cmd]: [Model, Cmd<Msg>]): [Model, Cmd<Msg>] => {
  if (model.sync._tag !== 'KeyOn') {
    return [model, cmd]
  }
  const seq = model.syncSeq + 1
  return [
    { ...model, syncSeq: seq },
    Cmd.batch([
      cmd,
      Task.perform(Time.in(SYNC_DELAY_MS), (): Msg => ({
        _tag: 'SyncDue',
        seq,
      })),
    ]),
  ]
}

// Starts a sync, or asks for one more after the one running
const startSync = (model: Model): [Model, Cmd<Msg>] => {
  if (model.sync._tag !== 'KeyOn' || model.load._tag !== 'Ready') {
    return [model, Cmd.none()]
  }
  if (isSyncing(model.sync)) {
    return [syncStep(model, { _tag: 'SyncQueued' }), Cmd.none()]
  }
  return [syncStep(model, { _tag: 'SyncStarted' }), pullCmd(model.sync.key)]
}

// The snapshot of this device
export const localSnapshot = (
  library: Library,
  // None: this device sends no profile (a join with Replace takes the
  // synced one)
  profile: ProfileModel | null,
): Snapshot =>
  snapshotOf(
    library.feeds,
    Object.entries(library.feedRemovals).map(([url, at]) => ({ url, at })),
    Object.values(library.readMarks),
    profile === null
      ? null
      : { name: profile.name, seed: profile.seed, at: profile.changedAt },
  )

// A merged snapshot made true on this device: the feeds followed elsewhere
// are added and read from the web, the ones removed elsewhere removed, and
// the marks applied to the articles here
export const applySnapshot = (
  model: Model,
  library: Library,
  snapshot: Snapshot,
  // Clear what is kept on the device before writing (a join with Replace,
  // whose `library` is then empty)
  clear = false,
): [Model, Cmd<Msg>] => {
  const changes = changesOf(snapshot, library.feeds)
  const removedUrls = new Set(changes.removed.map((removal) => removal.url))
  const readMarks = Object.fromEntries(
    changes.marks.map((mark) => [mark.id, mark]),
  )
  const feedRemovals = Object.fromEntries(
    changes.removals.map((removal) => [removal.url, removal.at]),
  )
  const kept = library.articles.filter(
    (article) => !removedUrls.has(article.feedUrl),
  )
  const articles = kept.map((article) => {
    const mark = readMarks[article.id]
    return mark === undefined || mark.read === article.read
      ? article
      : { ...article, read: mark.read }
  })
  const changedArticles = articles.filter(
    (article, index) => article !== kept[index],
  )
  const newMarks = changes.marks.filter((mark) => {
    const before = library.readMarks[mark.id]
    return before === undefined || before.at !== mark.at
  })
  const newRemovals = changes.removals.filter(
    (removal) => library.feedRemovals[removal.url] !== removal.at,
  )
  const selectedGone =
    model.selection._tag === 'Feed' && removedUrls.has(model.selection.url)
  const shownFeed = selectedFeedUrl(model)
  const [fetched, fetchCmd] = startFetching(
    {
      ...withLibrary(model, {
        feeds: [
          ...library.feeds.filter((feed) => !removedUrls.has(feed.url)),
          ...changes.added,
        ].sort((a, b) => a.title.localeCompare(b.title)),
        articles,
        readMarks,
        feedRemovals,
      }),
      selection: selectedGone ? { _tag: 'All' } : model.selection,
      selectedArticle:
        shownFeed !== undefined && removedUrls.has(shownFeed)
          ? null
          : model.selectedArticle,
    },
    changes.added.map((feed) => feed.url),
  )
  const anythingToSave =
    clear ||
    changes.added.length > 0 ||
    changedArticles.length > 0 ||
    newMarks.length > 0 ||
    newRemovals.length > 0
  return [
    fetched,
    Cmd.batch([
      anythingToSave
        ? saveCmd({
            feeds: changes.added,
            articles: changedArticles,
            readMarks: newMarks,
            feedRemovals: newRemovals,
            clear,
          })
        : Cmd.none(),
      ...changes.removed.map((removal) => removeFeedCmd(removal.url)),
      fetchCmd,
    ]),
  ]
}

// A sync over: another one follows if something changed meanwhile
const syncFinished = (model: Model, at: number): [Model, Cmd<Msg>] => {
  const queued = isSyncQueued(model.sync)
  const done = syncStep(model, { _tag: 'SyncSucceeded', at })
  return queued ? startSync(done) : [done, Cmd.none()]
}

export const update = (msg: Msg, model: Model): [Model, Cmd<Msg>] => {
  switch (msg._tag) {
    case 'Loaded': {
      // The feeds kept here show at once; the stale ones are read again
      const library: Library = {
        feeds: msg.stored.feeds.sort((a, b) => a.title.localeCompare(b.title)),
        articles: msg.stored.articles,
        readMarks: Object.fromEntries(
          msg.stored.readMarks.map((mark) => [mark.id, mark]),
        ),
        feedRemovals: Object.fromEntries(
          msg.stored.feedRemovals.map((removal) => [removal.url, removal.at]),
        ),
      }
      const [fetching, fetchCmd] = startFetching(
        withLibrary(model, library),
        library.feeds.filter((feed) => isStale(feed, msg.at)).map((f) => f.url),
      )
      // With sync on, the changes of the other devices come in. The place
      // the page opened on is checked against what is kept here
      const [synced, syncCmd] = startSync(
        showPlace(fetching, appUrlOf(fetching)),
      )
      return [synced, Cmd.batch([fetchCmd, syncCmd])]
    }
    case 'LoadFailed':
      return [
        { ...model, load: { _tag: 'Failed', error: msg.error } },
        Cmd.none(),
      ]
    case 'AddUrlChanged':
      return [
        withAddForm(model, (form) => ({ ...form, url: msg.url })),
        Cmd.none(),
      ]
    case 'AddSubmitted': {
      if (model.dialog?._tag !== 'AddFeed') {
        return [model, Cmd.none()]
      }
      if (model.load._tag !== 'Ready') {
        return [addFailed(model, 'Your feeds are not read yet'), Cmd.none()]
      }
      const url = normalizeAddress(model.dialog.url)
      if (url === null) {
        return [
          addFailed(model, 'Type the address of a feed or a site'),
          Cmd.none(),
        ]
      }
      if (feedOf(model, url) !== undefined) {
        return [addFailed(model, 'You follow this feed already'), Cmd.none()]
      }
      return [
        withAddForm(model, (form) => ({ ...form, adding: { _tag: 'Adding' } })),
        addCmd(url),
      ]
    }
    case 'FeedAdded':
      return onLibrary(model, (library) => {
        // The address may have led to a feed followed already
        if (feedOf(model, msg.loaded.url) !== undefined) {
          return [addFailed(model, 'You follow this feed already'), Cmd.none()]
        }
        const feed: Feed = {
          url: msg.loaded.url,
          title: msg.loaded.feed.title,
          siteUrl: msg.loaded.feed.siteUrl,
          addedAt: msg.at,
          lastFetchedAt: null,
          error: null,
        }
        const [next, cmd] = applyFetched(
          model,
          library,
          feed,
          msg.loaded,
          msg.at,
          // The new feed takes its place among the others, by title
          (feeds) => [...feeds].sort((a, b) => a.title.localeCompare(b.title)),
        )
        return syncSoon([
          layoutStep(
            {
              ...next,
              selection: { _tag: 'Feed', url: feed.url },
              // The dialog closes on its new feed, and its form with it
              dialog: null,
            },
            { _tag: 'ShowOnPhone', panel: 'articles' },
          ),
          cmd,
        ])
      })
    case 'AddFailed':
      return [addFailed(model, msg.error), Cmd.none()]
    case 'RefreshAll':
      return startFetching(
        model,
        libraryOf(model).feeds.map((feed) => feed.url),
      )
    case 'FeedFetched':
      return onLibrary(model, (library) => {
        const feed = feedOf(model, msg.url)
        // A feed removed while it was read is left out
        return feed === undefined
          ? [
              {
                ...model,
                fetching: model.fetching.filter((u) => u !== msg.url),
              },
              Cmd.none(),
            ]
          : applyFetched(model, library, feed, msg.loaded, msg.at)
      })
    case 'FeedFailed':
      return onLibrary(model, (library) => {
        const feed = feedOf(model, msg.url)
        const fetching = model.fetching.filter((url) => url !== msg.url)
        if (feed === undefined) {
          return [{ ...model, fetching }, Cmd.none()]
        }
        const failed: Feed = {
          ...feed,
          error: msg.error,
          lastFetchedAt: msg.at,
        }
        return [
          {
            ...withLibrary(model, {
              ...library,
              feeds: library.feeds.map((known) =>
                known.url === msg.url ? failed : known,
              ),
            }),
            fetching,
          },
          saveCmd({ feeds: [failed] }),
        ]
      })
    case 'UrlChanged':
      return [showPlace(model, msg.appUrl), Cmd.none()]
    case 'Select': {
      const shown = layoutStep(
        { ...model, selection: msg.selection },
        { _tag: 'ShowOnPhone', panel: 'articles' },
      )
      return [
        // In focus the articles of the feed float out, if they do not yet
        isFocused(shown.layout) &&
        !floatingSidesOf(shown.layout).includes('articles')
          ? layoutStep(shown, { _tag: 'TogglePanel', panel: 'articles' })
          : shown,
        Cmd.none(),
      ]
    }
    case 'SelectArticle':
      return onLibrary(model, (library) => {
        const [next, changed] = withRead(
          library,
          (article) => article.id === msg.id,
          () => true,
        )
        const shown = layoutStep(
          {
            ...withLibrary(model, next),
            selectedArticle: { id: msg.id, copied: false },
          },
          { _tag: 'ShowOnPhone', panel: 'content' },
        )
        return [
          // In focus the floating panels give the reader back to the article
          isFocused(shown.layout)
            ? layoutStep(shown, { _tag: 'CloseAllFloating' })
            : shown,
          saveReadCmd(changed),
        ]
      })
    case 'Layout': {
      const [layout, cmd] = layoutUpdate(msg.msg, model.layout, LAYOUT, STORE)
      return [
        { ...model, layout },
        cmd.map((layoutMsg): Msg => ({ _tag: 'Layout', msg: layoutMsg })),
      ]
    }
    case 'Reading': {
      const [reading, cmd] = readingUpdate(msg.msg, model.reading, STORE)
      return [
        { ...model, reading },
        cmd.map((readingMsg): Msg => ({ _tag: 'Reading', msg: readingMsg })),
      ]
    }
    case 'Theme': {
      const [theme, cmd] = themeUpdate(msg.msg, model.theme, STORE)
      return [
        { ...model, theme },
        cmd.map((themeMsg): Msg => ({ _tag: 'Theme', msg: themeMsg })),
      ]
    }
    case 'Profile': {
      const [profile, cmd] = profileUpdate(msg.msg, model.profile, PROFILE_ENV)
      const next: [Model, Cmd<Msg>] = [
        { ...model, profile },
        cmd.map((profileMsg): Msg => ({ _tag: 'Profile', msg: profileMsg })),
      ]
      // A name or picture chosen here goes to the other devices
      return msg.msg._tag === 'Stamped' ? syncSoon(next) : next
    }
    case 'Sync': {
      const [sync, cmd] = syncUpdate(msg.msg, model.sync)
      const childCmd = cmd.map((syncMsg): Msg => ({
        _tag: 'Sync',
        msg: syncMsg,
      }))
      // A key just turned on or joined: the first sync merges this device
      // with what the key holds already
      if (model.sync._tag === 'Off' && sync._tag === 'KeyOn') {
        const [started, syncCmd] = startSync({ ...model, sync })
        return [started, Cmd.batch([childCmd, syncCmd])]
      }
      return [{ ...model, sync }, childCmd]
    }
    case 'CopyArticle': {
      const article = libraryOf(model).articles.find((a) => a.id === msg.id)
      return [
        model,
        article === undefined
          ? Cmd.none()
          : copyArticleCmd(
              article,
              feedOf(model, article.feedUrl)?.title ?? '',
            ),
      ]
    }
    case 'ArticleCopied':
      return [
        model.selectedArticle?.id === msg.id
          ? { ...model, selectedArticle: { id: msg.id, copied: true } }
          : model,
        Cmd.none(),
      ]
    case 'OpenDialog': {
      const opened = { ...model, dialog: dialogOf(msg.dialog) }
      // The first time the settings open, the top bar starts showing the
      // name of the profile instead of "Settings"
      if (msg.dialog._tag !== 'Settings') {
        return [opened, Cmd.none()]
      }
      const [introduced, profileCmd] = update(
        { _tag: 'Profile', msg: { _tag: 'SettingsOpened' } },
        opened,
      )
      // The release of the Worker, asked again until it answers
      return introduced.workerVersion._tag === 'Known' ||
        introduced.workerVersion._tag === 'Loading'
        ? [introduced, profileCmd]
        : [
            { ...introduced, workerVersion: { _tag: 'Loading' } },
            Cmd.batch([profileCmd, workerVersionCmd()]),
          ]
    }
    case 'CloseDialog':
      return [{ ...model, dialog: null }, Cmd.none()]
    case 'ShowSettingsTab':
      return model.dialog?._tag === 'Settings'
        ? [{ ...model, dialog: { ...model.dialog, tab: msg.tab } }, Cmd.none()]
        : [model, Cmd.none()]
    case 'ToggleRead':
      return onLibrary(model, (library) => {
        const [next, changed] = withRead(
          library,
          (article) => article.id === msg.id,
          (article) => !article.read,
        )
        return [withLibrary(model, next), saveReadCmd(changed)]
      })
    case 'MarkAllRead':
      return onLibrary(model, (library) => {
        const ids = new Set(visibleArticles(model).map((article) => article.id))
        const [next, changed] = withRead(
          library,
          (article) => ids.has(article.id),
          () => true,
        )
        return [withLibrary(model, next), saveReadCmd(changed)]
      })
    case 'RemoveFeed':
      return onLibrary(model, (library) => [
        {
          ...withLibrary(model, {
            ...library,
            feeds: library.feeds.filter((feed) => feed.url !== msg.url),
            articles: library.articles.filter(
              (article) => article.feedUrl !== msg.url,
            ),
          }),
          selection:
            model.selection._tag === 'Feed' && model.selection.url === msg.url
              ? { _tag: 'All' }
              : model.selection,
          selectedArticle:
            selectedFeedUrl(model) === msg.url ? null : model.selectedArticle,
          dialog: null,
        },
        removeAndStampCmd(msg.url),
      ])
    case 'ImportOpml':
      return [model, readOpmlCmd(msg.file)]
    case 'OpmlRead':
      return onLibrary(
        model,
        (library) => {
          // The feeds not followed yet, each read from the web right away
          const added: Feed[] = msg.subscriptions
            .filter(
              (subscription) => feedOf(model, subscription.url) === undefined,
            )
            .map((subscription) => ({
              url: subscription.url,
              title: subscription.title,
              siteUrl: null,
              addedAt: msg.at,
              lastFetchedAt: null,
              error: null,
            }))
          const [next, fetchCmd] = startFetching(
            {
              ...withLibrary(model, {
                ...library,
                feeds: [...library.feeds, ...added].sort((a, b) =>
                  a.title.localeCompare(b.title),
                ),
              }),
              notice:
                added.length === 0
                  ? 'Every feed of this file is followed already'
                  : null,
            },
            added.map((feed) => feed.url),
          )
          return syncSoon([
            next,
            Cmd.batch([saveCmd({ feeds: added }), fetchCmd]),
          ])
        },
        () => [{ ...model, notice: 'Your feeds are not read yet' }, Cmd.none()],
      )
    case 'ExportOpml':
      return [model, exportCmd(libraryOf(model).feeds, model.profile)]
    case 'Failed':
      return [{ ...model, notice: msg.error }, Cmd.none()]
    case 'CloseNotice':
      return [{ ...model, notice: null }, Cmd.none()]
    case 'WorkerVersionLoaded':
      return [
        {
          ...model,
          workerVersion:
            msg.deployed === null
              ? { _tag: 'Unreachable' }
              : { _tag: 'Known', deployed: msg.deployed },
        },
        Cmd.none(),
      ]
    case 'PageOutdated':
      return model.outdated
        ? [model, Cmd.none()]
        : [{ ...model, outdated: true }, Cmd.none()]
    case 'ReloadPage':
      return [
        model,
        Task.attempt(
          Task.fromLambda(() => window.location.reload()),
          (): Msg => ({ _tag: 'NoOp' }),
        ),
      ]
    case 'ReadStamped':
      return onLibrary(model, (library) =>
        syncSoon([
          withLibrary(model, {
            ...library,
            readMarks: {
              ...library.readMarks,
              ...Object.fromEntries(msg.marks.map((mark) => [mark.id, mark])),
            },
          }),
          Cmd.none(),
        ]),
      )
    case 'FeedRemovalStamped':
      return onLibrary(model, (library) =>
        syncSoon([
          withLibrary(model, {
            ...library,
            feedRemovals: {
              ...library.feedRemovals,
              [msg.removal.url]: msg.removal.at,
            },
          }),
          Cmd.none(),
        ]),
      )
    case 'SyncDue':
      return msg.seq === model.syncSeq ? startSync(model) : [model, Cmd.none()]
    case 'SyncNow':
      return startSync(model)
    case 'SyncTick': {
      const syncedAt = lastSyncedAt(model.sync)
      const fresh = syncedAt !== null && msg.at - syncedAt < SYNC_FRESH_MS
      return fresh || isSyncing(model.sync)
        ? [model, Cmd.none()]
        : startSync(model)
    }
    case 'SyncPulled': {
      if (model.sync._tag !== 'KeyOn') {
        return [model, Cmd.none()]
      }
      const key = model.sync.key
      const replacing = model.sync.replacing
      // A sync starts only with the library read (`startSync`)
      return onLibrary(model, (library) => {
        const remote = msg.pulled.snapshot
        // Joined with Replace: this device starts empty, so the merge is the
        // synced data alone, its profile included; with nothing synced yet
        // there is nothing to replace with, and it merges
        const replace = replacing && remote !== null
        const base: Model = replace
          ? {
              ...withLibrary(model, EMPTY_LIBRARY),
              selection: { _tag: 'All' },
              selectedArticle: null,
            }
          : model
        const baseLibrary = replace ? EMPTY_LIBRARY : library
        const merged = mergeSnapshots(
          localSnapshot(baseLibrary, replace ? null : model.profile),
          remote ?? EMPTY_SNAPSHOT,
          msg.at,
        )
        const [replaced, feedsCmd] = applySnapshot(
          base,
          baseLibrary,
          merged,
          replace,
        )
        const withFeeds = replacing
          ? syncStep(replaced, { _tag: 'Replaced' })
          : replaced
        // The name and picture chosen last, on every device
        const [applied, profileCmd] =
          merged.profile === null
            ? [withFeeds, Cmd.none<Msg>()]
            : update(
                {
                  _tag: 'Profile',
                  msg: {
                    _tag: 'Synced',
                    name: merged.profile.name,
                    seed: merged.profile.seed,
                    changedAt: merged.profile.at,
                  },
                },
                withFeeds,
              )
        const applyCmd = Cmd.batch([feedsCmd, profileCmd])
        // Nothing new for the server: the sync is over
        if (remote !== null && sameSnapshot(merged, remote)) {
          const [finished, finishCmd] = syncFinished(applied, msg.at)
          return [finished, Cmd.batch([applyCmd, finishCmd])]
        }
        return [
          applied,
          Cmd.batch([applyCmd, pushCmd(key, merged, msg.pulled.version)]),
        ]
      })
    }
    case 'SyncPushed':
      if (model.sync._tag !== 'KeyOn') {
        return [model, Cmd.none()]
      }
      // Another device wrote first: merge with what it wrote, and try again
      return msg.pushed._tag === 'Conflict'
        ? [model, pullCmd(model.sync.key)]
        : syncFinished(model, msg.at)
    case 'SyncRunFailed':
      return [
        syncStep(model, { _tag: 'SyncFailed', error: msg.error }),
        Cmd.none(),
      ]
    case 'NoOp':
      return [model, Cmd.none()]
  }
}

// --- Commands

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

const loadCmd = (): Cmd<Msg> =>
  Task.attempt(Task.fromPromise(loadAll), (result) =>
    result.match<Msg>(
      (stored) => ({ _tag: 'Loaded', stored, at: Date.now() }),
      (error: unknown) => ({ _tag: 'LoadFailed', error: errorText(error) }),
    ),
  )

const addCmd = (url: string): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() => loadFeed(url, defaultDeps())),
    (result) =>
      result.match<Msg>(
        (loaded) => ({ _tag: 'FeedAdded', loaded, at: Date.now() }),
        (error: unknown) => ({ _tag: 'AddFailed', error: errorText(error) }),
      ),
  )

const fetchFeedCmd = (url: string): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() => loadFeed(url, defaultDeps())),
    (result) =>
      result.match<Msg>(
        (loaded) => ({ _tag: 'FeedFetched', url, loaded, at: Date.now() }),
        (error: unknown) => ({
          _tag: 'FeedFailed',
          url,
          error: errorText(error),
          at: Date.now(),
        }),
      ),
  )

const doneOrFailed =
  (what: string) =>
  (result: { match: <R>(ok: () => R, err: (e: unknown) => R) => R }): Msg =>
    result.match<Msg>(
      () => ({ _tag: 'NoOp' }),
      (error) => ({ _tag: 'Failed', error: `${what} (${errorText(error)})` }),
    )

const saveCmd = (changes: Parameters<typeof saveChanges>[0]): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() => saveChanges(changes)),
    doneOrFailed('Could not save on this device'),
  )

// Saves articles marked read or unread, with when, for sync
const saveReadCmd = (changed: Article[]): Cmd<Msg> =>
  changed.length === 0
    ? Cmd.none()
    : Task.attempt(
        Task.fromPromise(async () => {
          const at = Date.now()
          const marks = changed.map((article): ReadMark => ({
            id: article.id,
            read: article.read,
            at,
          }))
          await saveChanges({ articles: changed, readMarks: marks })
          return marks
        }),
        (result) =>
          result.match<Msg>(
            (marks) => ({ _tag: 'ReadStamped', marks }),
            (error: unknown) => ({
              _tag: 'Failed',
              error: `Could not save on this device (${errorText(error)})`,
            }),
          ),
      )

// Removes a feed removed elsewhere (sync keeps the removal itself)
const removeFeedCmd = (url: string): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() => removeFeed(url)),
    doneOrFailed('Could not remove the feed'),
  )

// Removes a feed removed here, and keeps when, for sync
const removeAndStampCmd = (url: string): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(async () => {
      await removeFeed(url)
      const removal: FeedRemoval = { url, at: Date.now() }
      await saveChanges({ feedRemovals: [removal] })
      return removal
    }),
    (result) =>
      result.match<Msg>(
        (removal) => ({ _tag: 'FeedRemovalStamped', removal }),
        (error: unknown) => ({
          _tag: 'Failed',
          error: `Could not remove the feed (${errorText(error)})`,
        }),
      ),
  )

const SYNC_URL = import.meta.env.VITE_SYNC_URL

const pullCmd = (key: string): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() => pullSnapshot(SYNC_URL, key)),
    (result) =>
      result.match<Msg>(
        (pulled) => ({ _tag: 'SyncPulled', pulled, at: Date.now() }),
        (error: unknown) => ({
          _tag: 'SyncRunFailed',
          error: syncError(error),
        }),
      ),
  )

const pushCmd = (
  key: string,
  snapshot: Snapshot,
  version: number | null,
): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() => pushSnapshot(SYNC_URL, key, snapshot, version)),
    (result) =>
      result.match<Msg>(
        (pushed) => ({ _tag: 'SyncPushed', pushed, at: Date.now() }),
        (error: unknown) => ({
          _tag: 'SyncRunFailed',
          error: syncError(error),
        }),
      ),
  )

// A failed sync in words: a fetch that could not reach the server says so
const syncError = (error: unknown): string =>
  error instanceof TypeError ? 'Cannot reach the sync server' : errorText(error)

const readOpmlCmd = (file: Blob): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() => file.text()),
    (result) =>
      result.match<Msg>(
        (text) => {
          const subscriptions = parseOpml(text)
          return typeof subscriptions === 'string'
            ? { _tag: 'Failed', error: subscriptions }
            : { _tag: 'OpmlRead', subscriptions, at: Date.now() }
        },
        (error: unknown) => ({ _tag: 'Failed', error: errorText(error) }),
      ),
  )

// The text of an article to copy: its title, its link and its paragraphs
export const articleText = (article: Article, feedTitle: string): string =>
  [
    article.title,
    [feedTitle, article.link]
      .filter((part) => part !== '' && part !== null)
      .join(' · '),
    htmlToParagraphs(articleContent(article)) || article.summary,
  ]
    .filter((part) => part !== '')
    .join('\n\n')

// Copies an article as plain text and, where the browser can, as the
// sanitized HTML too, so a paste into a document keeps its headings and links
const copyArticleCmd = (article: Article, feedTitle: string): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(async () => {
      const text = articleText(article, feedTitle)
      const content = articleContent(article)
      if (content !== '' && typeof ClipboardItem !== 'undefined') {
        const html = `<h1>${escapeHtml(article.title)}</h1>${sanitizeHtml(content, article.link ?? article.feedUrl)}`
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/plain': new Blob([text], { type: 'text/plain' }),
            'text/html': new Blob([html], { type: 'text/html' }),
          }),
        ])
      } else {
        await navigator.clipboard.writeText(text)
      }
    }),
    (result) =>
      result.match<Msg>(
        () => ({ _tag: 'ArticleCopied', id: article.id }),
        (error: unknown) => ({
          _tag: 'Failed',
          error: `Could not copy the article (${errorText(error)})`,
        }),
      ),
  )

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const workerVersionCmd = (): Cmd<Msg> =>
  Task.attempt(Task.fromPromise(fetchWorkerVersion), (result) =>
    result.match<Msg>(
      (deployed) => ({ _tag: 'WorkerVersionLoaded', deployed }),
      () => ({ _tag: 'WorkerVersionLoaded', deployed: null }),
    ),
  )

// Downloads the feeds as an OPML file
const exportCmd = (feeds: Feed[], profile: ProfileModel): Cmd<Msg> =>
  Task.attempt(
    Task.fromLambda(() => {
      const blob = new Blob(
        [
          toOpml(
            feeds.map(({ url, title }) => ({ url, title })),
            `${displayName(profile, APP_NAME)} feeds`,
          ),
        ],
        { type: 'text/x-opml' },
      )
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = fileNameOf(profile, APP_NAME, 'feeds.opml')
      link.click()
      URL.revokeObjectURL(link.href)
    }),
    doneOrFailed('Could not export the feeds'),
  )

export const selectionTitle = (model: Model, selection: Selection): string => {
  switch (selection._tag) {
    case 'All':
      return 'All articles'
    case 'Unread':
      return 'Unread'
    case 'Feed':
      return feedOf(model, selection.url)?.title ?? 'Feed'
  }
}
