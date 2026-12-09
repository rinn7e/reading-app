/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways, NullableEq } from '@rinn7e/tea-cup-prelude'
import {
  IconDownload,
  IconEdit,
  IconFolderPlus,
  IconPlus,
  IconTrash,
  IconUpload,
} from '@tabler/icons-react'
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import * as A from 'fp-ts/ReadonlyArray'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { memo } from 'react'
import { dialogOnView } from 'reader-ui/layout/view'
import { type Surface, itemOf } from 'reader-ui/overlay/overlay'
import { type ProfileState, ProfileStateEq } from 'reader-ui/profile/profile'
import { ProfileContentMemo } from 'reader-ui/profile/view'
import { type SearchModel } from 'reader-ui/search/search'
import {
  type SearchSource,
  SearchSourceEq,
  type SearchTexts,
  searchDialogParts,
} from 'reader-ui/search/view'
import { type WorkerVersion, WorkerVersionEq } from 'reader-ui/settings/version'
import {
  ThemeSettingsMemo,
  aboutView,
  settingsDialogShellView,
  settingsSectionView,
  systemIsDark,
} from 'reader-ui/settings/view'
import {
  type ImportShown,
  ImportShownEq,
  backupView,
  importBackupDialogParts,
} from 'reader-ui/sync/backup-view'
import {
  type DevicesShown,
  DevicesShownEq,
  devicesShownOf,
  devicesView,
} from 'reader-ui/sync/devices'
import { type SyncModel, SyncModelEq } from 'reader-ui/sync/sync'
import { type ThemeModel, ThemeModelEq } from 'reader-ui/theme/theme'
import { type Dispatcher } from 'tea-cup-fp'

import { APP_NAME } from './app'
import { CURRENT_SCHEMA_VERSION } from './storage/schema'
import { BUTTON } from './style'
import { BACKUP_TEXTS, backupSummary } from './sync/backup'
import { SNAPSHOT_VERSION } from './sync/snapshot'
import { syncDialogContentView } from './sync/view'
import {
  type AddFeedDialog,
  AddFeedDialogEq,
  type Model,
  type Msg,
  type NameFolderDialog,
  NameFolderDialogEq,
  SearchEq,
  type SettingsTab,
} from './type'
import { feedOf, folderOf, libraryOf } from './update'
import { APP_COMMIT, APP_VERSION, BUILD_DATE } from './version'

// The dialog open over the page, as a memo component: typing in its form
// redraws it alone

// What the open dialog shows: its case of `Dialog`, with what it reads of
// the rest of the model (the name of the feed or folder it asks about, the
// models of the settings)
export type DialogShown =
  | AddFeedDialog
  | { _tag: 'RemoveFeed'; url: string; title: string | null }
  | NameFolderDialog
  | { _tag: 'RemoveFolder'; id: string; name: string | null }
  // How many feeds and folders go, and whether a sync key takes the
  // removals to other devices
  | {
      _tag: 'RemoveAllFeeds'
      feeds: number
      folders: number
      synced: boolean
    }
  | {
      _tag: 'Settings'
      tab: SettingsTab
      // None without a sync account
      profile: ProfileState
      sync: SyncModel
      theme: ThemeModel
      workerVersion: WorkerVersion
      // For the tiles of the Customize tab (`systemIsDark`)
      systemDark: boolean
      // Whether there are feeds to export, and folders to remove
      hasFeeds: boolean
      hasFolders: boolean
      // The devices of the sync key and the settings this one keeps for
      // itself, none while sync is off
      devices: DevicesShown | null
    }
  | {
      _tag: 'Search'
      search: SearchModel<string>
      // The feeds it can be narrowed to, by name
      sources: SearchSource[]
    }
  // A backup file read: what it holds, and Merge or Replace
  | ({ _tag: 'ImportBackup' } & ImportShown)

