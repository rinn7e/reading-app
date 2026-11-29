/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { type LoadedFeed } from './common/feed/fetch'
import { type Subscription } from './common/feed/opml'
import { type Article, type Feed } from './common/type/feed'
import { type LayoutModel, type LayoutMsg } from './layout/layout'
import { type Reading, type ReadingMsg } from './reading/reading'
import { type Stored } from './storage/db'
import { type Pulled, type Pushed } from './sync/remote'
import { type FeedRemoval, type ReadMark } from './sync/snapshot'
import { type SyncModel, type SyncMsg } from './sync/sync'
import { type ThemeModel, type ThemeMsg } from './theme/theme'
import { type AppUrl } from './url'

// Which articles are on screen
export type Selection =
  { _tag: 'All' } | { _tag: 'Unread' } | { _tag: 'Feed'; url: string }

// The form that adds a feed
export type AddState =
  { _tag: 'Idle' } | { _tag: 'Adding' } | { _tag: 'Failed'; error: string }

export type Load =
  { _tag: 'Loading' } | { _tag: 'Ready' } | { _tag: 'Failed'; error: string }

// The dialog over the page, when one is open
export type Dialog =
  { _tag: 'AddFeed' } | { _tag: 'RemoveFeed'; url: string } | { _tag: 'Sync' }

export interface Model {
  // The panels of the page
  layout: LayoutModel
  // How the reader shows an article
  reading: Reading
  // Syncing between devices
  sync: SyncModel
  // The colors of the page
  theme: ThemeModel
  // Reading the feeds kept on this device
  load: Load
  feeds: Feed[]
  articles: Article[]
  selection: Selection
  // The article in the content panel, and whether it was just copied
  selectedArticle: string | null
  copiedArticle: string | null
  dialog: Dialog | null
  // What is typed in the form that adds a feed, and how adding goes
  addUrl: string
  adding: AddState
  // The feeds being read from the web
  fetching: string[]
  // The last problem to tell (a save or an import that failed), until the
  // next one or until closed
  notice: string | null
  // For sync: when each article was marked read or unread, and when each
  // feed was removed, by id and by address (`src/sync/snapshot.ts`)
  readMarks: Record<string, ReadMark>
  feedRemovals: Record<string, number>
  // Counts the changes to sync, so only the last of a burst starts a sync
  // (`SyncDue`)
  syncSeq: number
}

export type Msg =
  | { _tag: 'Loaded'; stored: Stored; at: number }
  | { _tag: 'LoadFailed'; error: string }
  | { _tag: 'AddUrlChanged'; url: string }
  | { _tag: 'AddSubmitted' }
  | { _tag: 'FeedAdded'; loaded: LoadedFeed; at: number }
  | { _tag: 'AddFailed'; error: string }
  | { _tag: 'RefreshAll' }
  | { _tag: 'FeedFetched'; url: string; loaded: LoadedFeed; at: number }
  | { _tag: 'FeedFailed'; url: string; error: string; at: number }
  | { _tag: 'Select'; selection: Selection }
  // The back or forward of the browser landed on a place (`src/url.ts`)
  | { _tag: 'UrlChanged'; appUrl: AppUrl }
  | { _tag: 'Layout'; msg: LayoutMsg }
  | { _tag: 'Reading'; msg: ReadingMsg }
  | { _tag: 'Sync'; msg: SyncMsg }
  | { _tag: 'Theme'; msg: ThemeMsg }
  // An article shown in the content panel: it is read
  | { _tag: 'SelectArticle'; id: string }
  // The whole article to the clipboard
  | { _tag: 'CopyArticle'; id: string }
  | { _tag: 'ArticleCopied'; id: string }
  | { _tag: 'OpenDialog'; dialog: Dialog }
  | { _tag: 'CloseDialog' }
  | { _tag: 'ToggleRead'; id: string }
  // Every article on screen is read
  | { _tag: 'MarkAllRead' }
  | { _tag: 'RemoveFeed'; url: string }
  | { _tag: 'ImportOpml'; file: Blob }
  | { _tag: 'OpmlRead'; subscriptions: Subscription[]; at: number }
  | { _tag: 'ExportOpml' }
  | { _tag: 'Failed'; error: string }
  | { _tag: 'CloseNotice' }
  // Articles marked read or unread here, with when (stamped as they are
  // saved), and a feed removed here
  | { _tag: 'ReadStamped'; marks: ReadMark[] }
  | { _tag: 'FeedRemovalStamped'; removal: FeedRemoval }
  // Syncing: a while after the last change (`syncSeq`), from the Sync
  // dialog, now and then and when the page comes back (`SyncTick`)
  | { _tag: 'SyncDue'; seq: number }
  | { _tag: 'SyncNow' }
  | { _tag: 'SyncTick'; at: number }
  | { _tag: 'SyncPulled'; pulled: Pulled; at: number }
  | { _tag: 'SyncPushed'; pushed: Pushed; at: number }
  | { _tag: 'SyncRunFailed'; error: string }
  | { _tag: 'NoOp' }
