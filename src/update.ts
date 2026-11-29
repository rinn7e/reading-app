/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { Cmd, Task } from 'tea-cup-fp'

import {
  type LoadedFeed,
  defaultDeps,
  loadFeed,
  normalizeAddress,
} from './common/feed/fetch'
import { parseOpml, toOpml } from './common/feed/opml'
import { type ParsedItem } from './common/feed/parse'
import { sanitizeHtml } from './common/html/sanitize'
import { htmlToParagraphs } from './common/html/text'
import {
  type Article,
  type Feed,
  articleContent,
  articleIdOf,
  articleTime,
} from './common/type/feed'
import {
  type LayoutModel,
  type LayoutMsg,
  initLayout,
  layoutUpdate,
} from './layout/layout'
import {
  DEFAULT_READING,
  type Reading,
  initReading,
  readingUpdate,
} from './reading/reading'
import { loadAll, removeFeed, saveChanges } from './storage/db'
import { type SyncModel, initSync, syncUpdate } from './sync/sync'
import {
  DEFAULT_THEME,
  type ThemeModel,
  loadTheme,
  themeUpdate,
} from './theme/theme'
import { type Model, type Msg, type Selection } from './type'

// A feed is read again from the web when the page opens, once it is older
// than this
export const STALE_MS = 15 * 60 * 1000
// The articles kept per feed, the newest; older ones are dropped
export const MAX_ARTICLES_PER_FEED = 200

export const modelWith = (
  layout: LayoutModel,
  reading: Reading = DEFAULT_READING,
  sync: SyncModel = { _tag: 'Off', joinKey: '', joinError: null },
  theme: ThemeModel = DEFAULT_THEME,
): Model => ({
  layout,
  reading,
  sync,
  theme,
  load: { _tag: 'Loading' },
  feeds: [],
  articles: [],
  selection: { _tag: 'All' },
  selectedArticle: null,
  copiedArticle: null,
  dialog: null,
  addUrl: '',
  adding: { _tag: 'Idle' },
  fetching: [],
  notice: null,
})

export const init = (): [Model, Cmd<Msg>] => [
  modelWith(initLayout(), initReading(), initSync(), loadTheme()),
  loadCmd(),
]

// A step of the layout, from the page itself
const layoutStep = (model: Model, msg: LayoutMsg): Model => ({
  ...model,
  layout: layoutUpdate(msg, model.layout)[0],
})

// --- Reading the model

export const isStale = (feed: Feed, now: number): boolean =>
  feed.lastFetchedAt === null || now - feed.lastFetchedAt > STALE_MS

const newestFirst = (a: Article, b: Article) => articleTime(b) - articleTime(a)

