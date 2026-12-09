/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways, NullableEq } from '@rinn7e/tea-cup-prelude'
import {
  IconBrandApple,
  IconBrandGoogleDrive,
  IconCloudDownload,
  IconCloudUpload,
  IconFolderPlus,
  IconLink,
  IconLinkOff,
  IconTrash,
  IconX,
} from '@tabler/icons-react'
import clsx from 'clsx'
import * as A from 'fp-ts/Array'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { type ReactNode, memo } from 'react'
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
import { CARD, SOLID, cardTitleView, syncKeyView } from 'reader-ui/sync/view'
import { type ThemeModel, ThemeModelEq } from 'reader-ui/theme/theme'
import { type BrowserStorage, BrowserStorageEq } from 'reader-ui/web/shell'
import { type Dispatcher } from 'tea-cup-fp'

import { type DriveStatus, DriveStatusEq } from '../shared/api'
import { APP_NAME, ON_PHONE, ON_WEB, PHONE_FOLDER } from './app'
import { bookmarkOf } from './bookmark'
import { megabytes } from './download'
import { driveTakesBooks, driveTakesNewBooks, emailOf } from './drive'
import { folderText, inAppleBooks } from './folder'
import { type Found, searchSources } from './search'
import { CURRENT_SCHEMA_VERSION } from './storage/schema'
import { BUTTON, ICON_BUTTON } from './style'
import { BACKUP_TEXTS, backupSummary } from './sync/backup'
import { SNAPSHOT_VERSION } from './sync/snapshot'
import { SYNC_TEXTS } from './sync/sync'
import {
  type AddingFromUrl,
  AddingFromUrlEq,
  type Dialog,
  type Model,
  type Msg,
  type Place,
  PlaceEq,
  SearchEq,
  type SettingsTab,
} from './type'
import { APP_COMMIT, APP_VERSION, BUILD_DATE } from './version'
import { isDeadLink, webBooksOf } from './web'

// The dialog open over the window, as a memo component: typing in it
// redraws it alone, and a scroll of the reader leaves it alone

// A library folder, as the Library tab shows it
export interface FolderRow {
  folder: string
  // The books found in it
  count: number
  // Chosen for new books: the one place of the Library tab that is, or
  // none while Google Drive is
  addTo: boolean
}

export const FolderRowEq: EqClass.Eq<FolderRow> = EqClass.struct<FolderRow>({
  folder: S.Eq,
  count: N.Eq,
  addTo: B.Eq,
})

// Google Drive, as its card of the Profile tab and the Cloud Library of
// the Library tab show it
export interface DriveShown {
  // None before the library is first looked at
  status: DriveStatus | null
  connected: boolean
  // The email of the account connected, kept with the connection or read
  // from Drive
  email: string | null
  // The books of the R7E Ebook Reader folder of Drive
  count: number
  // The books imported from elsewhere in Drive, which stay where they are
  imported: number
  // Chosen for new books, which its folder then takes (`driveTakesNewBooks`)
  addTo: boolean
  // The sync key is on, so the other devices read them too
  keyOn: boolean
  // Being connected in the browser, or a book moved to it
  busy: boolean
}

export const DriveShownEq: EqClass.Eq<DriveShown> = EqClass.struct<DriveShown>({
  status: NullableEq(DriveStatusEq),
  connected: B.Eq,
  email: NullableEq(S.Eq),
  count: N.Eq,
  imported: N.Eq,
  addTo: B.Eq,
  keyOn: B.Eq,
  busy: B.Eq,
})

// The books added from a URL, as the Cloud Library shows them: how many,
// how many of their links no longer give the book, and in the web release
// the storage of the browser their copies are kept in
export interface WebShown {
  count: number
  dead: number
  browser: BrowserStorage | null
}

export const WebShownEq: EqClass.Eq<WebShown> = EqClass.struct<WebShown>({
  count: N.Eq,
  dead: N.Eq,
  browser: NullableEq(BrowserStorageEq),
})

// What the open dialog shows: its case of `Dialog`, with what it reads of
// the rest of the model (the name of the book it asks about, the models of
// the settings)
export type DialogShown =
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
      folders: FolderRow[]
      drive: DriveShown
      web: WebShown
      // The devices of the sync key and the settings this one keeps for
      // itself, none while sync is off
      devices: DevicesShown | null
    }
  | {
      _tag: 'RemoveBook'
      id: string
      // Its title, or its file name before it is read
      title: string | null
      inAppleBooks: boolean
      inDrive: boolean
      // Picked elsewhere in Drive: it leaves the library, not Drive
      imported: boolean
      // Added from a URL: it leaves the library, nothing on the web changes
      inWeb: boolean
    }
  | {
      _tag: 'MoveToDrive'
      id: string
      title: string | null
      inAppleBooks: boolean
    }
  | {
      _tag: 'BigDownload'
      id: string
      at: Place | null
      title: string | null
      // Its size in Drive, or as the device that added it from the web
      // found it, in bytes
      size: number | null
      // A book of the web, not of Drive
      fromWeb: boolean
    }
  | {
      _tag: 'Search'
      search: SearchModel<Found>
      // The books it can be narrowed to, by title
      sources: SearchSource[]
    }
  // A backup file read: what it holds, and Merge or Replace
  | ({ _tag: 'ImportBackup' } & ImportShown)
  | { _tag: 'AddFromUrl'; url: string; adding: AddingFromUrl }
  // The name typed, and the words of the bookmark, which show while it has
  // none
  | { _tag: 'RenameBookmark'; name: string; words: string }