type RemoveFeedShown = Extract<DialogShown, { _tag: 'RemoveFeed' }>
type RemoveFolderShown = Extract<DialogShown, { _tag: 'RemoveFolder' }>
type RemoveAllFeedsShown = Extract<DialogShown, { _tag: 'RemoveAllFeeds' }>
type SettingsShown = Extract<DialogShown, { _tag: 'Settings' }>
type SearchShown = Extract<DialogShown, { _tag: 'Search' }>
type ImportBackupShown = Extract<DialogShown, { _tag: 'ImportBackup' }>

const RemoveFeedShownEq: EqClass.Eq<RemoveFeedShown> =
  EqClass.struct<RemoveFeedShown>({
    _tag: S.Eq,
    url: S.Eq,
    title: NullableEq(S.Eq),
  })

const RemoveFolderShownEq: EqClass.Eq<RemoveFolderShown> =
  EqClass.struct<RemoveFolderShown>({
    _tag: S.Eq,
    id: S.Eq,
    name: NullableEq(S.Eq),
  })

const RemoveAllFeedsShownEq: EqClass.Eq<RemoveAllFeedsShown> =
  EqClass.struct<RemoveAllFeedsShown>({
    _tag: S.Eq,
    feeds: N.Eq,
    folders: N.Eq,
    synced: B.Eq,
  })

const SettingsShownEq: EqClass.Eq<SettingsShown> =
  EqClass.struct<SettingsShown>({
    _tag: S.Eq,
    tab: S.Eq,
    profile: ProfileStateEq,
    sync: SyncModelEq,
    theme: ThemeModelEq,
    workerVersion: WorkerVersionEq,
    systemDark: B.Eq,
    hasFeeds: B.Eq,
    hasFolders: B.Eq,
    devices: NullableEq(DevicesShownEq),
  })

const SearchShownEq: EqClass.Eq<SearchShown> = EqClass.struct<SearchShown>({
  _tag: S.Eq,
  search: SearchEq,
  sources: A.getEq(SearchSourceEq),
})

export const DialogShownEq: EqClass.Eq<DialogShown> = EqClass.fromEquals(
  (x, y) => {
    switch (x._tag) {
      case 'AddFeed':
        return y._tag === 'AddFeed' && AddFeedDialogEq.equals(x, y)
      case 'RemoveFeed':
        return y._tag === 'RemoveFeed' && RemoveFeedShownEq.equals(x, y)
      case 'NameFolder':
        return y._tag === 'NameFolder' && NameFolderDialogEq.equals(x, y)
      case 'RemoveFolder':
        return y._tag === 'RemoveFolder' && RemoveFolderShownEq.equals(x, y)
      case 'RemoveAllFeeds':
        return y._tag === 'RemoveAllFeeds' && RemoveAllFeedsShownEq.equals(x, y)
      case 'Settings':
        return y._tag === 'Settings' && SettingsShownEq.equals(x, y)
      case 'Search':
        return y._tag === 'Search' && SearchShownEq.equals(x, y)
      case 'ImportBackup':
        return y._tag === 'ImportBackup' && ImportShownEq.equals(x, y)
    }
  },
)

export interface DialogProps {
  dialog: DialogShown
  surface: Surface
  dispatch: Dispatcher<Msg>
}

export const DialogPropsEq: EqClass.Eq<DialogProps> =
  EqClass.struct<DialogProps>({
    dialog: DialogShownEq,
    surface: S.Eq,
    dispatch: EqAlways,
  })

// The tabs of the settings dialog, in order
const SETTINGS_TABS: { tab: SettingsTab; label: string }[] = [
  { tab: 'profile', label: 'Profile' },
  { tab: 'customize', label: 'Customize' },
]

type Send = { dispatch: Dispatcher<Msg> }

// A dialog drawn on the surface of its overlay: a dialog on a desktop, a
// sheet from the bottom on a phone
type OnSurface = Send & { surface: Surface }

