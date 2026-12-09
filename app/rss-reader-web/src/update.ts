/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as t from 'io-ts'
import { sanitizeHtml } from 'reader-ui/html/sanitize'
import { htmlToParagraphs } from 'reader-ui/html/text'
import {
  type LayoutModel,
  type LayoutMsg,
  floatingSidesOf,
  initLayout,
  isFocused,
  layoutSaved,
  layoutUpdate,
  phonePanelOf,
  screenOf,
  storedLayoutOf,
} from 'reader-ui/layout/layout'
import {
  type OverlayMsg,
  ScreenEq,
  initOverlay,
  overlayUpdate,
  readScreen,
} from 'reader-ui/overlay/overlay'
import { accountProfileMsg } from 'reader-ui/profile/account'
import {
  type ProfileState,
  displayName,
  fileNameOf,
  loadProfile,
  profileUpdate,
} from 'reader-ui/profile/profile'
import { profileEntryOf, syncedProfileMsg } from 'reader-ui/profile/sync'
import {
  READING_DEFAULTS,
  type Reading,
  ReadingEq,
  initReading,
  readingUpdate,
} from 'reader-ui/reading/reading'
import {
  type SearchMsg,
  foundWordsOf,
  initSearch,
  reopenSearch,
  searchUpdate,
} from 'reader-ui/search/search'
import {
  isWorkerVersionDue,
  workerVersionCmd,
  workerVersionOf,
} from 'reader-ui/settings/version'
import { takeStartNotice } from 'reader-ui/storage/clear'
import {
  BACKUP_MAX_BYTES,
  TOO_LARGE,
  backupError,
  backupFileName,
  backupSettingsOf,
  backupText,
  deviceToTake,
  saveFile,
  sharesFiles,
} from 'reader-ui/sync/backup'
import { AccountDeletedError } from 'reader-ui/sync/remote'
import {
  type RunStep,
  SYNC_DELAY_MS,
  finishRun,
  isTickDue,
  pushedRun,
  runErrorText,
  startRun,
} from 'reader-ui/sync/run'
import {
  type DeviceKind,
  EMPTY_SETTINGS_BOX,
  EMPTY_SETTINGS_SYNC,
  type Settings,
  type SettingsBox,
  type SettingsSyncStep,
  applySettingsBox,
  changedSettings,
  freshSettingsSync,
  loadSettingsSync,
  makeDeviceCmd,
  readingDefaultsOf,
  saveSettingsSyncCmd,
  settingsBoxOf,
  settingsSyncUpdate,
  startKindOf,
} from 'reader-ui/sync/settings'
import {
  DEFAULT_THEME,
  type ThemeModel,
  ThemeModelEq,
  loadTheme,
  themeUpdate,
} from 'reader-ui/theme/theme'
import {
  NO_TOAST,
  type ToastMsg,
  showToast,
  toastUpdate,
} from 'reader-ui/toast/toast'
import { NO_TOOLTIP, tooltipUpdate } from 'reader-ui/tooltip/tooltip'
import { Cmd, Task, Time } from 'tea-cup-fp'

import { APP_NAME, LAYOUT, type NormalPanel, PROFILE_ENV, STORE } from './app'
import {
  type LoadedFeed,
  defaultDeps,
  loadFeed,
  normalizeAddress,
} from './common/feed/fetch'
import { type Subscription, parseOpml, toOpml } from './common/feed/opml'
import { type ParsedItem } from './common/feed/parse'
import {
  type Article,
  type Feed,
  type Folder,
  articleContent,
  articleIdOf,
  articleTime,
  folderIdOf,
} from './common/type/feed'
import { searchEnvOf } from './search'
import { loadAll, removeFeed, saveChanges } from './storage/db'
import { RSS_SCHEMA } from './storage/schema'
import { type RssBackup, readRssBackup } from './sync/backup'
import { pullSnapshot, pushSnapshot } from './sync/remote'
import {
  EMPTY_SNAPSHOT,
  type FeedRemoval,
  type FolderRemoval,
  type ReadMark,
  type Snapshot,
  changesOf,
  mergeSnapshots,
  sameSnapshot,
  snapshotOf,
} from './sync/snapshot'
import {
  SYNC_ENV,
  type SyncModel,
  type SyncMsg,
  initSync,
  isLastSyncDue,
  syncUpdate,
} from './sync/sync'
import {
  ADD_FEED_DIALOG,
  type AddFeedDialog,
  DIALOG_OVERLAY,
  type Dialog,
  type DialogRequest,
  FEEDS_PANEL_IDLE,
  type FeedDrag,
  type Library,
  type Menu,
  type Model,
  type Msg,
  type NameFolderDialog,
  type SelectedArticle,
  type Selection,
  dialogOf,
} from './type'
import {
  type AppUrl,
  type UrlWrite,
  appUrlOf,
  decodeAppUrl,
  encodeAppUrl,
  urlWriteOf,
} from './url'
import { deployedWorkerVersion } from './version'

// A feed is read again from the web when the page opens, once it is older
// than this
export const STALE_MS = 15 * 60 * 1000
// The articles kept per feed, the newest; older ones are dropped
export const MAX_ARTICLES_PER_FEED = 200
// When a sync runs: shared with the ebook reader (`reader-ui/sync/run`)
export { SYNC_DELAY_MS, SYNC_EVERY_MS, SYNC_FRESH_MS } from 'reader-ui/sync/run'

export const modelWith = (
  layout: LayoutModel<NormalPanel>,
  reading: Reading = READING_DEFAULTS.computer,
  sync: SyncModel = {
    _tag: 'Off',
    joinKey: '',
    joinError: null,
    confirmReplace: false,
    leaving: { _tag: 'None' },
  },
  theme: ThemeModel = DEFAULT_THEME,
  profile: ProfileState = null,
  startKind: DeviceKind = 'computer',
): Model => ({
  layout,
  reading,
  sync,
  theme,
  profile,
  settingsSync: EMPTY_SETTINGS_SYNC,
  startKind,
  load: { _tag: 'Loading' },
  selection: { _tag: 'All' },
  selectedArticle: null,
  dialog: initOverlay(DIALOG_OVERLAY),
  search: initSearch(null),
  feedsPanel: FEEDS_PANEL_IDLE,
  closedFolders: [],
  fetching: [],
  refreshing: null,
  notice: null,
  toast: NO_TOAST,
  tooltip: NO_TOOLTIP,
  syncSeq: 0,
  outdated: false,
  workerVersion: { _tag: 'Unknown' },
  failedIcons: [],
})

export const init = (): [Model, Cmd<Msg>] => {
  const sync = initSync()
  const settingsSync = loadSettingsSync(STORE)
  // The kind of this device, decided once: a new reader starts from the
  // reading settings of its kind, and its id is made with it
  const startKind = startKindOf(settingsSync)
  const model: Model = {
    ...modelWith(
      initLayout(LAYOUT, STORE, readScreen()),
      initReading(STORE, READING_DEFAULTS[startKind]),
      sync,
      loadTheme(STORE),
      // The profile of the sync account, none without one
      loadProfile(PROFILE_ENV, sync._tag === 'KeyOn'),
      startKind,
    ),
    closedFolders: decodeClosedFolders(STORE.read(FOLDERS_KEY)),
    settingsSync,
    // What the clearing of this device left to say (the account of its
    // sync key deleted on another device)
    notice: takeStartNotice(RSS_SCHEMA),
  }
  return [
    model,
    Cmd.batch([
      loadCmd(),
      // This device gets its id and its kind, once
      // (`reader-ui/sync/settings`)
      settingsSync.device === null
        ? makeDeviceCmd(startKind).map((msg): Msg => ({
            _tag: 'SettingsSync',
            msg,
          }))
        : Cmd.none(),
    ]),
  ]
}