type SettingsShown = Extract<DialogShown, { _tag: 'Settings' }>
type RemoveBookShown = Extract<DialogShown, { _tag: 'RemoveBook' }>
type SearchShown = Extract<DialogShown, { _tag: 'Search' }>
type ImportBackupShown = Extract<DialogShown, { _tag: 'ImportBackup' }>

const SearchShownEq: EqClass.Eq<SearchShown> = EqClass.struct<SearchShown>({
  _tag: S.Eq,
  search: SearchEq,
  sources: A.getEq(SearchSourceEq),
})
type MoveToDriveShown = Extract<DialogShown, { _tag: 'MoveToDrive' }>
type BigDownloadShown = Extract<DialogShown, { _tag: 'BigDownload' }>
type AddFromUrlShown = Extract<DialogShown, { _tag: 'AddFromUrl' }>
type RenameBookmarkShown = Extract<DialogShown, { _tag: 'RenameBookmark' }>

const RenameBookmarkShownEq: EqClass.Eq<RenameBookmarkShown> =
  EqClass.struct<RenameBookmarkShown>({
    _tag: S.Eq,
    name: S.Eq,
    words: S.Eq,
  })

const AddFromUrlShownEq: EqClass.Eq<AddFromUrlShown> =
  EqClass.struct<AddFromUrlShown>({
    _tag: S.Eq,
    url: S.Eq,
    adding: AddingFromUrlEq,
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
    folders: A.getEq(FolderRowEq),
    drive: DriveShownEq,
    web: WebShownEq,
    devices: NullableEq(DevicesShownEq),
  })

const RemoveBookShownEq: EqClass.Eq<RemoveBookShown> =
  EqClass.struct<RemoveBookShown>({
    _tag: S.Eq,
    id: S.Eq,
    title: NullableEq(S.Eq),
    inAppleBooks: B.Eq,
    inDrive: B.Eq,
    imported: B.Eq,
    inWeb: B.Eq,
  })

const MoveToDriveShownEq: EqClass.Eq<MoveToDriveShown> =
  EqClass.struct<MoveToDriveShown>({
    _tag: S.Eq,
    id: S.Eq,
    title: NullableEq(S.Eq),
    inAppleBooks: B.Eq,
  })

const BigDownloadShownEq: EqClass.Eq<BigDownloadShown> =
  EqClass.struct<BigDownloadShown>({
    _tag: S.Eq,
    id: S.Eq,
    at: NullableEq(PlaceEq),
    title: NullableEq(S.Eq),
    size: NullableEq(N.Eq),
    fromWeb: B.Eq,
  })

export const DialogShownEq: EqClass.Eq<DialogShown> = EqClass.fromEquals(
  (x, y) => {
    switch (x._tag) {
      case 'Settings':
        return y._tag === 'Settings' && SettingsShownEq.equals(x, y)
      case 'RemoveBook':
        return y._tag === 'RemoveBook' && RemoveBookShownEq.equals(x, y)
      case 'MoveToDrive':
        return y._tag === 'MoveToDrive' && MoveToDriveShownEq.equals(x, y)
      case 'BigDownload':
        return y._tag === 'BigDownload' && BigDownloadShownEq.equals(x, y)
      case 'Search':
        return y._tag === 'Search' && SearchShownEq.equals(x, y)
      case 'ImportBackup':
        return y._tag === 'ImportBackup' && ImportShownEq.equals(x, y)
      case 'AddFromUrl':
        return y._tag === 'AddFromUrl' && AddFromUrlShownEq.equals(x, y)
      case 'RenameBookmark':
        return y._tag === 'RenameBookmark' && RenameBookmarkShownEq.equals(x, y)
    }
  },
)

export interface DialogProps {
  dialog: DialogShown
  // A dialog, or a sheet from the bottom of a phone
  surface: Surface
  dispatch: Dispatcher<Msg>
}

export const DialogPropsEq: EqClass.Eq<DialogProps> =
  EqClass.struct<DialogProps>({
    dialog: DialogShownEq,
    surface: S.Eq,
    dispatch: EqAlways,
  })

// Profile first: who this reader is, sync and Google Drive, and About
const SETTINGS_TABS: { tab: SettingsTab; label: string }[] = [
  { tab: 'profile', label: 'Profile' },
  { tab: 'library', label: 'Library' },
  { tab: 'customize', label: 'Customize' },
]

type Send = { dispatch: Dispatcher<Msg> }

// A dialog of its own, drawn on the surface of its overlay
type OnSurface = Send & { surface: Surface }

const booksText = (count: number) => (count === 1 ? '1 book' : `${count} books`)

// Google Drive shows in full in the Cloud Library while it takes the books
// added
const driveCardOn = ({ connected, status }: DriveShown) =>
  driveTakesBooks(connected, status)

// The mark of the place chosen for new books, or the button that chooses
// another one: one place of the Library tab has the mark, a library folder
// or the folder of Google Drive
const newBooksView = (chosen: boolean, choose: () => void) =>
  chosen ? (
    <span className='bg-theme-panel text-theme-text-muted rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap'>
      Folder for new books
    </span>
  ) : (
    <button type='button' onClick={choose} className={BUTTON}>
      Use for new books
    </button>
  )

