/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { type LoadedFeed } from './common/feed/fetch'
import { type Subscription } from './common/feed/opml'
import { type Article, type Feed } from './common/type/feed'
import { type Stored } from './storage/db'

// Which articles are on screen
export type Selection =
  { _tag: 'All' } | { _tag: 'Unread' } | { _tag: 'Feed'; url: string }

// The form that adds a feed
export type AddState =
  { _tag: 'Idle' } | { _tag: 'Adding' } | { _tag: 'Failed'; error: string }

export type Load =
  { _tag: 'Loading' } | { _tag: 'Ready' } | { _tag: 'Failed'; error: string }

export interface Model {
  // Reading the feeds kept on this device
  load: Load
  feeds: Feed[]
  articles: Article[]
  selection: Selection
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
  // An article opened (its link opens in a new tab): it is read
  | { _tag: 'OpenArticle'; id: string }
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
