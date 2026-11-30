/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type LayoutModel, type LayoutMsg } from 'reader-ui/layout/layout'
import { type ProfileModel, type ProfileMsg } from 'reader-ui/profile/profile'
import { type Reading, type ReadingMsg } from 'reader-ui/reading/reading'
import { type ThemeModel, type ThemeMsg } from 'reader-ui/theme/theme'

import { type NormalPanel } from './app'
import { type LoadedFeed } from './common/feed/fetch'
import { type Subscription } from './common/feed/opml'
import { type Article, type Feed } from './common/type/feed'
import { type Stored } from './storage/db'
import { type Pulled, type Pushed } from './sync/remote'
import { type FeedRemoval, type ReadMark } from './sync/snapshot'
import { type SyncModel, type SyncMsg } from './sync/sync'
import { type AppUrl } from './url'
import { type DeployedVersion, type WorkerVersion } from './version'

// Which articles are on screen
export type Selection =
  { _tag: 'All' } | { _tag: 'Unread' } | { _tag: 'Feed'; url: string }

// How adding a feed goes
export type AddState =
  { _tag: 'Idle' } | { _tag: 'Adding' } | { _tag: 'Failed'; error: string }

// The feeds kept on this device, and what goes with them
export interface Library {
  feeds: Feed[]
  articles: Article[]
  // For sync: when each article was marked read or unread, and when each
  // feed was removed, by id and by address (`src/sync/snapshot.ts`).
  // Not a second copy of `Article.read`: a mark is the log of a change,
  // forgotten after `KEEP_MARKS_MS`, and also stands for an article not
  // read from the web here yet
  readMarks: Record<string, ReadMark>
  feedRemovals: Record<string, number>
}

// Reading the library kept on this device: there is none before it is read,
// so no step can change a library that is not there yet
export type Load =
  | { _tag: 'Loading' }
  | { _tag: 'Ready'; library: Library }
  | { _tag: 'Failed'; error: string }

// The dialog over the page, when one is open. The form that adds a feed
// lives in its dialog: it opens empty and goes with it
export type Dialog =
  | { _tag: 'AddFeed'; url: string; adding: AddState }
  | { _tag: 'RemoveFeed'; url: string }
  | { _tag: 'Settings'; tab: SettingsTab }

// The parts of the settings of the app, one tab each in its dialog
export type SettingsTab = 'profile' | 'customize'

export type AddFeedDialog = Extract<Dialog, { _tag: 'AddFeed' }>

// Which dialog to open: `update` opens it, the form of a new feed empty
export type DialogRequest =
  | { _tag: 'AddFeed' }
  | { _tag: 'RemoveFeed'; url: string }
  | { _tag: 'Settings'; tab: SettingsTab }

export const ADD_FEED_DIALOG: AddFeedDialog = {
  _tag: 'AddFeed',
  url: '',
  adding: { _tag: 'Idle' },
}

// The article in the content panel, and whether it was just copied: a copy
// belongs to the article it was made of
export interface SelectedArticle {
  id: string
  copied: boolean
}

export interface Model {
  // The panels of the page
  layout: LayoutModel<NormalPanel>
  // How the reader shows an article
  reading: Reading
  // Syncing between devices
  sync: SyncModel
  // The colors of the page
  theme: ThemeModel
  // The name and picture of this reader
  profile: ProfileModel
  load: Load
  selection: Selection
  selectedArticle: SelectedArticle | null
  dialog: Dialog | null
  // The feeds being read from the web
  fetching: string[]
  // The last problem to tell (a save or an import that failed), until the
  // next one or until closed
  notice: string | null
  // Counts the changes to sync, so only the last of a burst starts a sync
  // (`SyncDue`)
  syncSeq: number
  // A newer release took over the stored data in another tab: this page
  // saves nothing more and asks to be reloaded
  outdated: boolean
  // The release of the Worker, asked when the settings open
  workerVersion: WorkerVersion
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
  | { _tag: 'Layout'; msg: LayoutMsg<NormalPanel> }
  | { _tag: 'Reading'; msg: ReadingMsg }
  | { _tag: 'Sync'; msg: SyncMsg }
  | { _tag: 'Theme'; msg: ThemeMsg }
  | { _tag: 'Profile'; msg: ProfileMsg }
  // An article shown in the content panel: it is read
  | { _tag: 'SelectArticle'; id: string }
  // The whole article to the clipboard
  | { _tag: 'CopyArticle'; id: string }
  | { _tag: 'ArticleCopied'; id: string }
  | { _tag: 'OpenDialog'; dialog: DialogRequest }
  | { _tag: 'CloseDialog' }
  // Another tab of the settings dialog
  | { _tag: 'ShowSettingsTab'; tab: SettingsTab }
  | { _tag: 'ToggleRead'; id: string }
  // Every article on screen is read
  | { _tag: 'MarkAllRead' }
  | { _tag: 'RemoveFeed'; url: string }
  | { _tag: 'ImportOpml'; file: Blob }
  | { _tag: 'OpmlRead'; subscriptions: Subscription[]; at: number }
  | { _tag: 'ExportOpml' }
  | { _tag: 'Failed'; error: string }
  | { _tag: 'CloseNotice' }
  | { _tag: 'PageOutdated' }
  | { _tag: 'WorkerVersionLoaded'; deployed: DeployedVersion | null }
  | { _tag: 'ReloadPage' }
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