// The Local Library: the library folders, like the library folders of a
// game store: their books are read where they are, and one of them may take
// the books added, also while Google Drive is connected. The library keeps
// at least one folder, so the only one cannot be removed
const localLibraryView = ({
  dispatch,
  folders,
}: Send & { folders: FolderRow[] }) => {
  const last = folders.length === 1
  const count = folders.reduce((sum, row) => sum + row.count, 0)
  return settingsSectionView({
    title: 'Local Library',
    children: (
      <>
        <p className='text-theme-text-muted text-xs'>
          The EPUB and Kindle (MOBI, AZW3) files in these folders of this
          computer, and in their subfolders, read where they are (
          {booksText(count)}).
        </p>
        {folders.length > 0 && (
          <ul className='border-theme-line divide-theme-line flex flex-col divide-y rounded-lg border'>
            {folders.map(({ folder, count, addTo }) => (
              <li key={folder} className='flex items-center gap-2 px-3 py-2'>
                <span className='flex min-w-0 flex-1 flex-col'>
                  <span className='truncate text-sm' title={folder}>
                    {folderText(folder)}
                  </span>
                  <span className='text-theme-text-muted text-xs'>
                    {booksText(count)}
                    {inAppleBooks(folder) && ' · Apple Books'}
                  </span>
                </span>
                {newBooksView(addTo, () =>
                  dispatch({ _tag: 'SetAddTo', folder }),
                )}
                <button
                  type='button'
                  aria-label={`Remove ${folderText(folder)} from the library`}
                  title={
                    last
                      ? 'The only library folder cannot be removed'
                      : 'Remove from the library (its files stay where they are)'
                  }
                  disabled={last}
                  onClick={() => dispatch({ _tag: 'RemoveFolder', folder })}
                  className={clsx(
                    ICON_BUTTON,
                    'disabled:cursor-default disabled:hover:bg-transparent',
                  )}
                >
                  <IconX size='0.875rem' />
                </button>
              </li>
            ))}
          </ul>
        )}
        {last && (
          <p className='text-theme-text-muted text-xs'>
            There must be at least one library folder: add another one before
            removing this one.
          </p>
        )}
        <div className='flex flex-wrap gap-2'>
          <button
            type='button'
            onClick={() => dispatch({ _tag: 'AddFolder', from: 'folder' })}
            className={BUTTON}
          >
            <IconFolderPlus size='0.875rem' />
            Add a folder
          </button>
          <button
            type='button'
            onClick={() => dispatch({ _tag: 'AddFolder', from: 'apple-books' })}
            className={BUTTON}
          >
            <IconBrandApple size='0.875rem' />
            Add the Apple Books folder
          </button>
        </div>
        <p className='text-theme-text-muted text-xs'>
          Removing a folder from the library leaves its files where they are.
          Books bought in the Apple Books store are locked to it, and cannot be
          opened here.
        </p>
      </>
    ),
  })
}

// The library of a phone: the Documents folder of the app, which the Files
// app shows, in place of the library folders. While Google Drive takes
// books, it is one of the two places new books go to
const phoneLibraryView = ({
  dispatch,
  folders,
  cloud,
}: Send & { folders: FolderRow[]; cloud: boolean }) =>
  settingsSectionView({
    title: PHONE_FOLDER,
    children: (
      <>
        <p className='text-theme-text-muted text-xs'>
          The EPUB and Kindle files of the R7E Ebook Reader folder of the Files
          app, under {PHONE_FOLDER} (
          {booksText(folders.reduce((sum, row) => sum + row.count, 0))}). Add
          books with the + of the Books panel, which copies the books you pick,
          or put them in that folder from the Files app.
        </p>
        {cloud &&
          folders.map(({ folder, addTo }) => (
            <div key={folder} className='flex items-center gap-2'>
              <span className='flex-1 text-sm'>Files app, {PHONE_FOLDER}</span>
              {newBooksView(addTo, () =>
                dispatch({ _tag: 'SetAddTo', folder }),
              )}
            </div>
          ))}
      </>
    ),
  })

// The library of the web release: the books added from a URL, downloaded
// into the storage of this browser, and what the browser may do with them
const browserLibraryView = ({ web: { count, browser } }: { web: WebShown }) =>
  settingsSectionView({
    title: 'This browser',
    children: (
      <div className='flex flex-col gap-2 text-xs'>
        <p className='text-theme-text-muted'>
          In the browser the library is the books you add from a URL (
          {booksText(count)}). Each one is downloaded once into the storage of
          this browser, and read from there, offline too. Books of library
          folders and of Google Drive will be read in the desktop and iPhone
          apps, coming soon.
        </p>
        <p className='text-theme-text-muted'>
          {browser === null
            ? 'This browser does not tell whether it keeps them for good.'
            : browser.persisted
              ? 'This browser keeps them until you clear the data of this site.'
              : 'This browser may clear them when it runs short of space, or after weeks with no visit: it is asked to keep them once a book is downloaded.'}
        </p>
        <p className='text-theme-text-muted'>
          Clearing the data of this site deletes the downloaded copies: the
          books stay in your library and download again from their link. It also
          forgets your sync key in this browser, so keep a copy of it (Profile
          tab).
        </p>
      </div>
    ),
  })

