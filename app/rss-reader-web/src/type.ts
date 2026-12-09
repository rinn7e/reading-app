/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import * as EqClass from 'fp-ts/Eq'
import * as O from 'fp-ts/Option'
import * as A from 'fp-ts/ReadonlyArray'
import * as B from 'fp-ts/boolean'
import * as S from 'fp-ts/string'
import { type LayoutModel, type LayoutMsg } from 'reader-ui/layout/layout'
import {
  type OverlayConfig,
  type OverlayModel,
  type OverlayMsg,
  openItemOf,
} from 'reader-ui/overlay/overlay'
import { type ProfileMsg, type ProfileState } from 'reader-ui/profile/profile'
import { type Reading, type ReadingMsg } from 'reader-ui/reading/reading'
import {
  type SearchModel,
  type SearchMsg,
  getSearchModelEq,
} from 'reader-ui/search/search'
import {
  type DeployedVersion,
  type WorkerVersion,
} from 'reader-ui/settings/version'
import {
  type DeviceKind,
  type SettingsSyncModel,
  type SettingsSyncMsg,
} from 'reader-ui/sync/settings'
import { type ThemeModel, type ThemeMsg } from 'reader-ui/theme/theme'
import { type ToastModel, type ToastMsg } from 'reader-ui/toast/toast'
import { type TooltipModel, type TooltipMsg } from 'reader-ui/tooltip/tooltip'

import { type NormalPanel } from './app'
import { type LoadedFeed } from './common/feed/fetch'
import { type Subscription } from './common/feed/opml'
import {
  type Article,
  type Feed,
  type FeedFolder,
  type Folder,
} from './common/type/feed'
import { type Stored } from './storage/db'
import { type RssBackup } from './sync/backup'
import { type Pulled, type Pushed } from './sync/remote'
import {
  type FeedRemoval,
  type FolderRemoval,
  type ReadMark,
} from './sync/snapshot'
import { type SyncModel, type SyncMsg } from './sync/sync'
import { type AppUrl } from './url'

// Which articles are on screen: a folder shows the articles of all its feeds
export type Selection =
  | { _tag: 'All' }
  | { _tag: 'Unread' }
  | { _tag: 'Folder'; id: string }
  | { _tag: 'Feed'; url: string }

export const SelectionEq: EqClass.Eq<Selection> = EqClass.fromEquals((x, y) => {
  switch (x._tag) {
    case 'All':
    case 'Unread':
      return y._tag === x._tag
    case 'Folder':
      return y._tag === 'Folder' && x.id === y.id
    case 'Feed':
      return y._tag === 'Feed' && x.url === y.url
  }
})

// How adding a feed goes
export type AddState =
  { _tag: 'Idle' } | { _tag: 'Adding' } | { _tag: 'Failed'; error: string }

export const AddStateEq: EqClass.Eq<AddState> = EqClass.fromEquals((x, y) => {
  switch (x._tag) {
    case 'Idle':
    case 'Adding':
      return y._tag === x._tag
    case 'Failed':
      return y._tag === 'Failed' && x.error === y.error
  }
})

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
  // The folders, by name, and when each removed one was removed, by id (the
  // folder of a feed is on the feed, `Feed.folder`)
  folders: Folder[]
  folderRemovals: Record<string, number>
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
  // Naming a folder: a new one (`id` null) or one there is, with the name
  // typed and why it cannot be taken
  | {
      _tag: 'NameFolder'
      id: string | null
      name: string
      error: string | null
    }
  | { _tag: 'RemoveFolder'; id: string }
  // Every feed and folder, asked from the settings
  | { _tag: 'RemoveAllFeeds' }
  | { _tag: 'Settings'; tab: SettingsTab }
  // The search of the articles kept here (`search` of the model): a result
  // opens the article, by its id
  | { _tag: 'Search' }
  // A backup file read, asking Merge or Replace, and whether Replace is
  // being confirmed
  | { _tag: 'ImportBackup'; backup: RssBackup; confirm: boolean }

// The parts of the settings of the app, one tab each in its dialog
export type SettingsTab = 'profile' | 'customize'

export type AddFeedDialog = Extract<Dialog, { _tag: 'AddFeed' }>
export type NameFolderDialog = Extract<Dialog, { _tag: 'NameFolder' }>