// The articles on screen, newest first
export const visibleArticles = (model: Model): Article[] =>
  model.articles
    .filter((article) => {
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
  model.articles.filter(
    (article) =>
      !article.read && (feedUrl === undefined || article.feedUrl === feedUrl),
  ).length

export const feedOf = (model: Model, url: string): Feed | undefined =>
  model.feeds.find((feed) => feed.url === url)

// --- Pure sub-updaters

// The articles after a feed was read: an item seen before keeps whether it
// was read and when it was first seen, a new one is unread, and the feed
// keeps its `MAX_ARTICLES_PER_FEED` newest. What to save and to remove comes
// with it
export const mergeFetched = (
  articles: Article[],
  feedUrl: string,
  items: ParsedItem[],
  now: number,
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
      read: before?.read ?? false,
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
  model: Model,
  isTarget: (article: Article) => boolean,
  read: (article: Article) => boolean,
): [Model, Article[]] => {
  const changed: Article[] = []
  const articles = model.articles.map((article) => {
    if (!isTarget(article) || article.read === read(article)) {
      return article
    }
    const next = { ...article, read: read(article) }
    changed.push(next)
    return next
  })
  return [{ ...model, articles }, changed]
}

// A feed read from the web, new or known: its title and state, and its
// articles merged
const applyFetched = (
  model: Model,
  feed: Feed,
  loaded: LoadedFeed,
  at: number,
): [Model, Cmd<Msg>] => {
  const nextFeed: Feed = {
    ...feed,
    title: loaded.feed.title,
    siteUrl: loaded.feed.siteUrl,
    lastFetchedAt: at,
    error: null,
  }
  const merged = mergeFetched(model.articles, feed.url, loaded.feed.items, at)
  const exists = model.feeds.some((known) => known.url === feed.url)
  return [
    {
      ...model,
      feeds: exists
        ? model.feeds.map((known) =>
            known.url === feed.url ? nextFeed : known,
          )
        : [...model.feeds, nextFeed],
      articles: merged.articles,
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

export const update = (msg: Msg, model: Model): [Model, Cmd<Msg>] => {
  switch (msg._tag) {
    case 'Loaded': {
      // The feeds kept here show at once; the stale ones are read again
      const loaded = {
        ...model,
        load: { _tag: 'Ready' as const },
        feeds: msg.stored.feeds.sort((a, b) => a.title.localeCompare(b.title)),
        articles: msg.stored.articles,
      }
      return startFetching(
        loaded,
        loaded.feeds.filter((feed) => isStale(feed, msg.at)).map((f) => f.url),
      )
    }
    case 'LoadFailed':
      return [
        { ...model, load: { _tag: 'Failed', error: msg.error } },
        Cmd.none(),
      ]
    case 'AddUrlChanged':
      return [{ ...model, addUrl: msg.url }, Cmd.none()]
    case 'AddSubmitted': {
      const url = normalizeAddress(model.addUrl)
      if (url === null) {
        return [
          {
            ...model,
            adding: {
              _tag: 'Failed',
              error: 'Type the address of a feed or a site',
            },
          },
          Cmd.none(),
        ]
      }
      if (feedOf(model, url) !== undefined) {
        return [
          {
            ...model,
            adding: { _tag: 'Failed', error: 'You follow this feed already' },
          },
          Cmd.none(),
        ]
      }
      return [{ ...model, adding: { _tag: 'Adding' } }, addCmd(url)]
    }
    case 'FeedAdded': {
      // The address may have led to a feed followed already
      if (feedOf(model, msg.loaded.url) !== undefined) {
        return [
          {
            ...model,
            adding: { _tag: 'Failed', error: 'You follow this feed already' },
          },
          Cmd.none(),
        ]
      }
      const feed: Feed = {
        url: msg.loaded.url,
        title: msg.loaded.feed.title,
        siteUrl: msg.loaded.feed.siteUrl,
        addedAt: msg.at,
        lastFetchedAt: null,
        error: null,
      }
      const [next, cmd] = applyFetched(model, feed, msg.loaded, msg.at)
      return [
        {
          ...next,
          feeds: [...next.feeds].sort((a, b) => a.title.localeCompare(b.title)),
          addUrl: '',
          adding: { _tag: 'Idle' },
          selection: { _tag: 'Feed', url: feed.url },
          // The dialog closes on its new feed
          dialog: null,
          layout: layoutUpdate(
            { _tag: 'ShowOnPhone', panel: 'articles' },
            next.layout,
          )[0],
        },
        cmd,
      ]
    }
    case 'AddFailed':
      return [
        { ...model, adding: { _tag: 'Failed', error: msg.error } },
        Cmd.none(),
      ]
    case 'RefreshAll':
      return startFetching(
        model,
        model.feeds.map((feed) => feed.url),
      )
    case 'FeedFetched': {
      const feed = feedOf(model, msg.url)
      // A feed removed while it was read is left out
      return feed === undefined
        ? [
            { ...model, fetching: model.fetching.filter((u) => u !== msg.url) },
            Cmd.none(),
          ]
        : applyFetched(model, feed, msg.loaded, msg.at)
    }
    case 'FeedFailed': {
      const feed = feedOf(model, msg.url)
      const fetching = model.fetching.filter((url) => url !== msg.url)
      if (feed === undefined) {
        return [{ ...model, fetching }, Cmd.none()]
      }
      const failed: Feed = { ...feed, error: msg.error, lastFetchedAt: msg.at }
      return [
        {
          ...model,
          fetching,
          feeds: model.feeds.map((known) =>
            known.url === msg.url ? failed : known,
          ),
        },
        saveCmd({ feeds: [failed] }),
      ]
    }
    case 'Select': {
      const shown = layoutStep(
        { ...model, selection: msg.selection },
        { _tag: 'ShowOnPhone', panel: 'articles' },
      )
      return [
        // In focus the articles of the feed float out, if they do not yet
        shown.layout.focused && !shown.layout.floatingSides.includes('articles')
          ? layoutStep(shown, { _tag: 'TogglePanel', panel: 'articles' })
          : shown,
        Cmd.none(),
      ]
    }
    case 'SelectArticle': {
      const [next, changed] = withRead(
        model,
        (article) => article.id === msg.id,
        () => true,
      )
      const shown = layoutStep(
        { ...next, selectedArticle: msg.id, copiedArticle: null },
        { _tag: 'ShowOnPhone', panel: 'content' },
      )
      return [
        // In focus the floating panels give the reader back to the article
        shown.layout.focused
          ? layoutStep(shown, { _tag: 'CloseAllFloating' })
          : shown,
        saveCmd({ articles: changed }),
      ]
    }
    case 'Layout': {
      const [layout, cmd] = layoutUpdate(msg.msg, model.layout)
      return [
        { ...model, layout },
        cmd.map((layoutMsg): Msg => ({ _tag: 'Layout', msg: layoutMsg })),
      ]
    }
    case 'Reading': {
      const [reading, cmd] = readingUpdate(msg.msg, model.reading)
      return [
        { ...model, reading },
        cmd.map((readingMsg): Msg => ({ _tag: 'Reading', msg: readingMsg })),
      ]
    }
    case 'Theme': {
      const [theme, cmd] = themeUpdate(msg.msg, model.theme)
      return [
        { ...model, theme },
        cmd.map((themeMsg): Msg => ({ _tag: 'Theme', msg: themeMsg })),
      ]
    }
    case 'Sync': {
      const [sync, cmd] = syncUpdate(msg.msg, model.sync)
      return [
        { ...model, sync },
        cmd.map((syncMsg): Msg => ({ _tag: 'Sync', msg: syncMsg })),
      ]
    }
    case 'CopyArticle': {
      const article = model.articles.find((a) => a.id === msg.id)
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
      return [{ ...model, copiedArticle: msg.id }, Cmd.none()]
    case 'OpenDialog':
      // The form of a new feed opens empty
      return [
        msg.dialog._tag === 'AddFeed'
          ? {
              ...model,
              dialog: msg.dialog,
              addUrl: '',
              adding: { _tag: 'Idle' },
            }
          : { ...model, dialog: msg.dialog },
        Cmd.none(),
      ]
    case 'CloseDialog':
      return [{ ...model, dialog: null }, Cmd.none()]
    case 'ToggleRead': {
      const [next, changed] = withRead(
        model,
        (article) => article.id === msg.id,
        (article) => !article.read,
      )
      return [next, saveCmd({ articles: changed })]
    }
    case 'MarkAllRead': {
      const ids = new Set(visibleArticles(model).map((article) => article.id))
      const [next, changed] = withRead(
        model,
        (article) => ids.has(article.id),
        () => true,
      )
      return [next, saveCmd({ articles: changed })]
    }
    case 'RemoveFeed':
      return [
        {
          ...model,
          feeds: model.feeds.filter((feed) => feed.url !== msg.url),
          articles: model.articles.filter(
            (article) => article.feedUrl !== msg.url,
          ),
          selection:
            model.selection._tag === 'Feed' && model.selection.url === msg.url
              ? { _tag: 'All' }
              : model.selection,
          selectedArticle:
            model.articles.find((a) => a.id === model.selectedArticle)
              ?.feedUrl === msg.url
              ? null
              : model.selectedArticle,
          dialog: null,
        },
        removeCmd(msg.url),
      ]
    case 'ImportOpml':
      return [model, readOpmlCmd(msg.file)]
    case 'OpmlRead': {
      // The feeds not followed yet, each read from the web right away
      const added: Feed[] = msg.subscriptions
        .filter((subscription) => feedOf(model, subscription.url) === undefined)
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
          ...model,
          feeds: [...model.feeds, ...added].sort((a, b) =>
            a.title.localeCompare(b.title),
          ),
          notice:
            added.length === 0
              ? 'Every feed of this file is followed already'
              : null,
        },
        added.map((feed) => feed.url),
      )
      return [next, Cmd.batch([saveCmd({ feeds: added }), fetchCmd])]
    }
    case 'ExportOpml':
      return [model, exportCmd(model.feeds)]
    case 'Failed':
      return [{ ...model, notice: msg.error }, Cmd.none()]
    case 'CloseNotice':
      return [{ ...model, notice: null }, Cmd.none()]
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

const removeCmd = (url: string): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() => removeFeed(url)),
    doneOrFailed('Could not remove the feed'),
  )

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

// Downloads the feeds as an OPML file
const exportCmd = (feeds: Feed[]): Cmd<Msg> =>
  Task.attempt(
    Task.fromLambda(() => {
      const blob = new Blob(
        [toOpml(feeds.map(({ url, title }) => ({ url, title })))],
        { type: 'text/x-opml' },
      )
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = 'rss-reader-subscriptions.opml'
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