// A line of the Cloud Library: where its books are, how many, and for the
// folder of the app, whether it takes new books
const cloudRowView = (
  label: string,
  hint: string,
  count: number,
  newBooks?: ReactNode,
) => (
  <li className='flex items-center gap-2 px-3 py-2'>
    <span className='flex min-w-0 flex-1 flex-col'>
      <span className='truncate text-sm'>{label}</span>
      <span className='text-theme-text-muted text-xs'>
        {booksText(count)} · {hint}
      </span>
    </span>
    {newBooks}
  </li>
)

// The Google Drive card of the Cloud Library while Drive takes books: its
// folder and the books imported. Connecting and disconnecting stay in the
// Profile tab, with the sync key that carries the connection to the other
// devices
const cloudDriveView = ({
  dispatch,
  drive: { status, email, count, imported, addTo, busy },
}: Send & { drive: DriveShown }) => (
  <div className={CARD}>
    {cardTitleView(<IconBrandGoogleDrive size='1rem' />, 'Google Drive')}
    <p className='text-xs'>
      {email === null ? (
        'Connected'
      ) : (
        <>
          Connected as <span className='font-semibold'>{email}</span>
        </>
      )}
    </p>
    <ul className='border-theme-line divide-theme-line flex flex-col divide-y rounded-lg border'>
      {cloudRowView(
        'R7E Ebook Reader folder',
        'In your Google Drive',
        count,
        newBooksView(addTo, () => dispatch({ _tag: 'SetAddToDrive' })),
      )}
      {cloudRowView(
        'Imported from elsewhere in your Drive',
        'Left where they are in your Drive, not copied into the folder',
        imported,
      )}
    </ul>
    {status?.error != null && (
      <p className='text-theme-danger text-xs'>{status.error}</p>
    )}
    {status?.canImport === true && (
      <button
        type='button'
        onClick={() => dispatch({ _tag: 'ImportFromDrive' })}
        disabled={busy}
        title='Pick EPUB and Kindle books anywhere in your Google Drive: they join the library where they are, with no copy'
        className={clsx(BUTTON, 'self-center disabled:opacity-50')}
      >
        <IconCloudDownload size='0.875rem' />
        Import from Google Drive
      </button>
    )}
    <p className='text-theme-text-muted text-xs'>
      {ON_PHONE
        ? 'Google Drive comes with your sync key, from a computer, where you connect it and import books from your Drive. Disconnect it in the Profile tab.'
        : 'Connect and disconnect Google Drive in the Profile tab, next to your sync key, which carries it to your other devices.'}
    </p>
  </div>
)

// Google Drive in the web release, which reads only books added from a URL
const DRIVE_IN_THE_APPS =
  'The books of your Google Drive will be read in the desktop and iPhone apps, coming soon: in the browser the library holds only books added from a URL.'

// The Google Drive card while Drive takes no books: one line pointing to
// the Profile tab, where it is connected, or saying this build has no
// Google client to use it with
const driveOffView = ({ status }: DriveShown) => (
  <div className={CARD}>
    {cardTitleView(<IconBrandGoogleDrive size='1rem' />, 'Google Drive')}
    <p className='text-theme-text-muted text-xs'>
      {ON_WEB
        ? DRIVE_IN_THE_APPS
        : status !== null && !status.available
          ? 'This build of the app cannot use Google Drive (it has no Google client to connect with).'
          : ON_PHONE
            ? 'Not connected: Google Drive comes with your sync key, from a computer where you connect it in the Profile tab.'
            : 'Not connected: connect it in the Profile tab, next to your sync key.'}
    </p>
  </div>
)

// The books added from a URL: how many, how many links no longer give the
// book, and the button that adds one, as the link button of the Books panel
const webLinksView = ({
  dispatch,
  web: { count, dead },
  keyOn,
}: Send & { web: WebShown; keyOn: boolean }) => (
  <div className={CARD}>
    {cardTitleView(<IconLink size='1rem' />, 'Web links')}
    <p className='text-xs'>
      {booksText(count)} · downloaded from their address on each device
    </p>
    {dead > 0 && (
      <p className='text-theme-danger flex items-center gap-1 text-xs'>
        <IconLinkOff size='0.875rem' aria-hidden className='shrink-0' />
        {dead === 1 ? '1 link no longer works' : `${dead} links no longer work`}
      </p>
    )}
    <button
      type='button'
      onClick={() => dispatch({ _tag: 'OpenAddFromUrl' })}
      className={clsx(BUTTON, 'self-center')}
    >
      <IconLink size='0.875rem' />
      Add from URL
    </button>
    <p className='text-theme-text-muted text-xs'>
      {keyOn
        ? 'Synced by their address through your sync key: the file itself is never uploaded.'
        : 'Create a sync account to get them on your other devices: they sync by their address, and the file itself is never uploaded.'}
    </p>
  </div>
)

// The Cloud Library: Google Drive, in full while it takes books, and the
// books added from a URL
const cloudLibraryView = ({
  dispatch,
  drive,
  web,
}: Send & { drive: DriveShown; web: WebShown }) =>
  settingsSectionView({
    title: 'Cloud Library',
    children: (
      <>
        {driveCardOn(drive)
          ? cloudDriveView({ dispatch, drive })
          : driveOffView(drive)}
        {webLinksView({ dispatch, web, keyOn: drive.keyOn })}
      </>
    ),
  })