export const AddFeedDialogEq: EqClass.Eq<AddFeedDialog> =
  EqClass.struct<AddFeedDialog>({
    _tag: S.Eq,
    url: S.Eq,
    adding: AddStateEq,
  })

export const NameFolderDialogEq: EqClass.Eq<NameFolderDialog> =
  EqClass.struct<NameFolderDialog>({
    _tag: S.Eq,
    id: NullableEq(S.Eq),
    name: S.Eq,
    error: NullableEq(S.Eq),
  })

// Which dialog to open: `update` opens it, the form of a new feed or folder
// empty, and the one of a folder renamed with its name
export type DialogRequest =
  | { _tag: 'AddFeed' }
  | { _tag: 'RemoveFeed'; url: string }
  | { _tag: 'NewFolder' }
  | { _tag: 'RenameFolder'; id: string }
  | { _tag: 'RemoveFolder'; id: string }
  | { _tag: 'RemoveAllFeeds' }
  | { _tag: 'Settings'; tab: SettingsTab }
  // Opened on the feed on screen, or on every feed
  | { _tag: 'Search' }

// The menu open in the Feeds panel, of a feed or of a folder. It closes on a
// choice, a press outside it or Escape
export type Menu =
  { _tag: 'Feed'; url: string } | { _tag: 'Folder'; id: string }

export const MenuEq: EqClass.Eq<Menu> = EqClass.fromEquals((x, y) => {
  switch (x._tag) {
    case 'Feed':
      return y._tag === 'Feed' && x.url === y.url
    case 'Folder':
      return y._tag === 'Folder' && x.id === y.id
  }
})

// Where a feed dragged in the Feeds panel would go: into a folder, or out of
// any (`null`)
export type FolderTarget = { folderId: string | null }

export const FolderTargetEq: EqClass.Eq<FolderTarget> =
  EqClass.struct<FolderTarget>({ folderId: NullableEq(S.Eq) })

// A feed dragged in the Feeds panel, and where it is over, for the highlight
export interface FeedDrag {
  url: string
  over: FolderTarget | null
}

export const FeedDragEq: EqClass.Eq<FeedDrag> = EqClass.struct<FeedDrag>({
  url: S.Eq,
  over: NullableEq(FolderTargetEq),
})

// What the Feeds panel is doing: a menu open or a feed dragged, never both,
// so opening one ends the other
export type FeedsPanel =
  | { _tag: 'Idle' }
  | { _tag: 'Menu'; menu: Menu }
  | { _tag: 'Dragging'; drag: FeedDrag }

export const FEEDS_PANEL_IDLE: FeedsPanel = { _tag: 'Idle' }

export const ADD_FEED_DIALOG: AddFeedDialog = {
  _tag: 'AddFeed',
  url: '',
  adding: { _tag: 'Idle' },
}

// The article in the content panel, whether it was just copied, and the
// words of the search it was opened from, marked in it: both belong to the
// article they were made for
export interface SelectedArticle {
  id: string
  copied: boolean
  // Folded (`queryWords`), none for an article not opened from a search
  marks: string[]
}

export const SelectedArticleEq: EqClass.Eq<SelectedArticle> =
  EqClass.struct<SelectedArticle>({
    id: S.Eq,
    copied: B.Eq,
    marks: A.getEq(S.Eq),
  })

export const SearchEq = getSearchModelEq<string>(S.Eq)

export const DialogEq: EqClass.Eq<Dialog> = EqClass.fromEquals((x, y) => {
  switch (x._tag) {
    case 'AddFeed':
      return y._tag === 'AddFeed' && AddFeedDialogEq.equals(x, y)
    case 'RemoveFeed':
      return y._tag === 'RemoveFeed' && x.url === y.url
    case 'NameFolder':
      return y._tag === 'NameFolder' && NameFolderDialogEq.equals(x, y)
    case 'RemoveFolder':
      return y._tag === 'RemoveFolder' && x.id === y.id
    case 'RemoveAllFeeds':
      return y._tag === 'RemoveAllFeeds'
    case 'Settings':
      return y._tag === 'Settings' && x.tab === y.tab
    case 'Search':
      return y._tag === 'Search'
    case 'ImportBackup':
      return (
        y._tag === 'ImportBackup' &&
        // One export, by when it was made to the millisecond
        x.backup.exportedAt === y.backup.exportedAt &&
        x.confirm === y.confirm
      )
  }
})

