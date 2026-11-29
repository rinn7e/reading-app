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
import { type SyncModel, type SyncMsg } from './sync/sync'
import { type ThemeModel, type ThemeMsg } from './theme/theme'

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
  | { _tag: 'NoOp' }