// Where the books of the library come from: the folders of this computer,
// and the Cloud Library, Google Drive and the web
const libraryTabView = ({
  dispatch,
  shown,
}: Send & { shown: SettingsShown }) => (
  <div className='divide-theme-line flex flex-col divide-y'>
    {ON_WEB
      ? browserLibraryView({ web: shown.web })
      : ON_PHONE
        ? phoneLibraryView({
            dispatch,
            folders: shown.folders,
            cloud: driveCardOn(shown.drive),
          })
        : localLibraryView({ dispatch, folders: shown.folders })}
    {cloudLibraryView({ dispatch, drive: shown.drive, web: shown.web })}
  </div>
)

// Google Drive, storage for the books and never an account: connected once,
// its token kept in the box of the sync key, so the other devices of the
// key use it with no Google step. The email of its account is shown only so
// the user knows which Drive holds the books
const driveView = ({
  dispatch,
  drive: { status, connected, email, count, addTo, keyOn, busy },
}: Send & { drive: DriveShown }) => (
  <div className={CARD}>
    {cardTitleView(<IconBrandGoogleDrive size='1rem' />, 'Google Drive')}
    {ON_WEB ? (
      <p className='text-theme-text-muted text-xs'>{DRIVE_IN_THE_APPS}</p>
    ) : status !== null && !status.available ? (
      <p className='text-theme-text-muted text-xs'>
        Google Drive is not set up in this build of the app (it has no Google
        client to connect with).
      </p>
    ) : connected ? (
      <>
        {email !== null && (
          <p className='text-xs'>
            Connected as <span className='font-semibold'>{email}</span>
          </p>
        )}
        <p className='text-theme-text-muted text-xs'>
          {email === null ? 'Connected: your' : 'Your'} books are in the R7E
          Ebook Reader folder of your Google Drive (
          {count === 1 ? '1 book' : `${count} books`}),{' '}
          {addTo
            ? 'and books you add are uploaded there.'
            : ON_PHONE
              ? `and books you add go to the Files app, under ${PHONE_FOLDER} (chosen in the Library tab).`
              : 'and books you add go to the library folder chosen for them in the Library tab.'}{' '}
          Books imported from elsewhere in your Drive stay where they are.{' '}
          {keyOn
            ? 'Every device of your sync key reads them, with no Google sign in of its own.'
            : 'Create a sync account to read them on your other devices, with no Google sign in of their own.'}
        </p>
        {ON_PHONE && (
          <p className='text-theme-text-muted text-xs'>
            To connect another Google Drive or import books from elsewhere in
            your Drive, use a computer of your sync key.
          </p>
        )}
        {status?.error != null && (
          <p className='text-theme-danger text-xs'>{status.error}</p>
        )}
        <div className='flex flex-wrap justify-center gap-2'>
          {status?.canImport === true && (
            <button
              type='button'
              onClick={() => dispatch({ _tag: 'ImportFromDrive' })}
              disabled={busy}
              title='Pick EPUB and Kindle books anywhere in your Google Drive: they join the library where they are, with no copy'
              className={clsx(BUTTON, 'disabled:opacity-50')}
            >
              <IconCloudDownload size='0.875rem' />
              Import from Google Drive
            </button>
          )}
          <button
            type='button'
            onClick={() => dispatch({ _tag: 'DisconnectDrive' })}
            title='Every device of your sync key stops using Google Drive; the books stay in your Drive'
            className={BUTTON}
          >
            Disconnect on every device
          </button>
        </div>
      </>
    ) : ON_PHONE ? (
      <p className='text-theme-text-muted text-xs'>
        Keep your books in a folder of your own Google Drive, read on every
        device of your sync key: connect Google Drive in the app on a computer,
        then join its sync key here (Sync, above). This iPhone then lists and
        reads the books of your Drive, with no Google sign in of its own.
      </p>
    ) : (
      <>
        <p className='text-theme-text-muted text-xs'>
          Keep your books in a folder of your own Google Drive, read on every
          device of your sync key. Google Drive is only storage, not an account:
          the app asks only for the files it makes and the books you pick for
          it, and the access goes into your sync key, encrypted. It shows the
          email of the account only so you know which Drive is connected.
        </p>
        <button
          type='button'
          onClick={() => dispatch({ _tag: 'ConnectDrive' })}
          disabled={busy}
          className={clsx(SOLID, 'self-center disabled:opacity-50')}
        >
          {busy
            ? 'Waiting for Google in your browser…'
            : 'Connect Google Drive'}
        </button>
      </>
    )}
  </div>
)