// --- The folders closed in the Feeds panel, kept on this device

const FOLDERS_KEY = 'folders:v1'

const StoredFoldersCodec = t.type({ closed: t.array(t.string) })

// Nothing kept, or nothing that can be read: every folder open
export const decodeClosedFolders = (text: string | null): string[] => {
  if (text === null) {
    return []
  }
  try {
    const decoded = StoredFoldersCodec.decode(JSON.parse(text))
    return decoded._tag === 'Right' ? decoded.right.closed : []
  } catch {
    return []
  }
}

// --- The URL (`src/url.ts`)

// The reader moved to a place: the articles on screen and the article open,
// and on a phone the panel that shows it. Once the feeds are loaded, a feed
// or an article that is not there falls back to all the articles
export const showPlace = (model: Model, appUrl: AppUrl): Model => {
  const ready = model.load._tag === 'Ready'
  const all: Selection = { _tag: 'All' }
  const selection =
    ready && !selectionExists(model, appUrl.selection) ? all : appUrl.selection
  const article =
    ready &&
    appUrl.article !== null &&
    !libraryOf(model).articles.some((each) => each.id === appUrl.article)
      ? null
      : appUrl.article
  const phonePanel =
    article !== null
      ? 'content'
      : phonePanelOf(model.layout, LAYOUT) === 'content'
        ? 'articles'
        : phonePanelOf(model.layout, LAYOUT)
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
  folders: [],
  folderRemovals: {},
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
      : { id, copied: false, marks: [] }

// The feed of the article shown, if any
const selectedFeedUrl = (model: Model): string | undefined =>
  libraryOf(model).articles.find(
    (article) => article.id === model.selectedArticle?.id,
  )?.feedUrl

export const isStale = (feed: Feed, now: number): boolean =>
  feed.lastFetchedAt === null || now - feed.lastFetchedAt > STALE_MS

const newestFirst = (a: Article, b: Article) => articleTime(b) - articleTime(a)

const byTitle = (a: Feed, b: Feed) => a.title.localeCompare(b.title)
const byName = (a: Folder, b: Folder) => a.name.localeCompare(b.name)

// The folder a feed shows in: none when it names a folder that is not here
// (removed on another device before the feed was placed elsewhere)
export const folderOfFeed = (library: Library, feed: Feed): string | null => {
  const id = folderIdOf(feed)
  return id !== null && library.folders.some((folder) => folder.id === id)
    ? id
    : null
}

// The feeds of a folder, or the ones in none (`null`)
export const feedsIn = (library: Library, folderId: string | null): Feed[] =>
  library.feeds.filter((feed) => folderOfFeed(library, feed) === folderId)

export const folderOf = (model: Model, id: string): Folder | undefined =>
  libraryOf(model).folders.find((folder) => folder.id === id)

// The menu open in the Feeds panel, if any
export const menuOf = (model: Model): Menu | null =>
  model.feedsPanel._tag === 'Menu' ? model.feedsPanel.menu : null

// The feed dragged in the Feeds panel, if any
export const feedDragOf = (model: Model): FeedDrag | null =>
  model.feedsPanel._tag === 'Dragging' ? model.feedsPanel.drag : null

// The addresses of the feeds whose articles are on screen, all for none
const selectedFeeds = (model: Model): Set<string> | null => {
  switch (model.selection._tag) {
    case 'All':
    case 'Unread':
      return null
    case 'Feed':
      return new Set([model.selection.url])
    case 'Folder':
      return new Set(
        feedsIn(libraryOf(model), model.selection.id).map((feed) => feed.url),
      )
  }
}

// The articles on screen, newest first
export const visibleArticles = (model: Model): Article[] => {
  const feeds = selectedFeeds(model)
  return libraryOf(model)
    .articles.filter(
      (article) =>
        (feeds === null || feeds.has(article.feedUrl)) &&
        (model.selection._tag !== 'Unread' || !article.read),
    )
    .sort(newestFirst)
}

// The unread articles of each feed, by its address, in one walk over the
// articles (the Feeds panel adds them up for a folder and for all)
export const unreadCounts = (library: Library): Map<string, number> =>
  library.articles.reduce(
    (counts, article) =>
      article.read
        ? counts
        : counts.set(article.feedUrl, (counts.get(article.feedUrl) ?? 0) + 1),
    new Map<string, number>(),
  )

export const feedOf = (model: Model, url: string): Feed | undefined =>
  libraryOf(model).feeds.find((feed) => feed.url === url)

// Whether the feed or folder of a place is here
const selectionExists = (model: Model, selection: Selection): boolean => {
  switch (selection._tag) {
    case 'All':
    case 'Unread':
      return true
    case 'Feed':
      return feedOf(model, selection.url) !== undefined
    case 'Folder':
      return folderOf(model, selection.id) !== undefined
  }
}

// Why a folder cannot take a name, if it cannot: the names are told apart
// whatever their case, so a file imported finds its folder by name
export const folderNameError = (
  library: Library,
  id: string | null,
  name: string,
): string | null =>
  name === ''
    ? 'Type a name for the folder'
    : library.folders.some(
          (folder) =>
            folder.id !== id &&
            folder.name.toLowerCase() === name.toLowerCase(),
        )
      ? 'There is a folder of this name already'
      : null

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

// --- The article on screen

// An article shown in the content panel: it is read. `marks` are the words
// of the search it was opened from, marked in it
const selectArticle = (
  model: Model,
  id: string,
  marks: string[],
): [Model, Cmd<Msg>] =>
  onLibrary(model, (library) => {
    const [next, changed] = withRead(
      library,
      (article) => article.id === id,
      () => true,
    )
    const shown = layoutStep(
      {
        ...withLibrary(model, next),
        selectedArticle: { id, copied: false, marks },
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

// --- The search (`reader-ui/search`, `src/search.ts`), in its dialog

// The search goes on while its dialog is closed: a step of a search still
// running lands in the search kept
const searchStep = (
  model: Model,
  msg: SearchMsg<string>,
): [Model, Cmd<Msg>] => {
  // A result is picked only from the dialog open, and only one whose
  // article is still here is marked
  const picking = msg._tag === 'Pick'
  if (
    picking &&
    (dialogOf(model)?._tag !== 'Search' ||
      !isArticleHere(model, msg.hit.target))
  ) {
    return [model, Cmd.none()]
  }
  const [search, cmd] = searchUpdate(
    msg,
    model.search,
    searchEnvOf(libraryOf(model)),
  )
  const searchCmd = cmd.map((searchMsg): Msg => ({
    _tag: 'Search',
    msg: searchMsg,
  }))
  if (!picking) {
    return [{ ...model, search }, searchCmd]
  }
  // Marked with the words its results were found with
  const [opened, openCmd] = openFound(
    { ...model, search },
    msg.hit.target,
    foundWordsOf(search.run),
  )
  return [opened, Cmd.batch([searchCmd, openCmd])]
}

const isArticleHere = (model: Model, id: string): boolean =>
  libraryOf(model).articles.some((article) => article.id === id)

// The search dialog opens as it was left, or on the feed on screen
const openSearch = (model: Model): [Model, Cmd<Msg>] => {
  const [search, cmd] = reopenSearch(
    model.search,
    model.selection._tag === 'Feed' ? model.selection.url : null,
    {
      isSource: (url) => feedOf(model, url) !== undefined,
      isFound: (id) => isArticleHere(model, id),
    },
    searchEnvOf(libraryOf(model)),
  )
  const [opened, openCmd] = openDialog({ ...model, search }, { _tag: 'Search' })
  return [
    opened,
    Cmd.batch([
      openCmd,
      cmd.map((searchMsg): Msg => ({ _tag: 'Search', msg: searchMsg })),
    ]),
  ]
}

// A result picked: the dialog closes on its article, shown with the words
// found marked, among the articles of its feed when the ones on screen do
// not hold it
const openFound = (
  model: Model,
  id: string,
  words: string[],
): [Model, Cmd<Msg>] => {
  const article = libraryOf(model).articles.find((each) => each.id === id)
  if (article === undefined) {
    return [model, Cmd.none()]
  }
  const [closed, closeCmd] = closeDialog(model)
  const placed: Model = visibleArticles(closed).some((each) => each.id === id)
    ? closed
    : { ...closed, selection: { _tag: 'Feed', url: article.feedUrl } }
  const [shown, cmd] = selectArticle(placed, id, words)
  return [shown, Cmd.batch([closeCmd, cmd])]
}

// --- The dialog (`reader-ui/overlay`)

const dialogStep = (
  model: Model,
  msg: OverlayMsg<Dialog>,
): [Model, Cmd<Msg>] => {
  const [dialog, cmd] = overlayUpdate(msg, model.dialog)
  return [
    { ...model, dialog },
    cmd.map((overlayMsg): Msg => ({ _tag: 'DialogOverlay', msg: overlayMsg })),
  ]
}

const openDialog = (model: Model, dialog: Dialog): [Model, Cmd<Msg>] =>
  dialogStep(model, {
    _tag: 'Open',
    item: dialog,
    screen: screenOf(model.layout),
    skipAnimation: false,
  })

const closeDialog = (model: Model): [Model, Cmd<Msg>] =>
  dialogStep(model, { _tag: 'Close' })

// The dialog open, changed where it is (a form typed in, a search on its
// way): an overlay open takes its new payload with no command
const withDialogShown = (model: Model, dialog: Dialog): Model =>
  openDialog(model, dialog)[0]

// A change of the form that adds a feed, while its dialog is open
const withAddForm = (
  model: Model,
  change: (form: AddFeedDialog) => AddFeedDialog,
): Model => {
  const dialog = dialogOf(model)
  return dialog?._tag === 'AddFeed'
    ? withDialogShown(model, change(dialog))
    : model
}

// A change of the form that names a folder, while its dialog is open
const withFolderForm = (
  model: Model,
  change: (form: NameFolderDialog) => NameFolderDialog,
): Model => {
  const dialog = dialogOf(model)
  return dialog?._tag === 'NameFolder'
    ? withDialogShown(model, change(dialog))
    : model
}

const dialogFor = (model: Model, request: DialogRequest): Dialog => {
  switch (request._tag) {
    case 'AddFeed':
      return ADD_FEED_DIALOG
    case 'NewFolder':
      return { _tag: 'NameFolder', id: null, name: '', error: null }
    case 'RenameFolder':
      return {
        _tag: 'NameFolder',
        id: request.id,
        name: folderOf(model, request.id)?.name ?? '',
        error: null,
      }
    case 'RemoveFeed':
    case 'RemoveFolder':
    case 'RemoveAllFeeds':
    case 'Settings':
      return request
    case 'Search':
      return request
  }
}

// A feed into a folder or out of any (`null`): stamped first, so the later
// move wins in sync (`FeedMoved`). Nothing to do when it is there already
const moveFeed = (
  model: Model,
  url: string,
  folderId: string | null,
): [Model, Cmd<Msg>] => {
  const feed = feedOf(model, url)
  const closed = { ...model, feedsPanel: FEEDS_PANEL_IDLE }
  return feed === undefined || folderOfFeed(libraryOf(model), feed) === folderId
    ? [closed, Cmd.none()]
    : [
        closed,
        stampCmd((at): Msg => ({
          _tag: 'FeedMoved',
          url,
          folder: { id: folderId, at },
        })),
      ]
}

const withClosedFolders = (
  model: Model,
  closedFolders: string[],
): [Model, Cmd<Msg>] => [
  { ...model, closedFolders },
  saveClosedFoldersCmd(closedFolders),
]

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

// Once the last feed of a press of the refresh button answers, how many
// articles came that were not kept at the press
const refreshAnswered = ([model, cmd]: [Model, Cmd<Msg>]): [
  Model,
  Cmd<Msg>,
] => {
  if (model.refreshing === null || model.fetching.length > 0) {
    return [model, cmd]
  }
  const kept = new Set(model.refreshing)
  const found = libraryOf(model).articles.filter(
    (article) => !kept.has(article.id),
  ).length
  const [told, toastCmd] = toastStep(
    { ...model, refreshing: null },
    found === 0
      ? showToast('No new articles', 'Info')
      : showToast(
          found === 1 ? '1 new article' : `${found} new articles`,
          'Done',
        ),
  )
  return [told, Cmd.batch([cmd, toastCmd])]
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

// A step of the sync run (`reader-ui/sync/run`) made true: its sync model,
// and the pull it asks for
const runStep = (model: Model, step: RunStep): [Model, Cmd<Msg>] =>
  followAccount(model, [
    { ...model, sync: step.sync },
    Cmd.batch([
      step.pull === null ? Cmd.none() : pullCmd(step.pull),
      step.cmd.map((msg): Msg => ({ _tag: 'Sync', msg })),
    ]),
  ])

// The profile follows the account, whatever step moved the sync key
// (`accountProfileMsg`): made with an account created here, forgetting the
// one set aside once a join went well, set aside when sync is turned off,
// dropped by a join refused
const followAccount = (
  before: Model,
  [after, cmd]: [Model, Cmd<Msg>],
): [Model, Cmd<Msg>] => {
  const profileMsg = accountProfileMsg(before.sync, after.sync)
  if (profileMsg === null) {
    return [after, cmd]
  }
  const [followed, profileCmd] = update(
    { _tag: 'Profile', msg: profileMsg },
    after,
  )
  return [followed, Cmd.batch([cmd, profileCmd])]
}

// Starts a sync, or asks for one more after the one running, once the
// library is read, and never in a page that is out of date (another tab may
// have cleared this device)
const startSync = (model: Model): [Model, Cmd<Msg>] =>
  model.load._tag !== 'Ready' || model.outdated
    ? [model, Cmd.none()]
    : runStep(model, startRun(model.sync, SYNC_ENV))

// The last sync of a Log out, or, when none can run (nothing read yet, or
// the page is out of date), the clearing at once
const lastSync = (model: Model): [Model, Cmd<Msg>] => {
  if (model.load._tag === 'Ready' && !model.outdated) {
    return startSync(model)
  }
  const [sync, cmd] = syncUpdate({ _tag: 'LastSyncSkipped' }, model.sync)
  return [{ ...model, sync }, cmd.map((msg): Msg => ({ _tag: 'Sync', msg }))]
}

// The snapshot of this device
export const localSnapshot = (
  library: Library,
  // None: this device sends no profile (no account yet, or a join with
  // Replace, which takes the synced one)
  profile: ProfileState,
  settings: SettingsBox = EMPTY_SETTINGS_BOX,
): Snapshot =>
  snapshotOf(
    library.feeds,
    Object.entries(library.feedRemovals).map(([url, at]) => ({ url, at })),
    Object.values(library.readMarks),
    profileEntryOf(profile),
    {
      folders: library.folders,
      removals: Object.entries(library.folderRemovals).map(([id, at]) => ({
        id,
        at,
      })),
    },
    settings,
  )

// --- The backup file (`sync/backup.ts`)

// What this device keeps, as a backup file: the snapshot of its box with
// no other device, and the settings of this device apart
export const backupOf = (
  model: Model,
  library: Library,
  at: number,
): RssBackup => {
  const snapshot = localSnapshot(
    library,
    model.profile,
    settingsBoxHere(model, false),
  )
  const { settings, device } = backupSettingsOf(
    snapshot.settings,
    model.settingsSync,
  )
  return {
    app: 'rss-reader',
    exportedAt: at,
    snapshot: { ...snapshot, settings },
    device,
    local: {},
  }
}

// A backup file taken on this device as a join of a sync key takes a box:
// with Merge the data of both, the later change winning; with Replace
// the file alone, this device cleared in the same transaction as the
// file is written. The profile belongs to a sync account, so it is taken
// only with one. The settings of the device the file was made on are
// taken with Replace, and with Merge when they changed later than the
// ones here
export const restoreBackup = (
  model: Model,
  backup: RssBackup,
  replace: boolean,
  at: number,
): [Model, Cmd<Msg>] =>
  onLibrary(
    model,
    (library) => {
      const [closed, closeCmd] = closeDialog(model)
      const base: Model = replace
        ? {
            ...withLibrary(closed, EMPTY_LIBRARY),
            selection: { _tag: 'All' },
            selectedArticle: null,
          }
        : closed
      const baseLibrary = replace ? EMPTY_LIBRARY : library
      const here = localSnapshot(
        baseLibrary,
        model.profile,
        settingsBoxHere(model, replace),
      )
      const merged = mergeSnapshots(here, backup.snapshot, at)
      const [applied, feedsCmd] = applySnapshot(
        base,
        baseLibrary,
        merged,
        replace,
      )
      const profile = replace
        ? (backup.snapshot.profile ?? here.profile)
        : merged.profile
      const [profiled, profileCmd] =
        model.sync._tag === 'KeyOn' && profile !== null
          ? update({ _tag: 'Profile', msg: syncedProfileMsg(profile) }, applied)
          : [applied, Cmd.none<Msg>()]
      // The devices of the key stay as the last sync found them
      const [settled, settingsCmd] = applySettings(
        [profiled, Cmd.none()],
        {
          account: merged.settings.account,
          kinds: merged.settings.kinds,
          devices: model.settingsSync.devices,
        },
        replace,
      )
      const device = deviceToTake(backup.device, model.settingsSync, replace)
      const [restored, deviceCmd] =
        device === null
          ? [settled, Cmd.none<Msg>()]
          : update(
              {
                _tag: 'SettingsSync',
                msg: { _tag: 'TakeDevice', entry: device },
              },
              settled,
            )
      const [told, toastCmd] = toastStep(
        restored,
        showToast(
          replace
            ? 'Backup imported: it replaced what was here'
            : 'Backup imported: merged with what was here',
          'Done',
        ),
      )
      return syncSoon([
        told,
        Cmd.batch([
          toastCmd,
          closeCmd,
          feedsCmd,
          profileCmd,
          settingsCmd,
          deviceCmd,
        ]),
      ])
    },
    () => [{ ...model, notice: 'Your feeds are not read yet' }, Cmd.none()],
  )

// --- The settings of the sync account (`reader-ui/sync/settings`)

const settingsOf = (model: Model): Settings => ({
  theme: model.theme,
  reading: model.reading,
})

// The settings of this device in the box (with `replace`, a join with
// Replace, none of the account)
const settingsBoxHere = (model: Model, replace: boolean): SettingsBox =>
  settingsBoxOf(
    model.settingsSync,
    settingsOf(model),
    storedLayoutOf(model.layout),
    READING_DEFAULTS,
    replace,
  )

// Settings and a layout from the box or from another device, shown here
// with no stamp of a change
const showSettings = (
  [model, cmd]: [Model, Cmd<Msg>],
  settings: Settings | null,
  layout: unknown,
): [Model, Cmd<Msg>] => {
  const msgs: Msg[] = []
  if (settings !== null && !ThemeModelEq.equals(settings.theme, model.theme)) {
    msgs.push({ _tag: 'Theme', msg: { _tag: 'Synced', theme: settings.theme } })
  }
  if (settings !== null && !ReadingEq.equals(settings.reading, model.reading)) {
    msgs.push({
      _tag: 'Reading',
      msg: { _tag: 'Synced', reading: settings.reading },
    })
  }
  if (layout !== null && layout !== undefined) {
    msgs.push({ _tag: 'Layout', msg: { _tag: 'Restore', layout } })
  }
  return msgs.reduce<[Model, Cmd<Msg>]>(
    ([each, cmds], msg) => {
      const [next, nextCmd] = update(msg, each)
      return [next, Cmd.batch([cmds, nextCmd])]
    },
    [model, cmd],
  )
}

// A step of the settings of the sync account made true; a change of what
// this device sends syncs soon
const settingsSyncStep = (
  model: Model,
  step: SettingsSyncStep,
): [Model, Cmd<Msg>] => {
  const shown = showSettings(
    [
      { ...model, settingsSync: step.model },
      step.cmd.map((msg): Msg => ({ _tag: 'SettingsSync', msg })),
    ],
    step.settings,
    step.layout,
  )
  return step.changed ? syncSoon(shown) : shown
}

// Settings changed here by the user: stamped, for the account or for this
// device
const settingsChanged = (
  before: Model,
  [after, cmd]: [Model, Cmd<Msg>],
): [Model, Cmd<Msg>] => {
  const names = changedSettings(settingsOf(before), settingsOf(after))
  if (names.length === 0) {
    return [after, cmd]
  }
  const [stamped, stampCmd] = settingsSyncStep(
    after,
    settingsSyncUpdate(
      { _tag: 'Changed', names },
      after.settingsSync,
      settingsOf(after),
      STORE,
      READING_DEFAULTS,
    ),
  )
  return [stamped, Cmd.batch([cmd, stampCmd])]
}

// The settings of a merged box made true here: the shared settings (of the
// account, and of the kind of this device) it does not keep for itself
// (as another tab may have stored it since), and the devices of the key;
// after a join with Replace (`replace`), the defaults for the settings the
// key has none of
const applySettings = (
  [model, cmd]: [Model, Cmd<Msg>],
  box: SettingsBox,
  replace: boolean,
): [Model, Cmd<Msg>] => {
  const applied = applySettingsBox(
    freshSettingsSync(model.settingsSync, STORE),
    settingsOf(model),
    box,
    READING_DEFAULTS,
    replace,
  )
  return showSettings(
    [
      { ...model, settingsSync: applied.model },
      Cmd.batch([
        cmd,
        saveSettingsSyncCmd(STORE, applied.model).map((msg): Msg => ({
          _tag: 'SettingsSync',
          msg,
        })),
      ]),
    ],
    applied.settings,
    null,
  )
}

// A merged snapshot made true on this device: the feeds followed elsewhere
// are added and read from the web, the ones removed elsewhere removed, the
// marks applied to the articles here, and the folders and the folder of
// each feed taken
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
  // The feeds kept here, each in the folder placed last
  const keptFeeds = library.feeds
    .filter((feed) => !removedUrls.has(feed.url))
    .map((feed): Feed => {
      const placed = changes.placements[feed.url]
      return placed === undefined ||
        (placed.id === folderIdOf(feed) && placed.at === (feed.folder?.at ?? 0))
        ? feed
        : { ...feed, folder: placed }
    })
  const movedFeeds = keptFeeds.filter((feed) => !library.feeds.includes(feed))
  const folders = [...changes.folders.folders].sort(byName)
  const changedFolders = folders.filter(
    (folder) =>
      !library.folders.some(
        (known) =>
          known.id === folder.id &&
          known.name === folder.name &&
          known.at === folder.at,
      ),
  )
  const goneFolderIds = library.folders
    .filter((known) => !folders.some((folder) => folder.id === known.id))
    .map((known) => known.id)
  const folderRemovals = Object.fromEntries(
    changes.folders.removals.map((removal) => [removal.id, removal.at]),
  )
  const newFolderRemovals = changes.folders.removals.filter(
    (removal) => library.folderRemovals[removal.id] !== removal.at,
  )
  const selectedGone =
    (model.selection._tag === 'Feed' && removedUrls.has(model.selection.url)) ||
    (model.selection._tag === 'Folder' &&
      goneFolderIds.includes(model.selection.id))
  const shownFeed = selectedFeedUrl(model)
  const [fetched, fetchCmd] = startFetching(
    {
      ...withLibrary(model, {
        feeds: [...keptFeeds, ...changes.added].sort(byTitle),
        articles,
        readMarks,
        feedRemovals,
        folders,
        folderRemovals,
      }),
      selection: selectedGone ? { _tag: 'All' } : model.selection,
      // A menu of a feed or folder that is gone closes with it
      feedsPanel: menuGone(menuOf(model), removedUrls, goneFolderIds)
        ? FEEDS_PANEL_IDLE
        : model.feedsPanel,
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
    newRemovals.length > 0 ||
    movedFeeds.length > 0 ||
    changedFolders.length > 0 ||
    goneFolderIds.length > 0 ||
    newFolderRemovals.length > 0
  // The folders that are gone are no longer kept closed
  const closedFolders = model.closedFolders.filter((id) =>
    folders.some((folder) => folder.id === id),
  )
  const [pruned, closedCmd] =
    closedFolders.length === model.closedFolders.length
      ? [fetched, Cmd.none<Msg>()]
      : withClosedFolders(fetched, closedFolders)
  return [
    pruned,
    Cmd.batch([
      closedCmd,
      anythingToSave
        ? saveCmd({
            feeds: [...changes.added, ...movedFeeds],
            articles: changedArticles,
            readMarks: newMarks,
            feedRemovals: newRemovals,
            folders: changedFolders,
            removedFolderIds: goneFolderIds,
            folderRemovals: newFolderRemovals,
            clear,
          })
        : Cmd.none(),
      ...changes.removed.map((removal) => removeFeedCmd(removal.url)),
      fetchCmd,
    ]),
  ]
}

// The library with every feed, its articles and every folder removed at
// `at`, each with its removal, so the other devices of the sync key remove
// them too. The read marks stay: an article read before stays read if its
// feed comes back
export const withAllFeedsRemoved = (
  library: Library,
  at: number,
): {
  removed: Library
  feedRemovals: FeedRemoval[]
  folderRemovals: FolderRemoval[]
} => {
  const feedRemovals = library.feeds.map((feed): FeedRemoval => ({
    url: feed.url,
    at,
  }))
  const folderRemovals = library.folders.map((folder): FolderRemoval => ({
    id: folder.id,
    at,
  }))
  return {
    removed: {
      ...library,
      feeds: [],
      articles: [],
      folders: [],
      feedRemovals: {
        ...library.feedRemovals,
        ...Object.fromEntries(feedRemovals.map((each) => [each.url, at])),
      },
      folderRemovals: {
        ...library.folderRemovals,
        ...Object.fromEntries(folderRemovals.map((each) => [each.id, at])),
      },
    },
    feedRemovals,
    folderRemovals,
  }
}

// The feeds of an imported file not followed yet, each in its folder, and
// the folders they need that are not here, made with the ids of the file
// (`OpmlRead`). A feed followed already keeps its own folder. A folder is
// found by its name, whatever its case (`folderNameError`)
export const importedFeeds = (
  library: Library,
  subscriptions: Subscription[],
  folderIds: Record<string, string>,
  at: number,
): { added: Feed[]; folders: Folder[] } => {
  const keyOf = (name: string) => name.toLowerCase()
  const followed = new Set(library.feeds.map((feed) => feed.url))
  const toAdd = subscriptions.filter(
    (subscription) => !followed.has(subscription.url),
  )
  const known = new Map(
    library.folders.map((folder) => [keyOf(folder.name), folder.id]),
  )
  // The folders named by the new feeds and not here, each once (spelled as
  // it first comes)
  const names = toAdd.flatMap(({ folder }) =>
    folder === null || known.has(keyOf(folder)) ? [] : [folder],
  )
  const folders = names
    .filter(
      (name, index) =>
        names.findIndex((other) => keyOf(other) === keyOf(name)) === index,
    )
    .flatMap((name): Folder[] => {
      const id = folderIds[name]
      return id === undefined ? [] : [{ id, name, at }]
    })
  const ids = new Map([
    ...known,
    ...folders.map((folder): [string, string] => [
      keyOf(folder.name),
      folder.id,
    ]),
  ])
  const added = toAdd.map((subscription): Feed => {
    const folderId =
      subscription.folder === null
        ? undefined
        : ids.get(keyOf(subscription.folder))
    return {
      url: subscription.url,
      title: subscription.title,
      siteUrl: null,
      addedAt: at,
      lastFetchedAt: null,
      error: null,
      ...(folderId === undefined ? {} : { folder: { id: folderId, at } }),
    }
  })
  return { added, folders }
}

// The feeds to export, the ones of each folder first (folders by name), then
// the ones in none
export const exportedFeeds = (library: Library): Subscription[] => [
  ...library.folders.flatMap((folder) =>
    feedsIn(library, folder.id).map(({ url, title }) => ({
      url,
      title,
      folder: folder.name,
    })),
  ),
  ...feedsIn(library, null).map(({ url, title }) => ({
    url,
    title,
    folder: null,
  })),
]

const menuGone = (
  menu: Menu | null,
  removedUrls: Set<string>,
  goneFolderIds: string[],
): boolean => {
  if (menu === null) {
    return false
  }
  switch (menu._tag) {
    case 'Feed':
      return removedUrls.has(menu.url)
    case 'Folder':
      return goneFolderIds.includes(menu.id)
  }
}

// A sync over: another one follows if something changed meanwhile
const syncFinished = (model: Model, at: number): [Model, Cmd<Msg>] =>
  runStep(model, finishRun(model.sync, at, SYNC_ENV))

// The answer of a sync that a page out of date started before: dropped, as
// another tab may have cleared this device meanwhile, and its account is
// not this page's to write or clear any more
const isStaleSyncAnswer = (msg: Msg, model: Model): boolean =>
  model.outdated &&
  (msg._tag === 'SyncPulled' ||
    msg._tag === 'SyncPushed' ||
    (msg._tag === 'Sync' && msg.msg._tag === 'AccountDeleted'))

export const update = (msg: Msg, model: Model): [Model, Cmd<Msg>] => {
  if (isStaleSyncAnswer(msg, model)) {
    return [model, Cmd.none()]
  }
  switch (msg._tag) {
    case 'Loaded': {
      // The feeds kept here show at once; the stale ones are read again
      const library: Library = {
        feeds: msg.stored.feeds.sort(byTitle),
        articles: msg.stored.articles,
        readMarks: Object.fromEntries(
          msg.stored.readMarks.map((mark) => [mark.id, mark]),
        ),
        feedRemovals: Object.fromEntries(
          msg.stored.feedRemovals.map((removal) => [removal.url, removal.at]),
        ),
        folders: msg.stored.folders.sort(byName),
        folderRemovals: Object.fromEntries(
          msg.stored.folderRemovals.map((removal) => [removal.id, removal.at]),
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
      const dialog = dialogOf(model)
      if (dialog?._tag !== 'AddFeed') {
        return [model, Cmd.none()]
      }
      if (model.load._tag !== 'Ready') {
        return [addFailed(model, 'Your feeds are not read yet'), Cmd.none()]
      }
      const url = normalizeAddress(dialog.url)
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
          (feeds) => [...feeds].sort(byTitle),
        )
        // The dialog closes on its new feed, and its form with it
        const [closed, closeCmd] = closeDialog(next)
        return syncSoon([
          layoutStep(
            { ...closed, selection: { _tag: 'Feed', url: feed.url } },
            { _tag: 'ShowOnPhone', panel: 'articles' },
          ),
          Cmd.batch([cmd, closeCmd]),
        ])
      })
    case 'AddFailed':
      return [addFailed(model, msg.error), Cmd.none()]
    case 'RefreshAll': {
      const library = libraryOf(model)
      // No feed: nothing is read, and nothing would answer the press
      if (library.feeds.length === 0) {
        return [model, Cmd.none()]
      }
      return startFetching(
        // A press during a refresh counts from the articles of the first
        {
          ...model,
          refreshing:
            model.refreshing ?? library.articles.map((article) => article.id),
        },
        library.feeds.map((feed) => feed.url),
      )
    }
    case 'FeedFetched':
      return refreshAnswered(
        onLibrary(model, (library) => {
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
        }),
      )
    case 'FeedFailed':
      return refreshAnswered(
        onLibrary(model, (library) => {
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
        }),
      )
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
      return selectArticle(model, msg.id, [])
    case 'Layout': {
      const [layout, cmd] = layoutUpdate(msg.msg, model.layout, LAYOUT, STORE)
      const step: [Model, Cmd<Msg>] = [
        { ...model, layout },
        cmd.map((layoutMsg): Msg => ({ _tag: 'Layout', msg: layoutMsg })),
      ]
      const after = screenOf(layout)
      // The window crossed the breakpoint, or asked for another motion:
      // the dialog moves to the surface of that screen
      const [moved, moveCmd] = ScreenEq.equals(screenOf(model.layout), after)
        ? [step[0], Cmd.none<Msg>()]
        : dialogStep(step[0], { _tag: 'ScreenChanged', screen: after })
      const next: [Model, Cmd<Msg>] = [moved, Cmd.batch([step[1], moveCmd])]
      // A layout changed here goes in the entry of this device; one taken
      // from another device is stamped by its step
      if (
        msg.msg._tag === 'Restore' ||
        msg.msg._tag === 'Followed' ||
        !layoutSaved(model.layout, layout)
      ) {
        return next
      }
      const [stamped, stampCmd] = update(
        { _tag: 'SettingsSync', msg: { _tag: 'LayoutChanged' } },
        next[0],
      )
      return [stamped, Cmd.batch([next[1], stampCmd])]
    }
    case 'Reading': {
      const [reading, cmd] = readingUpdate(
        msg.msg,
        model.reading,
        STORE,
        readingDefaultsOf(
          model.settingsSync,
          model.startKind,
          READING_DEFAULTS,
        ),
      )
      const next: [Model, Cmd<Msg>] = [
        { ...model, reading },
        cmd.map((readingMsg): Msg => ({ _tag: 'Reading', msg: readingMsg })),
      ]
      // Taken from the box or another tab: no change made here
      return msg.msg._tag === 'Synced' || msg.msg._tag === 'Followed'
        ? next
        : settingsChanged(model, next)
    }
    case 'Theme': {
      const [theme, cmd] = themeUpdate(msg.msg, model.theme, STORE)
      const next: [Model, Cmd<Msg>] = [
        { ...model, theme },
        cmd.map((themeMsg): Msg => ({ _tag: 'Theme', msg: themeMsg })),
      ]
      // Taken from the box or another tab: no change made here
      return msg.msg._tag === 'Synced' || msg.msg._tag === 'Followed'
        ? next
        : settingsChanged(model, next)
    }
    case 'SettingsSync':
      return settingsSyncStep(
        model,
        settingsSyncUpdate(
          msg.msg,
          model.settingsSync,
          settingsOf(model),
          STORE,
          READING_DEFAULTS,
        ),
      )
    case 'Profile': {
      const [profile, cmd] = profileUpdate(msg.msg, model.profile, PROFILE_ENV)
      const next: [Model, Cmd<Msg>] = [
        { ...model, profile },
        cmd.map((profileMsg): Msg => ({ _tag: 'Profile', msg: profileMsg })),
      ]
      // A name or picture chosen here, or the profile made for the
      // account, goes to the other devices
      return msg.msg._tag === 'Stamped' || msg.msg._tag === 'Made'
        ? syncSoon(next)
        : next
    }
    case 'Sync': {
      const [sync, cmd] = syncUpdate(msg.msg, model.sync)
      const childCmd = cmd.map((syncMsg): Msg => ({
        _tag: 'Sync',
        msg: syncMsg,
      }))
      const keyed: Model = { ...model, sync }
      const newKey = model.sync._tag === 'Off' && sync._tag === 'KeyOn'
      // Another key: the settings of the account and the devices of the
      // key before are forgotten (`reader-ui/sync/settings`)
      const [next, keyCmd]: [Model, Cmd<Msg>] = newKey
        ? update({ _tag: 'SettingsSync', msg: { _tag: 'NewKey' } }, keyed)
        : [keyed, Cmd.none()]
      // An account just created or joined: the first sync merges this
      // device with what the key holds already. Log out confirmed: one last
      // sync, then the device is cleared
      const [started, startCmd]: [Model, Cmd<Msg>] = newKey
        ? startSync(next)
        : !isLastSyncDue(model.sync) && isLastSyncDue(sync)
          ? lastSync(next)
          : [next, Cmd.none()]
      return followAccount(model, [
        started,
        Cmd.batch([childCmd, keyCmd, startCmd]),
      ])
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
      return toastStep(
        model.selectedArticle?.id === msg.id
          ? {
              ...model,
              selectedArticle: { ...model.selectedArticle, copied: true },
            }
          : model,
        showToast('Article copied', 'Done'),
      )
    case 'Toast':
      return toastStep(model, msg.msg)
    case 'Tooltip': {
      const [tooltip, cmd] = tooltipUpdate(msg.msg, model.tooltip)
      return [
        { ...model, tooltip },
        cmd.map((sub): Msg => ({ _tag: 'Tooltip', msg: sub })),
      ]
    }
    case 'OpenDialog': {
      if (msg.dialog._tag === 'Search') {
        return openSearch({ ...model, feedsPanel: FEEDS_PANEL_IDLE })
      }
      const [opened, openCmd] = openDialog(
        { ...model, feedsPanel: FEEDS_PANEL_IDLE },
        dialogFor(model, msg.dialog),
      )
      // The release of the Worker, asked again until it answers
      return msg.dialog._tag === 'Settings' &&
        isWorkerVersionDue(opened.workerVersion)
        ? [
            { ...opened, workerVersion: { _tag: 'Loading' } },
            Cmd.batch([
              openCmd,
              workerVersionCmd(deployedWorkerVersion, (deployed): Msg => ({
                _tag: 'WorkerVersionLoaded',
                deployed,
              })),
            ]),
          ]
        : [opened, openCmd]
    }
    case 'CloseDialog':
      return closeDialog(model)
    case 'DialogOverlay':
      return dialogStep(model, msg.msg)
    case 'Search':
      return searchStep(model, msg.msg)
    case 'ShowSettingsTab':
      return dialogOf(model)?._tag === 'Settings'
        ? openDialog(model, { _tag: 'Settings', tab: msg.tab })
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
      return onLibrary(model, (library) => {
        const [closed, closeCmd] = closeDialog(model)
        return [
          {
            ...withLibrary(closed, {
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
            feedsPanel: FEEDS_PANEL_IDLE,
          },
          Cmd.batch([closeCmd, removeAndStampCmd(msg.url)]),
        ]
      })
    case 'RemoveAllFeeds': {
      const [closed, closeCmd] = closeDialog(model)
      return [
        { ...closed, feedsPanel: FEEDS_PANEL_IDLE },
        Cmd.batch([
          closeCmd,
          stampCmd((at): Msg => ({ _tag: 'AllFeedsRemoved', at })),
        ]),
      ]
    }
    case 'AllFeedsRemoved':
      return onLibrary(model, (library) => {
        const { removed, feedRemovals, folderRemovals } = withAllFeedsRemoved(
          library,
          msg.at,
        )
        const [cleared, closedCmd] = withClosedFolders(
          {
            ...withLibrary(model, removed),
            selection: { _tag: 'All' },
            selectedArticle: null,
          },
          [],
        )
        return syncSoon([
          cleared,
          Cmd.batch([
            closedCmd,
            saveCmd({
              removedFeedUrls: feedRemovals.map((removal) => removal.url),
              feedRemovals,
              removedFolderIds: folderRemovals.map((removal) => removal.id),
              folderRemovals,
            }),
          ]),
        ])
      })
    case 'ImportOpml':
      return [model, readOpmlCmd(msg.file)]
    case 'OpmlRead':
      return onLibrary(
        model,
        (library) => {
          const { added, folders } = importedFeeds(
            library,
            msg.subscriptions,
            msg.folderIds,
            msg.at,
          )
          const [next, fetchCmd] = startFetching(
            withLibrary(model, {
              ...library,
              feeds: [...library.feeds, ...added].sort(byTitle),
              folders: [...library.folders, ...folders].sort(byName),
            }),
            added.map((feed) => feed.url),
          )
          // The feeds added show in the panel; none added shows nothing
          const [told, toastCmd] =
            added.length === 0
              ? toastStep(
                  next,
                  showToast(
                    'Every feed of this file is followed already',
                    'Info',
                  ),
                )
              : [next, Cmd.none<Msg>()]
          return syncSoon([
            told,
            Cmd.batch([saveCmd({ feeds: added, folders }), fetchCmd, toastCmd]),
          ])
        },
        () => [{ ...model, notice: 'Your feeds are not read yet' }, Cmd.none()],
      )
    case 'ExportOpml':
      return [model, exportCmd(exportedFeeds(libraryOf(model)), model.profile)]
    case 'ExportBackup':
      return onLibrary(
        model,
        (library) => [
          model,
          exportBackupCmd(model, library, screenOf(model.layout).phone),
        ],
        () => [{ ...model, notice: 'Your feeds are not read yet' }, Cmd.none()],
      )
    // Saved, or the share sheet closed with no choice
    case 'BackupExported':
      return msg.saved
        ? toastStep(model, showToast('Backup exported', 'Done'))
        : [model, Cmd.none()]
    case 'ImportBackup':
      return [model, readBackupCmd(msg.file)]
    case 'BackupRead': {
      const read = readRssBackup(msg.text)
      return read._tag === 'Read'
        ? openDialog(model, {
            _tag: 'ImportBackup',
            backup: read.backup,
            confirm: false,
          })
        : [{ ...model, notice: backupError(read) }, Cmd.none()]
    }
    case 'ReplaceBackupAsked': {
      const dialog = dialogOf(model)
      return dialog?._tag === 'ImportBackup'
        ? [withDialogShown(model, { ...dialog, confirm: true }), Cmd.none()]
        : [model, Cmd.none()]
    }
    case 'RestoreBackup':
      return dialogOf(model)?._tag === 'ImportBackup'
        ? [
            model,
            Task.perform(
              Task.succeed(null).map(() => Date.now()),
              (at): Msg => ({
                _tag: 'BackupRestoredAt',
                replace: msg.replace,
                at,
              }),
            ),
          ]
        : [model, Cmd.none()]
    case 'BackupRestoredAt': {
      const dialog = dialogOf(model)
      return dialog?._tag === 'ImportBackup'
        ? restoreBackup(model, dialog.backup, msg.replace, msg.at)
        : [model, Cmd.none()]
    }
    case 'Failed':
      return [{ ...model, notice: msg.error }, Cmd.none()]
    case 'CloseNotice':
      return [{ ...model, notice: null }, Cmd.none()]
    case 'WorkerVersionLoaded':
      return [
        {
          ...model,
          workerVersion: workerVersionOf(msg.deployed),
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
    case 'IconFailed':
      return [
        model.failedIcons.includes(msg.icon)
          ? model
          : { ...model, failedIcons: [...model.failedIcons, msg.icon] },
        Cmd.none(),
      ]
    case 'ToggleFolder':
      return withClosedFolders(
        model,
        model.closedFolders.includes(msg.id)
          ? model.closedFolders.filter((id) => id !== msg.id)
          : [...model.closedFolders, msg.id],
      )
    case 'FolderNameChanged':
      return [
        withFolderForm(model, (form) => ({
          ...form,
          name: msg.name,
          error: null,
        })),
        Cmd.none(),
      ]
    case 'FolderSubmitted':
      return onLibrary(model, (library) => {
        const dialog = dialogOf(model)
        if (dialog?._tag !== 'NameFolder') {
          return [model, Cmd.none()]
        }
        const { id } = dialog
        // Removed meanwhile (by sync): a rename would bring it back
        if (id !== null && folderOf(model, id) === undefined) {
          return closeDialog(model)
        }
        const name = dialog.name.trim()
        const error = folderNameError(library, id, name)
        if (error !== null) {
          return [
            withFolderForm(model, (form) => ({ ...form, error })),
            Cmd.none(),
          ]
        }
        // The dialog closes on the name, which takes effect once stamped
        const [closed, closeCmd] = closeDialog(model)
        return [closed, Cmd.batch([closeCmd, nameFolderCmd(id, name)])]
      })
    case 'FolderNamed':
      return onLibrary(model, (library) =>
        syncSoon([
          withLibrary(model, {
            ...library,
            folders: [
              ...library.folders.filter(
                (folder) => folder.id !== msg.folder.id,
              ),
              msg.folder,
            ].sort(byName),
          }),
          saveCmd({ folders: [msg.folder] }),
        ]),
      )
    case 'RemoveFolder': {
      const [closed, closeCmd] = closeDialog(model)
      return [
        { ...closed, feedsPanel: FEEDS_PANEL_IDLE },
        Cmd.batch([
          closeCmd,
          stampCmd((at): Msg => ({
            _tag: 'FolderRemoved',
            removal: { id: msg.id, at },
          })),
        ]),
      ]
    }
    case 'FolderRemoved':
      return onLibrary(model, (library) => {
        const { id, at } = msg.removal
        // Its feeds stay, out of any folder
        const moved = feedsIn(library, id).map((feed): Feed => ({
          ...feed,
          folder: { id: null, at },
        }))
        const removed: Model = {
          ...withLibrary(model, {
            ...library,
            feeds: library.feeds.map(
              (feed) => moved.find((each) => each.url === feed.url) ?? feed,
            ),
            folders: library.folders.filter((folder) => folder.id !== id),
            folderRemovals: { ...library.folderRemovals, [id]: at },
          }),
          selection:
            model.selection._tag === 'Folder' && model.selection.id === id
              ? { _tag: 'All' }
              : model.selection,
        }
        const [closed, closedCmd] = model.closedFolders.includes(id)
          ? withClosedFolders(
              removed,
              model.closedFolders.filter((each) => each !== id),
            )
          : [removed, Cmd.none<Msg>()]
        return syncSoon([
          closed,
          Cmd.batch([
            closedCmd,
            saveCmd({
              feeds: moved,
              removedFolderIds: [id],
              folderRemovals: [msg.removal],
            }),
          ]),
        ])
      })
    case 'MoveFeed':
      return moveFeed(model, msg.url, msg.folderId)
    case 'FeedMoved':
      return onLibrary(model, (library) => {
        const feed = feedOf(model, msg.url)
        if (feed === undefined) {
          return [model, Cmd.none()]
        }
        const moved: Feed = { ...feed, folder: msg.folder }
        return syncSoon([
          withLibrary(model, {
            ...library,
            feeds: library.feeds.map((each) =>
              each.url === msg.url ? moved : each,
            ),
          }),
          saveCmd({ feeds: [moved] }),
        ])
      })
    case 'OpenMenu':
      return [
        { ...model, feedsPanel: { _tag: 'Menu', menu: msg.menu } },
        Cmd.none(),
      ]
    case 'CloseMenu':
      return model.feedsPanel._tag === 'Menu'
        ? [{ ...model, feedsPanel: FEEDS_PANEL_IDLE }, Cmd.none()]
        : [model, Cmd.none()]
    case 'FeedDragStart':
      // A locked layout moves nothing, feeds included
      return model.layout.locked
        ? [model, Cmd.none()]
        : [
            {
              ...model,
              feedsPanel: {
                _tag: 'Dragging',
                drag: { url: msg.url, over: null },
              },
            },
            Cmd.none(),
          ]
    case 'FeedDragOver': {
      const drag = feedDragOf(model)
      return drag === null || drag.over?.folderId === msg.over.folderId
        ? [model, Cmd.none()]
        : [
            {
              ...model,
              feedsPanel: {
                _tag: 'Dragging',
                drag: { ...drag, over: msg.over },
              },
            },
            Cmd.none(),
          ]
    }
    case 'FeedDropped': {
      const drag = feedDragOf(model)
      return drag === null || model.layout.locked
        ? [{ ...model, feedsPanel: FEEDS_PANEL_IDLE }, Cmd.none()]
        : moveFeed(model, drag.url, msg.target.folderId)
    }
    case 'FeedDragEnd':
      return feedDragOf(model) === null
        ? [model, Cmd.none()]
        : [{ ...model, feedsPanel: FEEDS_PANEL_IDLE }, Cmd.none()]
    case 'SyncDue':
      return msg.seq === model.syncSeq ? startSync(model) : [model, Cmd.none()]
    case 'SyncNow':
      return startSync(model)
    case 'SyncTick':
      return isTickDue(model.sync, msg.at)
        ? startSync(model)
        : [model, Cmd.none()]
    case 'SyncPulled': {
      if (model.sync._tag !== 'KeyOn') {
        return [model, Cmd.none()]
      }
      const { key, replacing, joining } = model.sync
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
          localSnapshot(
            baseLibrary,
            replace ? null : model.profile,
            settingsBoxHere(model, replace),
          ),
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
        // The name and picture chosen last, on every device; an account
        // with none in its box (joined here) gets one, sent at the next sync
        const [profiled, profileCmd] = update(
          {
            _tag: 'Profile',
            msg:
              merged.profile === null
                ? { _tag: 'Make', joining }
                : syncedProfileMsg(merged.profile),
          },
          withFeeds,
        )
        // The settings of the account, and the devices of the key
        const [applied, settingsCmd] = applySettings(
          [profiled, Cmd.none()],
          merged.settings,
          replace,
        )
        const applyCmd = Cmd.batch([feedsCmd, profileCmd, settingsCmd])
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
      // Another device wrote first: merge with what it wrote, and try again
      return runStep(model, pushedRun(model.sync, msg.pushed, msg.at, SYNC_ENV))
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

// A step stamped with the time it happens, in a command so `update` stays
// pure: the later change wins in sync
const stampCmd = (msg: (at: number) => Msg): Cmd<Msg> =>
  Task.perform(
    Task.succeed(null).map(() => Date.now()),
    msg,
  )

// A folder named, made with an id at random when new
const nameFolderCmd = (id: string | null, name: string): Cmd<Msg> =>
  Task.perform(
    Task.succeed(null).map(() => ({
      id: id ?? crypto.randomUUID(),
      name,
      at: Date.now(),
    })),
    (folder): Msg => ({ _tag: 'FolderNamed', folder }),
  )

const saveClosedFoldersCmd = (closed: string[]): Cmd<Msg> =>
  Task.attempt(
    Task.fromLambda(() => STORE.write(FOLDERS_KEY, { closed })),
    doneOrFailed('Could not save on this device'),
  )

const SYNC_URL = import.meta.env.VITE_SYNC_URL

// A pull or push that failed: the account of the key deleted logs this
// device out and clears it (or refuses a key just joined), anything else
// is said in the sync key card
export const runFailed = (error: unknown): Msg =>
  error instanceof AccountDeletedError
    ? { _tag: 'Sync', msg: { _tag: 'AccountDeleted' } }
    : { _tag: 'SyncRunFailed', error: runErrorText(error) }

const pullCmd = (key: string): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() => pullSnapshot(SYNC_URL, key)),
    (result) =>
      result.match<Msg>(
        (pulled) => ({ _tag: 'SyncPulled', pulled, at: Date.now() }),
        runFailed,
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
        runFailed,
      ),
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
            : {
                _tag: 'OpmlRead',
                subscriptions,
                // An id for each folder of the file, used for the ones not
                // here yet
                folderIds: Object.fromEntries(
                  subscriptions.flatMap(({ folder }) =>
                    folder === null ? [] : [[folder, crypto.randomUUID()]],
                  ),
                ),
                at: Date.now(),
              }
        },
        (error: unknown) => ({ _tag: 'Failed', error: errorText(error) }),
      ),
  )

const readBackupCmd = (file: Blob): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() =>
      file.size > BACKUP_MAX_BYTES
        ? Promise.reject(new Error(TOO_LARGE))
        : file.text(),
    ),
    (result) =>
      result.match<Msg>(
        (text) => ({ _tag: 'BackupRead', text }),
        (error: unknown) => ({ _tag: 'Failed', error: errorText(error) }),
      ),
  )

// Writes the backup file: to the share sheet on a phone (`sharesFiles`),
// else downloaded
const exportBackupCmd = (
  model: Model,
  library: Library,
  phone: boolean,
): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() => {
      const at = Date.now()
      return saveFile(
        backupFileName(APP_NAME, at),
        backupText(backupOf(model, library, at)),
        sharesFiles(phone),
      )
    }),
    (result) =>
      result.match<Msg>(
        (saved): Msg => ({ _tag: 'BackupExported', saved }),
        (error: unknown) => ({
          _tag: 'Failed',
          error: `Could not export the backup (${errorText(error)})`,
        }),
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

// The toast, given whether the system asks for less motion
const toastStep = (model: Model, msg: ToastMsg): [Model, Cmd<Msg>] => {
  const [toast, cmd] = toastUpdate(msg, model.toast, {
    reducedMotion: screenOf(model.layout).reducedMotion,
  })
  return [
    { ...model, toast },
    cmd.map((sub): Msg => ({ _tag: 'Toast', msg: sub })),
  ]
}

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
          _tag: 'Toast',
          msg: showToast(
            `Could not copy the article (${errorText(error)})`,
            'Failed',
          ),
        }),
      ),
  )

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// Downloads the feeds as an OPML file, in their folders
const exportCmd = (
  subscriptions: Subscription[],
  // None without an account: named after the app
  profile: ProfileState,
): Cmd<Msg> =>
  Task.attempt(
    Task.fromLambda(() => {
      const blob = new Blob(
        [toOpml(subscriptions, `${displayName(profile, APP_NAME)} feeds`)],
        { type: 'text/x-opml' },
      )
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = fileNameOf(profile, APP_NAME, 'feeds.opml')
      link.click()
      URL.revokeObjectURL(link.href)
    }),
    (result) =>
      result.match<Msg>(
        () => ({ _tag: 'Toast', msg: showToast('Feeds exported', 'Done') }),
        (error: unknown) => ({
          _tag: 'Failed',
          error: `Could not export the feeds (${errorText(error)})`,
        }),
      ),
  )

export const selectionTitle = (model: Model, selection: Selection): string => {
  switch (selection._tag) {
    case 'All':
      return 'All articles'
    case 'Unread':
      return 'Unread'
    case 'Folder':
      return folderOf(model, selection.id)?.name ?? 'Folder'
    case 'Feed':
      return feedOf(model, selection.url)?.title ?? 'Feed'
  }
}