// The form of a new feed, in its dialog
const addFeedDialogView = ({
  dispatch,
  form,
  surface,
}: OnSurface & { form: AddFeedDialog }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  return dialogOnView(surface, {
    title: 'Add a feed',
    description: 'The address of a feed, or of a site that has one.',
    onClose: close,
    children: (
      <form
        className='flex flex-col gap-3'
        onSubmit={(event) => {
          event.preventDefault()
          dispatch({ _tag: 'AddSubmitted' })
        }}
      >
        <input
          type='text'
          inputMode='url'
          autoComplete='off'
          // The dialog opens to type in it
          autoFocus
          data-autofocus=''
          aria-label='The address of a feed or a site'
          placeholder='example.com/feed'
          value={form.url}
          onChange={(event) =>
            dispatch({ _tag: 'AddUrlChanged', url: event.target.value })
          }
          className='border-theme-line focus:border-theme-text-muted rounded-md border bg-transparent px-3 py-2 text-sm outline-none'
        />
        {form.adding._tag === 'Failed' && (
          <p className='text-theme-danger text-center text-xs'>
            {form.adding.error}
          </p>
        )}
        <div className='flex justify-center gap-2'>
          <button type='button' onClick={close} className={BUTTON}>
            Cancel
          </button>
          <button
            type='submit'
            disabled={form.adding._tag === 'Adding'}
            className={BUTTON}
          >
            <IconPlus size='0.875rem' />
            {form.adding._tag === 'Adding' ? 'Adding…' : 'Add'}
          </button>
        </div>
      </form>
    ),
  })
}

const removeFeedDialogView = ({
  dispatch,
  shown,
  surface,
}: OnSurface & { shown: RemoveFeedShown }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  return dialogOnView(surface, {
    title: 'Stop following this feed?',
    description: `${shown.title ?? 'This feed'} and its articles will be removed from this device.`,
    onClose: close,
    actions: (
      <>
        <button type='button' onClick={close} className={BUTTON}>
          Keep it
        </button>
        <button
          type='button'
          // The answer that changes something waits for a choice, so the
          // dialog opens on it
          autoFocus
          data-autofocus=''
          onClick={() => dispatch({ _tag: 'RemoveFeed', url: shown.url })}
          className={clsx(BUTTON, 'text-theme-danger')}
        >
          <IconTrash size='0.875rem' />
          Remove
        </button>
      </>
    ),
  })
}

// The name of a new folder, or of one renamed, in its dialog
const nameFolderDialogView = ({
  dispatch,
  form,
  surface,
}: OnSurface & { form: NameFolderDialog }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  return dialogOnView(surface, {
    title: form.id === null ? 'New folder' : 'Rename the folder',
    description:
      form.id === null
        ? 'Drag feeds into it, or move them from their menu.'
        : 'Its feeds stay in it.',
    onClose: close,
    children: (
      <form
        className='flex flex-col gap-3'
        onSubmit={(event) => {
          event.preventDefault()
          dispatch({ _tag: 'FolderSubmitted' })
        }}
      >
        <input
          type='text'
          autoComplete='off'
          // The dialog opens to type in it
          autoFocus
          data-autofocus=''
          aria-label='The name of the folder'
          placeholder='News'
          value={form.name}
          onChange={(event) =>
            dispatch({ _tag: 'FolderNameChanged', name: event.target.value })
          }
          className='border-theme-line focus:border-theme-text-muted rounded-md border bg-transparent px-3 py-2 text-sm outline-none'
        />
        {form.error !== null && (
          <p className='text-theme-danger text-center text-xs'>{form.error}</p>
        )}
        <div className='flex justify-center gap-2'>
          <button type='button' onClick={close} className={BUTTON}>
            Cancel
          </button>
          <button type='submit' className={BUTTON}>
            {form.id === null ? (
              <IconFolderPlus size='0.875rem' />
            ) : (
              <IconEdit size='0.875rem' />
            )}
            {form.id === null ? 'Create' : 'Rename'}
          </button>
        </div>
      </form>
    ),
  })
}