// A backup of the reader: what the file holds and leaves out, then its
// buttons, the file picked and saved by the app
const backupSectionView = ({ dispatch }: Send) =>
  settingsSectionView({
    title: 'Import and export',
    children: backupView({
      texts: BACKUP_TEXTS,
      importWith: {
        _tag: 'App',
        onImport: () => dispatch({ _tag: 'ImportBackup' }),
      },
      onExport: () => dispatch({ _tag: 'ExportBackup' }),
    }),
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

// What is yours and goes with you: who this reader is, then sync (the sync
// key, which is the account: no login, everything it carries encrypted on
// this device, `doc/account-model.md`) and Google Drive, then About, as in
// the Profile tab of the RSS reader, with import and export after the
// profile. With no sync account there is no profile: sync comes first, to
// create one or join one, then import and export
const profileTabView = ({
  dispatch,
  shown,
}: Send & { shown: SettingsShown }) => (
  <div className='divide-theme-line flex flex-col divide-y'>
    {shown.profile !== null &&
      settingsSectionView({
        title: 'Profile',
        children: (
          <ProfileContentMemo
            profile={shown.profile}
            appName={APP_NAME}
            hint='Names the window (in the Window menu on a Mac), to tell your readers apart (one for work, one for personal).'
            dispatch={(msg) => dispatch({ _tag: 'Profile', msg })}
          />
        ),
      })}
    {shown.profile !== null && backupSectionView({ dispatch })}
    {settingsSectionView({
      title: 'Sync',
      children: (
        <>
          <p className='text-theme-text-muted text-xs'>
            The sync key carries your account to all your devices: the profile,
            Google Drive, where you are in your books of Drive and the chapters
            read, the settings of the account, the reader settings of each kind
            of device (phones and computers) and the settings of each device.
          </p>
          <div className='flex flex-col gap-3'>
            {syncKeyView({
              model: shown.sync,
              dispatch: (msg) => dispatch({ _tag: 'Sync', msg }),
              onSyncNow: () => dispatch({ _tag: 'SyncNow' }),
              texts: SYNC_TEXTS,
            })}
            {driveView({ dispatch, drive: shown.drive })}
            {shown.devices === null
              ? null
              : devicesView({
                  shown: shown.devices,
                  pages: true,
                  contents: true,
                  dispatch: (msg) => dispatch({ _tag: 'SettingsSync', msg }),
                })}
          </div>
        </>
      ),
    })}
    {shown.profile === null && backupSectionView({ dispatch })}
    {settingsSectionView({
      title: 'About',
      children: aboutView({
        app: { version: APP_VERSION, commit: APP_COMMIT, builtAt: BUILD_DATE },
        appFormat: CURRENT_SCHEMA_VERSION,
        worker: shown.workerVersion,
        workerFormat: SNAPSHOT_VERSION,
      }),
    })}
  </div>
)

const settingsTabView = ({
  dispatch,
  shown,
}: Send & { shown: SettingsShown }) => {
  switch (shown.tab) {
    case 'profile':
      return profileTabView({ dispatch, shown })
    case 'library':
      return libraryTabView({ dispatch, shown })
    case 'customize':
      return (
        <ThemeSettingsMemo
          theme={shown.theme}
          readerHint='The reader and the table of contents have their own, the text size in the Aa of the header of the reader.'
          systemDark={shown.systemDark}
          contents
          dispatch={(msg) => dispatch({ _tag: 'Theme', msg })}
        />
      )
  }
}

// The settings of the app: the profile, the library and the look,
// a tab each
const settingsDialogView = ({
  dispatch,
  surface,
  shown,
}: OnSurface & { shown: SettingsShown }) =>
  settingsDialogShellView({
    surface,
    tabs: SETTINGS_TABS,
    current: shown.tab,
    onTab: (tab) => dispatch({ _tag: 'ShowSettingsTab', tab }),
    onClose: () => dispatch({ _tag: 'CloseDialog' }),
    content: settingsTabView({ dispatch, shown }),
  })

const removeBookDialogView = ({
  dispatch,
  surface,
  shown: { id, title, inAppleBooks: apple, inDrive, imported, inWeb },
}: OnSurface & { shown: RemoveBookShown }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  // A book of the web leaves the library as one picked in Drive does
  const leaves = imported || inWeb
  return dialogOnView(surface, {
    title: leaves
      ? 'Remove this book from the library?'
      : inDrive
        ? 'Move this book to the trash of Google Drive?'
        : ON_PHONE
          ? 'Delete this book?'
          : 'Move this book to the Trash?',
    description: inWeb
      ? `${title ?? 'This book'} leaves the library of every device of your sync key, and the copies they downloaded are deleted. Nothing changes on the web: add it again from its link to read it here.`
      : imported
        ? `${title ?? 'This book'} leaves the library of every device of your sync key, and stays where it is in your Google Drive. Import it again to read it here.`
        : inDrive
          ? `${title ?? 'This book'} goes to the trash of your Google Drive, where you can take it back from, and leaves every device of your sync key.`
          : ON_PHONE
            ? `${title ?? 'This book'} is deleted from this iPhone, and from the Files app.`
            : `${title ?? 'This book'} goes to the Trash, where you can take it back from.${apple ? ' It is in the folder of Apple Books, so it leaves Apple Books too.' : ''}`,
    onClose: close,
    actions: (
      <>
        <button type='button' onClick={close} className={BUTTON}>
          Keep it
        </button>
        <button
          type='button'
          // The answer that changes something waits for a choice
          autoFocus
          data-autofocus=''
          onClick={() => dispatch({ _tag: 'RemoveBook', id })}
          className={clsx(BUTTON, 'text-theme-danger')}
        >
          <IconTrash size='0.875rem' />
          {leaves
            ? 'Remove from the library'
            : ON_PHONE
              ? 'Delete'
              : 'Move to the Trash'}
        </button>
      </>
    ),
  })
}

// A book of a library folder moved to Google Drive, with its place and the
// chapters read
const moveToDriveDialogView = ({
  dispatch,
  surface,
  shown: { id, title, inAppleBooks: apple },
}: OnSurface & { shown: MoveToDriveShown }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  return dialogOnView(surface, {
    title: 'Move this book to Google Drive?',
    description: `${title ?? 'This book'} is uploaded to the R7E Ebook Reader folder of your Google Drive, where every device of your sync key reads it, with the place you reached and the chapters you read. ${ON_PHONE ? 'Its file on this iPhone is then deleted, as the book stays in your Drive.' : `Its file here then goes to the Trash, where you can take it back from.${apple ? ' It is in the folder of Apple Books, so it leaves Apple Books too.' : ''}`}`,
    onClose: close,
    actions: (
      <>
        <button type='button' onClick={close} className={BUTTON}>
          Keep it here
        </button>
        <button
          type='button'
          autoFocus
          data-autofocus=''
          onClick={() => dispatch({ _tag: 'MoveToDrive', id })}
          className={BUTTON}
        >
          <IconCloudUpload size='0.875rem' />
          Move to Google Drive
        </button>
      </>
    ),
  })
}

// A large book of Drive on a phone, downloaded only once the user says so:
// it takes long, and much of the room of the phone
const bigDownloadDialogView = ({
  dispatch,
  surface,
  shown: { id, at, title, size, fromWeb },
}: OnSurface & { shown: BigDownloadShown }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  return dialogOnView(surface, {
    title: 'Download this book now?',
    description: `${title ?? 'This book'} is ${size === null ? 'large' : `${megabytes(size)} MB`}. It is downloaded from ${fromWeb ? 'the web' : 'Google Drive'} once and kept on this iPhone, to read offline after. A large download takes a while, longer on a cellular connection.`,
    onClose: close,
    actions: (
      <>
        <button type='button' onClick={close} className={BUTTON}>
          Not now
        </button>
        <button
          type='button'
          autoFocus
          data-autofocus=''
          onClick={() => dispatch({ _tag: 'DownloadBook', id, at })}
          className={BUTTON}
        >
          <IconCloudDownload size='0.875rem' />
          Download
        </button>
      </>
    ),
  })
}

// A book added from the `https` address of an EPUB file, which the app
// downloads at once: refused with why (not `https`, a host of this device
// or its network, not an EPUB book)
const addFromUrlDialogView = ({
  dispatch,
  surface,
  shown: { url, adding },
}: OnSurface & { shown: AddFromUrlShown }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  const busy = adding._tag === 'Adding'
  return dialogOnView(surface, {
    title: 'Add a book from a URL',
    description:
      'The https address of an EPUB or Kindle (MOBI, AZW3) file, such as a book of Project Gutenberg or Standard Ebooks, or the share link of such a file on Google Drive shared with Anyone with the link. Every device of your sync key gets the book, and downloads it when it is first opened.',
    onClose: close,
    children: (
      <form
        className='flex flex-col gap-3'
        onSubmit={(event) => {
          event.preventDefault()
          dispatch({ _tag: 'AddFromUrlSubmitted' })
        }}
      >
        <input
          type='text'
          inputMode='url'
          autoComplete='off'
          autoCapitalize='off'
          spellCheck={false}
          // The dialog opens to type in it
          autoFocus
          data-autofocus=''
          aria-label='The address of an EPUB or Kindle book'
          placeholder='An EPUB or Kindle address, or a Drive share link'
          value={url}
          // Read only while the app downloads it, not disabled, so the
          // focus stays in the field and its refusal can be typed over
          readOnly={busy}
          aria-busy={busy}
          onChange={(event) =>
            dispatch({ _tag: 'AddFromUrlChanged', url: event.target.value })
          }
          className={clsx(
            'border-theme-line focus:border-theme-text-muted rounded-md border bg-transparent px-3 py-2 text-sm outline-none',
            busy && 'opacity-60',
          )}
        />
        {adding._tag === 'Failed' && (
          <p role='alert' className='text-theme-danger text-center text-xs'>
            {adding.error}
          </p>
        )}
        <div className='flex justify-center gap-2'>
          {/* The download goes on once the dialog is closed, and the book
              is added when it ends */}
          <button type='button' onClick={close} className={BUTTON}>
            {busy ? 'Close' : 'Cancel'}
          </button>
          <button
            type='submit'
            disabled={busy || url.trim() === ''}
            className={clsx(BUTTON, 'disabled:opacity-50')}
          >
            <IconLink size='0.875rem' />
            {busy ? 'Downloading…' : 'Add'}
          </button>
        </div>
      </form>
    ),
  })
}

// The name of a bookmark, which shows in the list in place of its words;
// an empty name shows its words again
const renameBookmarkDialogView = ({
  dispatch,
  surface,
  shown: { name, words },
}: OnSurface & { shown: RenameBookmarkShown }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  return dialogOnView(surface, {
    title: 'Rename bookmark',
    description:
      'The name shows in the list of bookmarks. Leave it empty to show the words of the place again.',
    onClose: close,
    children: (
      <form
        className='flex flex-col gap-3'
        onSubmit={(event) => {
          event.preventDefault()
          dispatch({ _tag: 'BookmarkRenamed' })
        }}
      >
        <input
          type='text'
          autoComplete='off'
          autoFocus
          data-autofocus=''
          aria-label='The name of the bookmark'
          placeholder={words}
          value={name}
          onChange={(event) =>
            dispatch({ _tag: 'BookmarkNameChanged', name: event.target.value })
          }
          className='border-theme-line focus:border-theme-text-muted rounded-md border bg-transparent px-3 py-2 text-sm outline-none'
        />
        <div className='flex justify-center gap-2'>
          <button type='button' onClick={close} className={BUTTON}>
            Cancel
          </button>
          <button type='submit' className={BUTTON}>
            Rename
          </button>
        </div>
      </form>
    ),
  })
}

// What a search counts and leaves out
const SEARCH_TEXTS: SearchTexts = {
  everything: 'Every book',
  sourceOne: 'book',
  sourceMany: 'books',
  // A book of Google Drive or of the web not downloaded here, or a file
  // that cannot be read since the last scan
  skippedOne: 'book searched by its title only',
  skippedMany: 'books searched by their title only',
}

// The search of the books, by title, content or both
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
    case 'RemoveBook':
      return removeBookDialogView({ dispatch, surface, shown: dialog })
    case 'MoveToDrive':
      return moveToDriveDialogView({ dispatch, surface, shown: dialog })
    case 'BigDownload':
      return bigDownloadDialogView({ dispatch, surface, shown: dialog })
    case 'Search':
      return searchDialogView({ dispatch, surface, shown: dialog })
    case 'ImportBackup':
      return importBackupDialogView({ dispatch, surface, shown: dialog })
    case 'AddFromUrl':
      return addFromUrlDialogView({ dispatch, surface, shown: dialog })
    case 'RenameBookmark':
      return renameBookmarkDialogView({ dispatch, surface, shown: dialog })
  }
}