// Another tab of the settings, a form typed in or a search going on is the
// same dialog; a dialog about another feed or folder is another one
const dialogKey = (dialog: Dialog): string => {
  switch (dialog._tag) {
    case 'AddFeed':
    case 'RemoveAllFeeds':
    case 'Settings':
    case 'Search':
    case 'ImportBackup':
      return dialog._tag
    case 'RemoveFeed':
      return `RemoveFeed:${dialog.url}`
    case 'NameFolder':
      return `NameFolder:${dialog.id ?? ''}`
    case 'RemoveFolder':
      return `RemoveFolder:${dialog.id}`
  }
}

// A dialog on a desktop, a sheet from the bottom on a phone, named by its
// title (`dialogView` and `sheetDialogView` of `reader-ui/layout/view`), as
// in the ebook reader
export const DIALOG_OVERLAY: OverlayConfig<Dialog> = {
  id: 'dialog',
  key: dialogKey,
  aria: {
    label: { _tag: 'ElementId', id: 'dialog-title' },
    describedBy: O.none,
  },
  desktop: 'Dialog',
  phone: 'BottomSheet',
  dragEdge: null,
}

// The dialog open, none while it slides away
export const dialogOf = (model: Pick<Model, 'dialog'>): Dialog | null =>
  openItemOf(model.dialog)