const removeFolderDialogView = ({
  dispatch,
  shown,
  surface,
}: OnSurface & { shown: RemoveFolderShown }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  return dialogOnView(surface, {
    title: 'Delete this folder?',
    description: `${shown.name ?? 'This folder'} goes; its feeds stay, out of any folder.`,
    onClose: close,
    actions: (
      <>
        <button type='button' onClick={close} className={BUTTON}>
          Keep it
        </button>
        <button
          type='button'
          // The answer that changes something waits for a choice, so the
          // dialog opens on it
          autoFocus
          data-autofocus=''
          onClick={() => dispatch({ _tag: 'RemoveFolder', id: shown.id })}
          className={clsx(BUTTON, 'text-theme-danger')}
        >
          <IconTrash size='0.875rem' />
          Delete
        </button>
      </>
    ),
  })
}

const counted = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`

const removeAllFeedsDialogView = ({
  dispatch,
  surface,
  shown,
}: OnSurface & { shown: RemoveAllFeedsShown }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  const going = [
    ...(shown.feeds === 0
      ? []
      : [`${counted(shown.feeds, 'feed', 'feeds')} with their articles`]),
    ...(shown.folders === 0
      ? []
      : [counted(shown.folders, 'folder', 'folders')]),
  ].join(' and ')
  const kept = shown.synced
    ? 'Your sync key, profile, theme, reading settings and read marks stay'
    : 'Your theme, reading settings and read marks stay'
  // Only empty folders left: no feed to come back
  const stays =
    shown.feeds === 0
      ? `${kept}.`
      : `${kept}, so an article read before stays read if its feed comes back.`
  return dialogOnView(surface, {
    title: shown.feeds === 0 ? 'Remove all folders?' : 'Remove all feeds?',
    description: shown.synced
      ? `${going} will be removed, here and on every device of your sync key. ${stays}`
      : `${going} will be removed from this device. ${stays}`,
    onClose: close,
    actions: (
      <>
        <button type='button' onClick={close} className={BUTTON}>
          Keep them
        </button>
        <button
          type='button'
          // The answer that changes something waits for a choice, so the
          // dialog opens on it
          autoFocus
          data-autofocus=''
          onClick={() => dispatch({ _tag: 'RemoveAllFeeds' })}
          className={clsx(BUTTON, 'text-theme-danger')}
        >
          <IconTrash size='0.875rem' />
          Remove all
        </button>
      </>
    ),
  })
}

const transferView = ({
  dispatch,
  hasFeeds,
  hasFolders,
}: Send & { hasFeeds: boolean; hasFolders: boolean }) => (
  <div className='flex flex-col gap-2'>
    <p className='text-theme-text-muted text-xs'>
      Move your feeds as an OPML file, which every reader can export (in
      NetNewsWire: File, Export Subscriptions) and import.
    </p>
    <div className='flex flex-wrap gap-1.5'>
      <label className={BUTTON}>
        <IconUpload size='0.875rem' />
        Import
        <input
          type='file'
          accept='.opml,.xml,text/xml,text/x-opml,application/xml'
          className='sr-only'
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file !== undefined) {
              dispatch({ _tag: 'ImportOpml', file })
            }
          }}
        />
      </label>
      <button
        type='button'
        onClick={() => dispatch({ _tag: 'ExportOpml' })}
        disabled={!hasFeeds}
        className={BUTTON}
      >
        <IconDownload size='0.875rem' />
        Export
      </button>
      <button
        type='button'
        onClick={() =>
          dispatch({
            _tag: 'OpenDialog',
            dialog: { _tag: 'RemoveAllFeeds' },
          })
        }
        // Empty folders left go too
        disabled={!hasFeeds && !hasFolders}
        className={clsx(BUTTON, 'text-theme-danger')}
      >
        <IconTrash size='0.875rem' />
        Remove all feeds
      </button>
    </div>
  </div>
)

// A backup of the reader: what the file holds and leaves out, then its
// buttons
const backupPartView = ({ dispatch }: Send) =>
  backupView({
    texts: BACKUP_TEXTS,
    importWith: {
      _tag: 'File',
      onFile: (file) => dispatch({ _tag: 'ImportBackup', file }),
    },
    onExport: () => dispatch({ _tag: 'ExportBackup' }),
  })

// A backup file read: Merge or Replace, Replace after a confirm
const importBackupDialogView = ({
  dispatch,
  surface,
  shown,
}: OnSurface & { shown: ImportBackupShown }) =>
  dialogOnView(
    surface,
    importBackupDialogParts({
      shown,
      onMerge: () => dispatch({ _tag: 'RestoreBackup', replace: false }),
      onReplaceAsked: () => dispatch({ _tag: 'ReplaceBackupAsked' }),
      onReplace: () => dispatch({ _tag: 'RestoreBackup', replace: true }),
      onClose: () => dispatch({ _tag: 'CloseDialog' }),
    }),
  )

// What is yours and goes with you: who this reader is, a backup and the
// feeds as OPML, and sync. With no sync account there is no profile: sync comes
// first, to create one or join one
const profileTabView = ({
  dispatch,
  shown,
}: Send & { shown: SettingsShown }) => {
  // The backup of everything first, then the feeds alone as OPML, to move
  // them to and from other readers
  const transfer = settingsSectionView({
    title: 'Import and export',
    children: (
      <>
        {backupPartView({ dispatch })}
        <h4 className='border-theme-line mt-2 border-t pt-3 text-xs font-medium'>
          Feeds as OPML
        </h4>
        {transferView({
          dispatch,
          hasFeeds: shown.hasFeeds,
          hasFolders: shown.hasFolders,
        })}
      </>
    ),
  })
  const sync = settingsSectionView({
    title: 'Sync',
    children: (
      <>
        <p className='text-theme-text-muted text-xs'>
          The sync key carries your account to all your devices: your feeds and
          folders, what you have read, the profile, the settings of the account,
          the reader settings of each kind of device (phones and computers) and
          the settings of each device.
        </p>
        {syncDialogContentView({
          model: shown.sync,
          dispatch: (msg) => dispatch({ _tag: 'Sync', msg }),
          onSyncNow: () => dispatch({ _tag: 'SyncNow' }),
        })}
        {shown.devices === null
          ? null
          : devicesView({
              shown: shown.devices,
              pages: false,
              contents: false,
              dispatch: (msg) => dispatch({ _tag: 'SettingsSync', msg }),
            })}
      </>
    ),
  })
  return (
    <div className='divide-theme-line flex flex-col divide-y'>
      {shown.profile === null ? (
        <>
          {sync}
          {transfer}
        </>
      ) : (
        <>
          {settingsSectionView({
            title: 'Profile',
            children: (
              <ProfileContentMemo
                profile={shown.profile}
                appName={APP_NAME}
                hint='Shown in the title of the page and in the name of an exported file, to tell your readers apart (one for work, one for personal).'
                dispatch={(msg) => dispatch({ _tag: 'Profile', msg })}
              />
            ),
          })}
          {transfer}
          {sync}
        </>
      )}
      {settingsSectionView({
        title: 'About',
        children: aboutView({
          app: {
            version: APP_VERSION,
            commit: APP_COMMIT,
            builtAt: BUILD_DATE,
          },
          appFormat: CURRENT_SCHEMA_VERSION,
          worker: shown.workerVersion,
          workerFormat: SNAPSHOT_VERSION,
        }),
      })}
    </div>
  )
}

// The settings of the app: the profile (who this reader is, import and
// export, and sync) and the customizing of its look, a tab each
const settingsDialogView = ({
  dispatch,
  surface,
  shown,
}: OnSurface & { shown: SettingsShown }) =>
  settingsDialogShellView({
    surface,
    tabs: SETTINGS_TABS,
    current: shown.tab,
    onTab: (each) => dispatch({ _tag: 'ShowSettingsTab', tab: each }),
    onClose: () => dispatch({ _tag: 'CloseDialog' }),
    content:
      shown.tab === 'customize' ? (
        <ThemeSettingsMemo
          theme={shown.theme}
          readerHint='The reader has its own, in the Aa of its header.'
          systemDark={shown.systemDark}
          contents={false}
          dispatch={(msg) => dispatch({ _tag: 'Theme', msg })}
        />
      ) : (
        profileTabView({ dispatch, shown })
      ),
  })

// What a search counts and leaves out
const SEARCH_TEXTS: SearchTexts = {
  everything: 'Every feed',
  sourceOne: 'article',
  sourceMany: 'articles',
  skippedOne: 'article left out',
  skippedMany: 'articles left out',
}

// The search of the articles kept here, by title, content or both
const searchDialogView = ({
  dispatch,
  surface,
  shown,
}: OnSurface & { shown: SearchShown }) =>
  dialogOnView(
    surface,
    searchDialogParts({
      search: shown.search,
      sources: shown.sources,
      texts: SEARCH_TEXTS,
      dispatch: (msg) => dispatch({ _tag: 'Search', msg }),
      onClose: () => dispatch({ _tag: 'CloseDialog' }),
    }),
  )

const DialogView = ({ dialog, surface, dispatch }: DialogProps) => {
  switch (dialog._tag) {
    case 'Settings':
      return settingsDialogView({ dispatch, surface, shown: dialog })
    case 'AddFeed':
      return addFeedDialogView({ dispatch, surface, form: dialog })
    case 'RemoveFeed':
      return removeFeedDialogView({ dispatch, surface, shown: dialog })
    case 'NameFolder':
      return nameFolderDialogView({ dispatch, surface, form: dialog })
    case 'RemoveFolder':
      return removeFolderDialogView({ dispatch, surface, shown: dialog })
    case 'RemoveAllFeeds':
      return removeAllFeedsDialogView({ dispatch, surface, shown: dialog })
    case 'Search':
      return searchDialogView({ dispatch, surface, shown: dialog })
    case 'ImportBackup':
      return importBackupDialogView({ dispatch, surface, shown: dialog })
  }
}

export const DialogMemo = memo(DialogView, DialogPropsEq.equals)

// What the open dialog shows of the model, also while it slides away, none
// once it is gone
export const dialogShown = (model: Model): DialogShown | null => {
  const dialog = itemOf(model.dialog)
  switch (dialog?._tag) {
    case undefined:
      return null
    case 'AddFeed':
    case 'NameFolder':
      return dialog
    case 'RemoveFeed':
      return { ...dialog, title: feedOf(model, dialog.url)?.title ?? null }
    case 'RemoveFolder':
      return { ...dialog, name: folderOf(model, dialog.id)?.name ?? null }
    case 'RemoveAllFeeds':
      return {
        ...dialog,
        feeds: libraryOf(model).feeds.length,
        folders: libraryOf(model).folders.length,
        synced: model.sync._tag === 'KeyOn',
      }
    case 'Settings':
      return {
        ...dialog,
        profile: model.profile,
        sync: model.sync,
        theme: model.theme,
        workerVersion: model.workerVersion,
        systemDark: systemIsDark(),
        hasFeeds: libraryOf(model).feeds.length > 0,
        hasFolders: libraryOf(model).folders.length > 0,
        devices: devicesShownOf(
          model.settingsSync,
          model.sync._tag === 'KeyOn',
        ),
      }
    case 'Search':
      return {
        ...dialog,
        search: model.search,
        sources: [...libraryOf(model).feeds]
          .sort((a, b) => a.title.localeCompare(b.title))
          .map((feed) => ({ id: feed.url, name: feed.title })),
      }
    case 'ImportBackup':
      return {
        _tag: 'ImportBackup',
        exportedAt: dialog.backup.exportedAt,
        summary: backupSummary(dialog.backup),
        confirm: dialog.confirm,
        synced: model.sync._tag === 'KeyOn',
      }
  }
}