export const DialogMemo = memo(DialogView, DialogPropsEq.equals)

// The book a dialog asks about: its title, or its file name before it is
// read, and whether it is in the folder of Apple Books
const bookAskedOf = (model: Model, id: string) => {
  const file = model.library?.files.find((each) => each.id === id)
  return {
    title:
      model.books.find((book) => book.id === id)?.title ??
      file?.fileName ??
      null,
    inAppleBooks: file !== undefined && inAppleBooks(file.folder),
    inDrive: file?.source === 'drive',
    imported: file?.imported === true,
    inWeb: file?.source === 'web',
  }
}

// The words of a bookmark, which show while its name is empty
const bookmarkWordsOf = (model: Model, book: string, id: string): string => {
  const kept = model.books.find((each) => each.id === book)
  return kept === undefined ? '' : (bookmarkOf(kept.bookmarks, id)?.words ?? '')
}

// What the dialog shows of the model, also while it slides away, none
// when no dialog shows
export const dialogShown = (model: Model): DialogShown | null => {
  const dialog: Dialog | null = itemOf(model.dialog)
  switch (dialog?._tag) {
    case undefined:
      return null
    case 'Settings': {
      const settings = model.library?.settings ?? null
      const files = model.library?.files ?? []
      const connected = model.drive.token !== null
      const status = model.library?.drive ?? null
      // One place takes new books: Drive when chosen and taking books, else
      // the folder for new books
      const toDrive = driveTakesNewBooks(settings, connected, status)
      return {
        ...dialog,
        profile: model.profile,
        sync: model.sync,
        theme: model.theme,
        workerVersion: model.workerVersion,
        systemDark: systemIsDark(),
        folders: (settings?.folders ?? []).map((folder) => ({
          folder,
          count: files.filter((file) => file.folder === folder).length,
          addTo: !toDrive && settings?.addTo === folder,
        })),
        drive: {
          status,
          connected,
          email: emailOf(model.drive),
          // The books of the folder; imported ones stay where they are
          count: files.filter(
            (file) => file.source === 'drive' && !file.imported,
          ).length,
          imported: files.filter((file) => file.imported).length,
          addTo: toDrive,
          keyOn: model.sync._tag === 'KeyOn',
          busy: model.driveBusy,
        },
        web: {
          count: webBooksOf(model.web).length,
          dead: webBooksOf(model.web).filter((book) =>
            isDeadLink(model.web, book.id),
          ).length,
          browser: model.library?.browser ?? null,
        },
        devices: devicesShownOf(
          model.settingsSync,
          model.sync._tag === 'KeyOn',
        ),
      }
    }
    case 'RemoveBook':
      return { ...dialog, ...bookAskedOf(model, dialog.id) }
    case 'MoveToDrive': {
      const { title, inAppleBooks: apple } = bookAskedOf(model, dialog.id)
      return { ...dialog, title, inAppleBooks: apple }
    }
    case 'BigDownload':
      return {
        ...dialog,
        // Its file name before it is read, as the row shows it
        title:
          bookAskedOf(model, dialog.id).title?.replace(/\.epub$/i, '') ?? null,
        size:
          model.library?.files.find((file) => file.id === dialog.id)?.size ??
          null,
        fromWeb:
          model.library?.files.find((file) => file.id === dialog.id)?.source ===
          'web',
      }
    case 'Search':
      return {
        ...dialog,
        search: model.search,
        sources: searchSources(model),
      }
    case 'ImportBackup':
      return {
        _tag: 'ImportBackup',
        exportedAt: dialog.backup.exportedAt,
        summary: backupSummary(dialog.backup),
        confirm: dialog.confirm,
        synced: model.sync._tag === 'KeyOn',
      }
    case 'AddFromUrl':
      return dialog
    case 'RenameBookmark':
      return {
        _tag: 'RenameBookmark',
        name: dialog.name,
        words: bookmarkWordsOf(model, dialog.book, dialog.id),
      }
  }
}