export interface Model {
  // The panels of the page
  layout: LayoutModel<NormalPanel>
  // How the reader shows an article
  reading: Reading
  // Syncing between devices
  sync: SyncModel
  // The colors of the page
  theme: ThemeModel
  // The name and picture of this reader, which belong to the sync account:
  // none without one
  profile: ProfileState
  // This device and the settings of the sync account as it knows them:
  // which it keeps for itself, and the devices of the key
  settingsSync: SettingsSyncModel
  // The kind of this device decided on start: the one it keeps with its id,
  // or the one its id is then made with (`startKindOf` and `kindHere` of
  // `reader-ui/sync/settings`), whose reading settings a new reader starts
  // from
  startKind: DeviceKind
  load: Load
  selection: Selection
  selectedArticle: SelectedArticle | null
  // The dialog open, or sliding away (`dialogOf`)
  dialog: OverlayModel<Dialog>
  // The search, kept as its dialog left it for the life of the page, so it
  // opens again with its words, results and the result picked
  search: SearchModel<string>
  feedsPanel: FeedsPanel
  // The folders shown closed in the Feeds panel, kept on this device only
  // (`rss-reader:folders:v1`): the others show their feeds
  closedFolders: string[]
  // The feeds being read from the web
  fetching: string[]
  // The articles kept when the refresh button was pressed, while its feeds
  // are read: once the last one answers, a toast says how many articles
  // came, none included, as the spinners of the rows only say they ran
  refreshing: string[] | null
  // The last problem to tell (a save or an import that failed), until the
  // next one or until closed
  notice: string | null
  // A short message that answers a press with no result on screen of its
  // own (an article copied, or why not)
  toast: ToastModel
  // The tooltip of a button of a desktop, one at a time
  tooltip: TooltipModel
  // Counts the changes to sync, so only the last of a burst starts a sync
  // (`SyncDue`)
  syncSeq: number
  // A newer release took over the stored data in another tab: this page
  // saves nothing more and asks to be reloaded
  outdated: boolean
  // The release of the Worker, asked when the settings open
  workerVersion: WorkerVersion
  // The favicons of sites that did not load in this page, never kept: the
  // articles of their feeds show the first letter of the feed instead
  failedIcons: string[]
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
  | { _tag: 'SettingsSync'; msg: SettingsSyncMsg }
  // An article shown in the content panel: it is read
  | { _tag: 'SelectArticle'; id: string }
  // The whole article to the clipboard
  | { _tag: 'CopyArticle'; id: string }
  | { _tag: 'ArticleCopied'; id: string }
  | { _tag: 'Toast'; msg: ToastMsg }
  | { _tag: 'Tooltip'; msg: TooltipMsg }
  // The favicon of a site did not load (`iconOf`)
  | { _tag: 'IconFailed'; icon: string }
  | { _tag: 'OpenDialog'; dialog: DialogRequest }
  | { _tag: 'CloseDialog' }
  // Its phases, and a swipe down or a tap above a sheet, which closes it
  | { _tag: 'DialogOverlay'; msg: OverlayMsg<Dialog> }
  // The search in its dialog; a result picked opens its article
  | { _tag: 'Search'; msg: SearchMsg<string> }
  // Another tab of the settings dialog
  | { _tag: 'ShowSettingsTab'; tab: SettingsTab }
  | { _tag: 'ToggleRead'; id: string }
  // Every article on screen is read
  | { _tag: 'MarkAllRead' }
  | { _tag: 'RemoveFeed'; url: string }
  // Every feed and folder removed at once, each with its removal for sync
  // (`AllFeedsRemoved` once stamped)
  | { _tag: 'RemoveAllFeeds' }
  | { _tag: 'AllFeedsRemoved'; at: number }
  | { _tag: 'ImportOpml'; file: Blob }
  // The feeds of a file, with an id made for each folder it names, used for
  // the ones not here yet
  | {
      _tag: 'OpmlRead'
      subscriptions: Subscription[]
      folderIds: Record<string, string>
      at: number
    }
  | { _tag: 'ExportOpml' }
  // A backup file of the reader (`sync/backup.ts`): written, read, then
  // taken with Merge or Replace once stamped (`BackupRestoredAt`)
  | { _tag: 'ExportBackup' }
  | { _tag: 'BackupExported'; saved: boolean }
  | { _tag: 'ImportBackup'; file: Blob }
  | { _tag: 'BackupRead'; text: string }
  | { _tag: 'ReplaceBackupAsked' }
  | { _tag: 'RestoreBackup'; replace: boolean }
  | { _tag: 'BackupRestoredAt'; replace: boolean; at: number }
  | { _tag: 'Failed'; error: string }
  | { _tag: 'CloseNotice' }
  | { _tag: 'PageOutdated' }
  | { _tag: 'WorkerVersionLoaded'; deployed: DeployedVersion | null }
  | { _tag: 'ReloadPage' }
  // Articles marked read or unread here, with when (stamped as they are
  // saved), and a feed removed here
  | { _tag: 'ReadStamped'; marks: ReadMark[] }
  | { _tag: 'FeedRemovalStamped'; removal: FeedRemoval }
  // Folders: opened and closed in the Feeds panel, named (made or renamed,
  // `FolderNamed` once stamped), removed with their feeds kept out of any
  // folder (`FolderRemoved` once stamped), and a feed moved into one or out
  // (`FeedMoved` once stamped), from its menu or by dragging it
  | { _tag: 'ToggleFolder'; id: string }
  | { _tag: 'FolderNameChanged'; name: string }
  | { _tag: 'FolderSubmitted' }
  | { _tag: 'FolderNamed'; folder: Folder }
  | { _tag: 'RemoveFolder'; id: string }
  | { _tag: 'FolderRemoved'; removal: FolderRemoval }
  | { _tag: 'MoveFeed'; url: string; folderId: string | null }
  | { _tag: 'FeedMoved'; url: string; folder: FeedFolder }
  | { _tag: 'OpenMenu'; menu: Menu }
  | { _tag: 'CloseMenu' }
  | { _tag: 'FeedDragStart'; url: string }
  | { _tag: 'FeedDragOver'; over: FolderTarget }
  | { _tag: 'FeedDropped'; target: FolderTarget }
  | { _tag: 'FeedDragEnd' }
  // Syncing: a while after the last change (`syncSeq`), from the Sync
  // dialog, now and then and when the page comes back (`SyncTick`)
  | { _tag: 'SyncDue'; seq: number }
  | { _tag: 'SyncNow' }
  | { _tag: 'SyncTick'; at: number }
  | { _tag: 'SyncPulled'; pulled: Pulled; at: number }
  | { _tag: 'SyncPushed'; pushed: Pushed; at: number }
  | { _tag: 'SyncRunFailed'; error: string }
  | { _tag: 'NoOp' }
