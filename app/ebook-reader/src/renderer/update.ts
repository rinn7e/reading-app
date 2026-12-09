/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as Drawer from '@rinn7e/tea-cup-drawer'
import {
  BARS_SHOWN,
  type BarsModel,
  type BarsMsg,
  barsUpdate,
} from 'reader-ui/layout/bars'
import {
  type LayoutMsg,
  initLayout,
  isFocused,
  isPageShown,
  layoutSaved,
  layoutUpdate,
  openFloatingOf,
  phonePanelOf,
  screenOf,
  storedLayoutOf,
} from 'reader-ui/layout/layout'
import {
  type OverlayMsg,
  ScreenEq,
  initOverlay,
  isOverlayClosed,
  overlayUpdate,
  readScreen,
} from 'reader-ui/overlay/overlay'
import { accountProfileMsg } from 'reader-ui/profile/account'
import {
  type ProfileState,
  loadProfile,
  profileUpdate,
} from 'reader-ui/profile/profile'
import { profileEntryOf, syncedProfileMsg } from 'reader-ui/profile/sync'
import {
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
  backupError,
  backupFileName,
  backupSettingsOf,
  backupText,
  deviceToTake,
  saveFile,
} from 'reader-ui/sync/backup'
import {
  AccountDeletedError,
  pullSnapshot,
  pushSnapshot,
} from 'reader-ui/sync/remote'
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
  EMPTY_SETTINGS_SYNC,
  type Settings,
  type SettingsBox,
  type SettingsSyncStep,
  applySettingsBox,
  canonicalJson,
  changedSettings,
  freshSettingsSync,
  loadSettingsSync,
  makeDeviceCmd,
  readingDefaultsOf,
  saveSettingsSyncCmd,
  settingsBoxOf,
  settingsSyncUpdate,
  startKindOf,
  withUnpicked,
} from 'reader-ui/sync/settings'
import {
  type SyncModel,
  type SyncMsg,
  initSync,
  isLastSyncDue,
  syncUpdate,
} from 'reader-ui/sync/sync'
import { ThemeModelEq, loadTheme, themeUpdate } from 'reader-ui/theme/theme'
import {
  NO_TOAST,
  type ToastMsg,
  showToast,
  toastUpdate,
} from 'reader-ui/toast/toast'
import { NO_TOOLTIP, tooltipUpdate } from 'reader-ui/tooltip/tooltip'
import { Cmd, type Dispatcher, Task, Time } from 'tea-cup-fp'

import {
  DOWNLOAD_CANCELLED,
  type LibraryFile,
  type LibraryState,
  type WebBookRef,
} from '../shared/api'
import {
  type ActionsMsg,
  type RowActionMsg,
  hasNoHover,
  initActions,
} from './actions'
import {
  APP_NAME,
  APP_READING_DEFAULTS,
  LAYOUT,
  ON_PHONE,
  PROFILE_ENV,
  type Panel,
  SHARE_BASE,
  STORE,
} from './app'
import {
  type PageCounts,
  countsOf,
  isBigBook,
  layoutKeyOf,
  loadPageCounts,
  savePageCounts,
  uncountedChapter,
  withCount,
} from './book-pages'
import {
  type Bookmarks,
  NO_BOOKMARKS,
  bookmarkOf,
  shownBookmarks,
  withBookmark,
  withBookmarkName,
  withoutBookmark,
} from './bookmark'
import { asksBeforeDownload, needsDownload } from './download'
import {
  type DriveConnection,
  NO_DRIVE,
  emailOf,
  loadDrive,
  sameDrive,
  saveDrive,
  withEmail,
} from './drive'
import { addDropped, readDropped } from './drop'
import {
  type Epub,
  addedChapters,
  chapterContent,
  chapterOf,
  freeImages as freeImagesOf,
  openEpub,
  readSectionLabels,
  shownContents,
  sourceOf,
  withSectionLabels,
} from './epub/epub'
import { loadClosedGroups, saveClosedGroups, toggledGroups } from './group'
import {
  type Book,
  CONTENTS_TOP,
  type Position,
  READ_AT,
  START,
  chapterCountsOf,
  contentsTargetOf,
  isChapterRead,
  lastReadEntryOf,
  loadLibrary,
  saveLibrary,
  withBookRead,
  withChapterRead,
  withContentsScroll,
  withFollowedBooks,
  withPlace,
} from './library'
import { pageOnScreen, progressOfPage, scrollOnScreen } from './pages'
import { referenceKey, referenceText } from './reference'
import { type Found, type FoundAt, searchEnvOf, searchSources } from './search'
import {
  type KeptSections,
  loadKeptSections,
  saveKeptSections,
  sectionLabelsOf,
  withSectionLabelsKept,
} from './sections'
import { EBOOK_SCHEMA } from './storage/schema'
import { type EbookBackup, readEbookBackup } from './sync/backup'
import {
  EMPTY_SNAPSHOT,
  type Snapshot,
  booksOf,
  isSyncedId,
  mergeSnapshots,
  sameSnapshot,
  snapshotOf,
} from './sync/snapshot'
import { SYNC_ENV, SYNC_SERVER } from './sync/sync'
import {
  type Counting,
  DIALOG_OVERLAY,
  type Dialog,
  type Model,
  type Msg,
  type Neighbour,
  type OpenBook,
  type Place,
  type Target,
  dialogOf,
  openBookOf,
  openIdOf,
} from './type'
import {
  type AppUrl,
  FIRST_ENTRY,
  type HistoryPlace,
  type PhonePage,
  type UrlWrite,
  decodeAppUrl,
  entryWrites,
  historyAfter,
  historyLanded,
  historyOnLoad,
  keepLastOpen,
  loadLastOpen,
  placeTextOf,
  shareLinkOf,
  sharedUrlOf,
  startUrlOf,
  urlWriteOf,
} from './url'
import { deployedWorkerVersion } from './version'
import {
  type CopiedLink,
  EMPTY_WEB,
  type WebLibrary,
  bookIdOf,
  checkBookUrl,
  copiedAbout,
  isDeadLinkError,
  isWebId,
  loadWeb,
  mergeWeb,
  sameWeb,
  saveWeb,
  urlOf,
  webBooksOf,
  withLink,
  withWebBook,
  withoutWebBook,
} from './web'

// The ebook reader: the library on the left, the book open in the middle,
// its contents on the right. Side effects are `Cmd`s

// The place reached in a book is kept once the scrolling stops for this long
export const POSITION_DELAY_MS = 1000
// When a sync runs: shared with the RSS reader (`reader-ui/sync/run`)
export { SYNC_EVERY_MS } from 'reader-ui/sync/run'

const SYNC_OFF: SyncModel = {
  _tag: 'Off',
  joinKey: '',
  joinError: null,
  confirmReplace: false,
  leaving: { _tag: 'None' },
}

// The bars of every page of a phone, shown
const ALL_BARS_SHOWN: Record<Panel, BarsModel> = {
  books: BARS_SHOWN,
  toc: BARS_SHOWN,
  content: BARS_SHOWN,
}

export const modelWith = (
  books: Book[] = [],
  sync: SyncModel = SYNC_OFF,
  drive: DriveConnection = NO_DRIVE,
  profile: ProfileState = null,
  web: WebLibrary = EMPTY_WEB,
  startKind: DeviceKind = 'computer',
): Model => ({
  layout: initLayout(LAYOUT, STORE, readScreen()),
  reading: initReading(STORE, APP_READING_DEFAULTS[startKind]),
  theme: loadTheme(STORE),
  profile,
  settingsSync: EMPTY_SETTINGS_SYNC,
  startKind,
  library: null,
  books,
  closedGroups: [],
  pageCounts: [],
  sections: [],
  unreadable: {},
  opening: { _tag: 'None' },
  dialog: initOverlay(DIALOG_OVERLAY),
  search: initSearch(null),
  readingTitles: 0,
  downloads: {},
  scanSeq: 0,
  notice: null,
  copiedReference: null,
  toast: NO_TOAST,
  tooltip: NO_TOOLTIP,
  positionSeq: 0,
  contentsSeq: 0,
  contentsJump: null,
  tocTab: 'contents',
  outdated: false,
  history: FIRST_ENTRY,
  sync,
  syncSeq: 0,
  drive,
  web,
  addingUrls: [],
  sharing: null,
  driveBusy: false,
  workerVersion: { _tag: 'Unknown' },
  touch: false,
  actions: initActions(),
  bars: ALL_BARS_SHOWN,
})

// Whether the device has no hover, asked once: a phone or a tablet stays
// one, and a mouse plugged into one keeps the long press
const touchCheckCmd: Cmd<Msg> = Task.perform(
  Task.succeed(null).map(hasNoHover),
  (touch): Msg => ({ _tag: 'TouchChecked', touch }),
)

// With sync on, the window starts with a sync, which brings the changes the
// other devices made meanwhile
export const init = (): [Model, Cmd<Msg>] => {
  const drive = loadDrive(STORE)
  const web = loadWeb(STORE)
  const sync = initSync(SYNC_ENV)
  const settingsSync = loadSettingsSync(STORE)
  // The kind of this device, decided once: a new reader starts from the
  // reading settings of its kind, and its id is made with it
  const startKind = startKindOf(settingsSync)
  const fresh = modelWith(
    loadLibrary(STORE),
    sync,
    drive,
    // The profile of the sync account, none without one
    loadProfile(PROFILE_ENV, sync._tag === 'KeyOn'),
    web,
    startKind,
  )
  const [model, cmd] = toLibrary(
    {
      ...fresh,
      closedGroups: loadClosedGroups(STORE),
      pageCounts: loadPageCounts(STORE),
      sections: loadKeptSections(STORE),
      settingsSync,
      // A mode kept here that no user picked, the default of an earlier
      // release, shows the default of this one
      reading: withUnpicked(
        settingsSync,
        fresh.reading,
        APP_READING_DEFAULTS[startKind],
      ),
      // What the clearing of this device left to say (the account of its
      // sync key deleted on another device)
      notice: takeStartNotice(EBOOK_SCHEMA),
    },
    // The app reaches Drive with the token of this device, and lists the
    // books of the web of the library
    async () => {
      await window.books.useWebBooks(webBooksOf(web), [])
      return withDrive(drive.token)
    },
  )
  const [synced, syncCmd] = startSync(model)
  return [
    synced,
    Cmd.batch([
      cmd,
      syncCmd,
      touchCheckCmd,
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

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

const failed =
  (what: string) =>
  (error: unknown): Msg => ({
    _tag: 'Failed',
    error: `${what} (${errorText(error)})`,
  })

const doneOrFailed =
  (what: string) =>
  (result: { match: <R>(ok: () => R, err: (e: unknown) => R) => R }): Msg =>
    result.match<Msg>(() => ({ _tag: 'NoOp' }), failed(what))

// The library, once the app uses the token of Drive given
const withDrive = async (token: string | null): Promise<LibraryState> => {
  await window.books.useDrive(token)
  return window.books.library()
}

// The email of the account of a connection kept before it was asked, read
// by the app from Drive (once per token) for the token it uses; asked once
// a scan answered, so the app uses the token of the connection by then,
// and none asked for a connection that has one, or none
const driveEmailCmd = (drive: DriveConnection): Cmd<Msg> => {
  const token = drive.token
  return token === null || emailOf(drive) !== null
    ? Cmd.none()
    : Task.attempt(
        Task.fromPromise(() => window.books.driveEmail(token)),
        (result) =>
          result.match<Msg>(
            (email) => ({ _tag: 'DriveEmailRead', token, email }),
            () => ({ _tag: 'NoOp' }),
          ),
      )
}

const saveDriveCmd = (drive: DriveConnection): Cmd<Msg> =>
  Task.attempt(
    Task.fromLambda(() => saveDrive(STORE, drive)),
    doneOrFailed('Could not keep the connection of Google Drive'),
  )

const saveWebCmd = (web: WebLibrary): Cmd<Msg> =>
  Task.attempt(
    Task.fromLambda(() => saveWeb(STORE, web)),
    doneOrFailed('Could not keep the books of the web'),
  )

// The books of the web as they are after a change (added, removed, its
// link found working or not, a sync): kept, and when the library changed
// the app lists it and deletes the copies of the books removed, so do the
// other devices once it syncs (`changed`, a change of this device)
const withWebLibrary = (
  model: Model,
  web: WebLibrary,
  changed: boolean,
): [Model, Cmd<Msg>] => {
  if (sameWeb(web, model.web)) {
    return [model, Cmd.none()]
  }
  const [asked, cmd] =
    JSON.stringify(webBooksOf(web)) === JSON.stringify(webBooksOf(model.web))
      ? [{ ...model, web }, Cmd.none<Msg>()]
      : giveWebBooks({ ...model, web })
  const step: [Model, Cmd<Msg>] = [asked, Cmd.batch([saveWebCmd(web), cmd])]
  return changed ? syncSoon(step) : step
}

// Two lists of books alike, whatever the order of the books and of the
// fields of each, so two tabs never write back and forth
const sameBooks = (a: Book[], b: Book[]): boolean => {
  const sorted = (books: Book[]) =>
    canonicalJson([...books].sort((x, y) => (x.id < y.id ? -1 : 1)))
  return sorted(a) === sorted(b)
}

// The books of the web another tab stored, merged with the ones here: the
// app (the browser) lists them, as a change of this tab does, but they are
// not synced (the tab that changed them does)
const followWeb = (model: Model, web: WebLibrary): [Model, Cmd<Msg>] =>
  sameWeb(web, model.web)
    ? [model, Cmd.none()]
    : JSON.stringify(webBooksOf(web)) === JSON.stringify(webBooksOf(model.web))
      ? [{ ...model, web }, Cmd.none()]
      : giveWebBooks({ ...model, web })

// The books of the web given to the app, the one owner of the list being
// this window, with the addresses being added, then the library as it is
const giveWebBooks = (model: Model): [Model, Cmd<Msg>] => {
  const books = webBooksOf(model.web)
  const adding = model.addingUrls
  return toLibrary(model, async () => {
    await window.books.useWebBooks(books, adding)
    return window.books.library()
  })
}

// Adds a book from a URL: the app downloads it and keeps it only when it
// is an EPUB book. The download of a share link tells how far it is, as
// the download of the book `id` (`DownloadProgressed`)
class AddFromUrlCmd extends Cmd<Msg> {
  constructor(
    private readonly url: string,
    private readonly id: string | null = null,
  ) {
    super()
  }

  execute(dispatch: Dispatcher<Msg>): void {
    const { url, id } = this
    window.books
      .addFromUrl(url, (progress) => {
        if (id !== null) {
          dispatch({ _tag: 'DownloadProgressed', id, progress })
        }
      })
      .then(
        (book) => dispatch({ _tag: 'AddedFromUrl', url, book, at: Date.now() }),
        (error: unknown) =>
          dispatch({ _tag: 'AddFromUrlFailed', url, error: errorText(error) }),
      )
  }
}

// --- A share link (`shareLinkOf` of `src/renderer/url.ts`)

// The window opened on a share link: its URL is checked as Add from URL
// checks one, and a link refused shows the library with why, adding
// nothing. Then the id of its book is worked out (`SharedLinkRead`)
export const startShare = (model: Model, text: string): [Model, Cmd<Msg>] => {
  const checked = checkBookUrl(text)
  if (checked._tag === 'Refused') {
    return [
      { ...model, notice: `Could not add the shared book (${checked.error})` },
      Cmd.none(),
    ]
  }
  const url = checked.url
  return [
    { ...model, sharing: { _tag: 'Naming', url } },
    Task.attempt(
      Task.fromPromise(() => bookIdOf(url)),
      (result) =>
        result.match<Msg>(
          (id) => ({ _tag: 'SharedLinkRead', url, id }),
          (error) => ({
            _tag: 'AddFromUrlFailed',
            url,
            error: errorText(error),
          }),
        ),
    ),
  ]
}

// The place a book of a share link opens at: its start
const SHARED_START: Place = { chapter: 0, target: { _tag: 'Top' } }

// The id of the book of the share link is known: a book of the library
// opens where it was left, with no second copy; another is downloaded and
// added as Add from URL adds one, its progress shown in the Reader, then
// opened at its start
const sharedLinkRead = (
  model: Model,
  url: string,
  id: string,
): [Model, Cmd<Msg>] => {
  if (model.sharing?.url !== url) {
    return [model, Cmd.none()]
  }
  // Shown at once, as a start from the URL is: the link was read a moment
  // after the window opened
  if (urlOf(model.web, id) !== null) {
    return showPlace(
      { ...model, sharing: null },
      { book: { id, at: null }, page: null },
      true,
    )
  }
  const adding: Model = {
    ...model,
    sharing: { _tag: 'Adding', url, id },
    opening: { _tag: 'Opening', id, at: SHARED_START },
    downloads: {
      ...model.downloads,
      [id]: { _tag: 'Downloading', received: 0, total: null },
    },
    // The app keeps its copy while it is being added
    addingUrls: [...model.addingUrls, url],
  }
  return andThen(
    andThen(
      withBars(
        [adding, Cmd.batch([freeImages(model), new AddFromUrlCmd(url, id)])],
        'content',
        { _tag: 'Show' },
      ),
      giveWebBooks,
    ),
    (shown) => showOnPhone(shown, 'content', true),
  )
}

// The book of the share link is added: it opens at its start once the
// library holds it (`Wanted`), unless another book was opened meanwhile
const sharedBookAdded = (
  model: Model,
  url: string,
  book: WebBookRef,
  at: number,
): [Model, Cmd<Msg>] => {
  const [added, cmd] = addedFromUrl(
    {
      ...model,
      sharing: null,
      addingUrls: withoutUrl(model.addingUrls, url),
      downloads: withoutDownload(model.downloads, book.id),
    },
    url,
    book,
    at,
  )
  return model.opening._tag === 'Opening' && model.opening.id === book.id
    ? [
        {
          ...added,
          opening: { _tag: 'Wanted', id: book.id, at: model.opening.at },
        },
        cmd,
      ]
    : [added, cmd]
}

// The book of the share link was refused (not an EPUB book, too big, a
// site that refuses the Worker) or its download cancelled: nothing is
// added, and the library shows why
const sharedBookFailed = (
  model: Model,
  url: string,
  error: string,
): [Model, Cmd<Msg>] => {
  const id = model.sharing?._tag === 'Adding' ? model.sharing.id : null
  const done: Model = {
    ...model,
    sharing: null,
    addingUrls: withoutUrl(model.addingUrls, url),
    downloads:
      id === null ? model.downloads : withoutDownload(model.downloads, id),
    notice:
      error === DOWNLOAD_CANCELLED
        ? model.notice
        : `Could not add the shared book of ${url} (${error})`,
  }
  const [closed, closeCmd] =
    id !== null && model.opening._tag === 'Opening' && model.opening.id === id
      ? closeBook(done)
      : [done, Cmd.none<Msg>()]
  // The app lets go of its copy
  return andThen([closed, closeCmd], giveWebBooks)
}

// Whether an answer of Add from URL is the one of the share link
const isSharedUrl = (model: Model, url: string): boolean =>
  model.sharing?.url === url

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

const COPIED_TEXT: Record<CopiedLink, [done: string, failed: string]> = {
  ShareLink: ['Share link copied', 'Could not copy the share link'],
  Link: ['Link copied', 'Could not copy the link'],
}

// The link of a book of the web (`url`), or its share link, copied: a toast
// says it was, or why not, and names what it answers, for the check of the
// button pressed
const copyLinkCmd = (copied: CopiedLink, url: string): Cmd<Msg> => {
  const [done, failedText] = COPIED_TEXT[copied]
  const about = copiedAbout(copied, url)
  const text = copied === 'ShareLink' ? shareLinkOf(SHARE_BASE, url) : url
  return Task.attempt(
    Task.fromPromise(() => navigator.clipboard.writeText(text)),
    (result) =>
      result.match<Msg>(
        () => ({ _tag: 'Toast', msg: showToast(done, 'Done', about) }),
        (error: unknown) => ({
          _tag: 'Toast',
          msg: showToast(
            `${failedText} (${errorText(error)})`,
            'Failed',
            about,
          ),
        }),
      ),
  )
}

// The addresses being added, without one whose add answered (once, as one
// address may be added twice meanwhile)
const withoutUrl = (urls: string[], url: string): string[] => {
  const at = urls.indexOf(url)
  return at < 0 ? urls : [...urls.slice(0, at), ...urls.slice(at + 1)]
}

// Whether the dialog open waits for the add of this address: an answer of
// an add sent before the dialog was closed and opened again is not its own
const isAddingUrl = (model: Model, url: string): boolean => {
  const dialog = dialogOf(model)
  return (
    dialog?._tag === 'AddFromUrl' &&
    dialog.adding._tag === 'Adding' &&
    dialog.adding.url === url
  )
}

// A book added from a URL: kept in the box of the sync key, and given to
// the app with the next list, whose library then holds it, read for its
// title (its copy is here)
const addedFromUrl = (
  model: Model,
  url: string,
  book: WebBookRef,
  at: number,
): [Model, Cmd<Msg>] => {
  const [closed, closeCmd] = isAddingUrl(model, url)
    ? closeDialog(model)
    : [model, Cmd.none<Msg>()]
  const web = withWebBook(closed.web, book, at)
  const listed =
    JSON.stringify(webBooksOf(web)) !== JSON.stringify(webBooksOf(closed.web))
  const [webbed, webCmd] = withWebLibrary(closed, web, true)
  // A book the library listed already (from another device) has its copy
  // here now: the library is asked again, as no list goes out for it
  const [asked, askCmd] = listed
    ? [webbed, Cmd.none<Msg>()]
    : toLibrary(webbed, () => window.books.library())
  return [asked, Cmd.batch([closeCmd, webCmd, askCmd])]
}

const saveClosedGroupsCmd = (closed: string[]): Cmd<Msg> =>
  Task.attempt(
    Task.fromLambda(() => saveClosedGroups(STORE, closed)),
    doneOrFailed('Could not keep the groups closed'),
  )

const saveLibraryCmd = (books: Book[]): Cmd<Msg> =>
  Task.attempt(
    Task.fromLambda(() => saveLibrary(STORE, books)),
    doneOrFailed('Could not keep the library'),
  )

// A change of the library, through the app (`src-tauri`): it answers the
// library as it is after it
const libraryCmd = (
  seq: number,
  change: () => Promise<LibraryState>,
): Cmd<Msg> =>
  Task.attempt(Task.fromPromise(change), (result) =>
    result.match<Msg>(
      (state) => ({ _tag: 'Scanned', state, seq }),
      failed('Could not change the library'),
    ),
  )

// A request to the library, numbered: only the answer to the last one is
// taken
const toLibrary = (
  model: Model,
  change: () => Promise<LibraryState>,
): [Model, Cmd<Msg>] => {
  const seq = model.scanSeq + 1
  return [{ ...model, scanSeq: seq }, libraryCmd(seq, change)]
}

// A dialog of the system that changes the library. While it is open, the
// window loses the focus, and asks the library again when it gets it back
// (`Rescan`), before the books or the folder picked are added: so its
// answer is not numbered like a scan, but taken when it comes
// (`DialogAnswered`), as the library after the change
const dialogCmd = (change: () => Promise<LibraryState>): Cmd<Msg> =>
  Task.attempt(Task.fromPromise(change), (result) =>
    result.match<Msg>(
      (state) => ({ _tag: 'DialogAnswered', state }),
      failed('Could not change the library'),
    ),
  )

// Reads the title and the author of a book found in the library
const readBookCmd = (file: LibraryFile, at: number): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(async (): Promise<Book> => {
      const epub = await openEpub(await sourceOf(window.books, file.id))
      return {
        id: file.id,
        title: epub.title,
        author: epub.author,
        addedAt: at,
        position: START,
        read: [],
        marks: {},
        ...chapterCountsOf(epub),
        contentsScroll: CONTENTS_TOP,
        bookmarks: NO_BOOKMARKS,
      }
    }),
    (result) =>
      result.match<Msg>(
        (book) => ({ _tag: 'BookRead', book }),
        (error) => ({
          _tag: 'BookUnreadable',
          id: file.id,
          error: errorText(error),
        }),
      ),
  )

const openBookCmd = (id: string): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(async () => openEpub(await sourceOf(window.books, id))),
    (result) =>
      result.match<Msg>(
        (epub) => ({ _tag: 'BookOpened', id, epub }),
        failed('Could not open the book'),
      ),
  )

// Reads a chapter out of the book: its HTML and its images
const chapterCmd = (book: OpenBook, chapter: number): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() =>
      chapterContent(book.epub, chapter, (path) =>
        window.books.entry(book.id, path),
      ),
    ),
    (result) =>
      result.match<Msg>(
        ({ html, base, images }) => ({
          _tag: 'ChapterLoaded',
          id: book.id,
          chapter,
          content: { html, base },
          images,
        }),
        (error): Msg => ({
          _tag: 'ChapterFailed',
          id: book.id,
          chapter,
          error: errorText(error),
        }),
      ),
  )

// Reads a chapter beside the one on screen ahead, Swipe mode
const neighbourCmd = (book: OpenBook, chapter: number): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() =>
      chapterContent(book.epub, chapter, (path) =>
        window.books.entry(book.id, path),
      ),
    ),
    (result) =>
      result.match<Msg>(
        ({ html, base, images }) => ({
          _tag: 'NeighbourRead',
          id: book.id,
          chapter,
          content: { html, base },
          images,
        }),
        (): Msg => ({ _tag: 'NeighbourFailed', id: book.id, chapter }),
      ),
  )

const neighbourImages = (neighbours: readonly Neighbour[]): string[] =>
  neighbours.flatMap((neighbour) =>
    neighbour.step._tag === 'Read' ? neighbour.step.images : [],
  )

// The chapters read ahead beside the chapter on screen: the one before and
// the one after, in Swipe mode only
const besideChapters = (model: Model, book: OpenBook): number[] =>
  model.reading.mode !== 'swipe' || book.chapter < 0
    ? []
    : [book.chapter - 1, book.chapter + 1].filter(
        (chapter) => chapter >= 0 && chapter < book.epub.chapters.length,
      )

// The neighbours of the chapter on screen: the ones no longer beside it
// go, their images freed, and the missing ones are read once the chapter
// on screen shows, so they never hold up its own reading. One that could
// not be read stays so until it is no longer beside the chapter
const withNeighbours = (model: Model, book: OpenBook): [OpenBook, Cmd<Msg>] => {
  const beside = besideChapters(model, book)
  const kept = book.neighbours.filter(({ chapter }) => beside.includes(chapter))
  const dropped = book.neighbours.filter(
    ({ chapter }) => !beside.includes(chapter),
  )
  const missing =
    book.content === null
      ? []
      : beside.filter(
          (chapter) => !kept.some((each) => each.chapter === chapter),
        )
  if (dropped.length === 0 && missing.length === 0) {
    return [book, Cmd.none()]
  }
  return [
    {
      ...book,
      neighbours: [
        ...kept,
        ...missing.map((chapter): Neighbour => ({
          chapter,
          step: { _tag: 'Reading' },
        })),
      ],
    },
    Cmd.batch([
      freeImagesCmd(neighbourImages(dropped)),
      ...missing.map((chapter) => neighbourCmd(book, chapter)),
    ]),
  ]
}

// A neighbour read, or not: taken only while it is still awaited, its
// images freed otherwise
const neighbourDone = (
  model: Model,
  id: string,
  chapter: number,
  step: Neighbour['step'],
  images: string[],
): [Model, Cmd<Msg>] => {
  const book = openBookOf(model)
  if (
    book === null ||
    book.id !== id ||
    !book.neighbours.some(
      (each) => each.chapter === chapter && each.step._tag === 'Reading',
    )
  ) {
    return [model, freeImagesCmd(images)]
  }
  return [
    withOpenBook(model, {
      ...book,
      neighbours: book.neighbours.map((each) =>
        each.chapter === chapter ? { chapter, step } : each,
      ),
    }),
    Cmd.none(),
  ]
}

// Frees the images of a chapter no longer shown
const freeImagesCmd = (images: string[]): Cmd<Msg> =>
  images.length === 0
    ? Cmd.none()
    : Task.attempt(
        Task.fromLambda(() => freeImagesOf(images)),
        (): Msg => ({ _tag: 'NoOp' }),
      )

// Downloads a book of Drive, telling how far it is as the bytes arrive
// (`download` of `BooksApi`), then whether it ended whole
class DownloadCmd extends Cmd<Msg> {
  constructor(private readonly id: string) {
    super()
  }

  execute(dispatch: Dispatcher<Msg>): void {
    const id = this.id
    window.books
      .download(id, (progress) =>
        dispatch({ _tag: 'DownloadProgressed', id, progress }),
      )
      .then(
        () => dispatch({ _tag: 'Downloaded', id }),
        (error: unknown) =>
          dispatch({ _tag: 'DownloadStopped', id, error: errorText(error) }),
      )
  }
}

const cancelDownloadCmd = (id: string): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() => window.books.cancelDownload(id)),
    (): Msg => ({ _tag: 'NoOp' }),
  )

// A change of one book of the library
const withBook = (
  model: Model,
  id: string,
  change: (book: Book) => Book,
): Model => ({
  ...model,
  books: model.books.map((book) => (book.id === id ? change(book) : book)),
})

// The reader moved to a place at `at`
const withPosition = (
  model: Model,
  id: string,
  place: Omit<Position, 'at'>,
  at: number,
): Model => withBook(model, id, (book) => withPlace(book, place, at))

// The chapter on screen of the book open marked read at `at`
const withChapterOnScreenRead = (
  model: Model,
  book: OpenBook,
  at: number,
): Model =>
  withBook(model, book.id, (each) =>
    withChapterRead(each, book.chapter, true, at),
  )

// Asks the app where the book is, then copies the reference to it, the
// chapter named as the contents shown name it (`shownContents`)
const copyReferenceCmd = (book: OpenBook, addMissing: boolean): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(async () => {
      const { path, isFolder } = await window.books.path(book.id)
      await navigator.clipboard.writeText(
        referenceText({
          epub: shownContents(book.epub, addMissing),
          chapter: book.chapter,
          target: book.target,
          path,
          isFolder,
        }),
      )
    }),
    (result) =>
      result.match<Msg>(
        () => ({ _tag: 'ReferenceCopied', key: referenceKey(book) }),
        (error: unknown) => ({
          _tag: 'Toast',
          msg: showToast(
            `Could not copy the reference (${errorText(error)})`,
            'Failed',
          ),
        }),
      ),
  )

// A move to another chapter, or to another place: the chapter is read
// again only when it changes, and not at all when it was read ahead beside
// the one on screen (Swipe mode), which then stays beside the new one, so
// a turn across chapters shows the next one at once
const moveTo = (
  model: Model,
  book: OpenBook,
  chapter: number,
  target: Target,
): [Model, Cmd<Msg>] => {
  const index = Math.min(book.epub.chapters.length - 1, Math.max(0, chapter))
  const changed = index !== book.chapter
  const sameChapter = !changed && book.content !== null
  const ahead = changed
    ? book.neighbours.find((each) => each.chapter === index)
    : undefined
  const read = ahead?.step._tag === 'Read' ? ahead.step : null
  // The chapter left, read, is a neighbour of the new one (or freed)
  const left: Neighbour[] =
    changed && book.content !== null && book.failed === null
      ? [
          {
            chapter: book.chapter,
            step: { _tag: 'Read', content: book.content, images: book.images },
          },
        ]
      : []
  const [moved, besideCmd] = withNeighbours(model, {
    ...book,
    chapter: index,
    content: sameChapter ? book.content : (read?.content ?? null),
    images: changed ? (read?.images ?? []) : book.images,
    failed: sameChapter ? book.failed : null,
    target,
    moveTarget: target,
    moveSeq: book.moveSeq + 1,
    // Another chapter: its pages are found once it is laid out
    pages: changed ? null : book.pages,
    neighbours: changed
      ? [...book.neighbours.filter((each) => each !== ahead), ...left]
      : book.neighbours,
  })
  const placed = withPosition(
    { ...model, opening: { _tag: 'Open', book: moved } },
    book.id,
    {
      chapter: index,
      progress:
        target._tag === 'Progress' || target._tag === 'Text'
          ? target.progress
          : 0,
    },
    Date.now(),
  )
  const step = syncSoonFor(book.id, model, [
    placed,
    Cmd.batch([
      sameChapter || read !== null ? Cmd.none() : chapterCmd(moved, index),
      besideCmd,
      saveLibraryCmd(placed.books),
    ]),
  ])
  // A chapter read ahead starts as one read now (`ChapterLoaded`): with
  // the page controls of a phone hidden, the page all text
  return read === null ? step : withBars(step, 'content', { _tag: 'Hide' })
}

// The images of the chapter on screen, of its neighbours and of the
// chapter being counted
const freeImages = (model: Model) => {
  const book = openBookOf(model)
  return freeImagesCmd([
    ...(book?.images ?? []),
    ...neighbourImages(book?.neighbours ?? []),
    ...countingImages(book?.counting ?? null),
  ])
}

// A book the app can read: found by the last scan, and not
// locked to another app
const isReadable = (model: Model, id: string): boolean =>
  model.library !== null &&
  model.library.files.some((file) => file.id === id) &&
  !(id in model.unreadable)

// Opens a book, at a place or where it was left. A book of Drive not read
// here is downloaded first, its progress shown on its row and in the
// Reader; on a phone a large one asks first (`asked` once it did)
// A book being opened, which the reader shows with its bars, as it has no
// chapter that could show them again
const startOpening = (
  model: Model,
  id: string,
  at: Place | null,
  asked = false,
): [Model, Cmd<Msg>] =>
  withBars(startOpeningOf(model, id, at, asked), 'content', { _tag: 'Show' })

const startOpeningOf = (
  model: Model,
  id: string,
  at: Place | null,
  asked: boolean,
): [Model, Cmd<Msg>] => {
  const file = model.library?.files.find((each) => each.id === id)
  // Another book opened leaves the failures of other downloads behind
  const opening: Model = {
    ...model,
    opening: { _tag: 'Opening', id, at },
    downloads: Object.fromEntries(
      Object.entries(model.downloads).filter(
        ([each, download]) => each === id || download._tag !== 'Failed',
      ),
    ),
  }
  if (!needsDownload(file)) {
    return [opening, Cmd.batch([freeImages(model), openBookCmd(id)])]
  }
  // Opened again while it downloads: the same download goes on, with no
  // question again
  if (model.downloads[id]?._tag === 'Downloading') {
    return [opening, freeImages(model)]
  }
  if (!asked && asksBeforeDownload(file, ON_PHONE)) {
    // The book open stays open behind the question; one only named so far
    // (by the URL on start, or being opened) gives way to the library, so a
    // later scan does not ask again
    const [shown, cmd] =
      model.opening._tag === 'Open' || model.opening._tag === 'None'
        ? [model, Cmd.none<Msg>()]
        : closeBook(model)
    const [asking, askCmd] = openDialog(shown, { _tag: 'BigDownload', id, at })
    return [asking, Cmd.batch([cmd, askCmd])]
  }
  return [
    {
      ...opening,
      downloads: {
        ...opening.downloads,
        [id]: { _tag: 'Downloading', received: 0, total: file?.size ?? null },
      },
    },
    Cmd.batch([freeImages(model), new DownloadCmd(id)]),
  ]
}

// A book picked in the library, opened where it was left. On a phone it
// shows its table of contents first, as a feed picked shows its articles;
// picking an entry then reads it
const openBook = (model: Model, id: string): [Model, Cmd<Msg>] =>
  openBookOf(model)?.id === id
    ? showOnPhone(model, 'toc')
    : andThen(startOpening(model, id, null), (opening) =>
        // A large book of Drive that asks first slides nothing in before
        // the answer
        openIdOf(opening) === id
          ? showOnPhone(opening, 'toc')
          : [opening, Cmd.none()],
      )

// --- The search (`reader-ui/search`, `src/search.ts`), in its dialog

// The search goes on while its dialog is closed: a step of a search still
// running lands in the search kept
const searchStep = (model: Model, msg: SearchMsg<Found>): [Model, Cmd<Msg>] => {
  // A result is picked only from the dialog open, and only one whose book
  // is still here is marked
  const picking = msg._tag === 'Pick'
  if (
    picking &&
    (dialogOf(model)?._tag !== 'Search' ||
      !isBookHere(model, msg.hit.target.id))
  ) {
    return [model, Cmd.none()]
  }
  const [search, cmd] = searchUpdate(
    msg,
    model.search,
    searchEnvOf(model, window.books),
  )
  const searched: [Model, Cmd<Msg>] = [
    { ...model, search },
    cmd.map((searchMsg): Msg => ({ _tag: 'Search', msg: searchMsg })),
  ]
  return picking
    ? // Marked with the words its results were found with
      andThen(searched, (picked) =>
        openFound(picked, msg.hit.target, foundWordsOf(search.run)),
      )
    : searched
}

// A book the search can still go through and open
const isBookHere = (model: Model, id: string): boolean =>
  searchSources(model).some((source) => source.id === id)

// The books the search can still go through and open, read once for every
// result a search kept
const booksHere = (model: Model): Set<string> =>
  new Set(searchSources(model).map((source) => source.id))

// The search dialog opens as it was left, or on the book open
const openSearch = (model: Model): [Model, Cmd<Msg>] => {
  const here = booksHere(model)
  const [search, cmd] = reopenSearch(
    model.search,
    openIdOf(model),
    {
      isSource: (id) => here.has(id),
      isFound: (found) => here.has(found.id),
    },
    searchEnvOf(model, window.books),
  )
  return andThen(
    openDialog({ ...model, search }, { _tag: 'Search' }),
    (opened) => [
      opened,
      cmd.map((searchMsg): Msg => ({ _tag: 'Search', msg: searchMsg })),
    ],
  )
}

// A result picked: the dialog closes on its book, opened where it was left
// (as picked in the library, its contents first on a phone), or on its
// chapter, at the place of the entry of its contents found, or at the
// first word found in its text, marked; the reader shows it, on a phone too
const openFound = (
  model: Model,
  found: Found,
  words: string[],
): [Model, Cmd<Msg>] => {
  const closing = closeDialog(model)
  const at = placeFound(found.at, words)
  return at === null
    ? andThen(closing, (closed) => openBook(closed, found.id))
    : andThen(closing, (closed) => {
        const book = openBookOf(closed)
        return book?.id === found.id
          ? readOnPhone(moveTo(closed, book, at.chapter, at.target))
          : andThen(startOpening(closed, found.id, at), (opening) =>
              openIdOf(opening) === found.id
                ? showOnPhone(opening, 'content')
                : [opening, Cmd.none()],
            )
      })
}

// The place a result opens, none for where its book was left
const placeFound = (at: FoundAt, words: string[]): Place | null => {
  switch (at._tag) {
    case 'Left':
      return null
    case 'Entry':
      return {
        chapter: at.chapter,
        target:
          at.fragment === null
            ? { _tag: 'Top' }
            : { _tag: 'Fragment', id: at.fragment },
      }
    case 'Text':
      return { chapter: at.chapter, target: { _tag: 'Match', words } }
  }
}

// The book open after a move to Drive whose chapter is to be read again
// from its copy of Drive, which holds the same files: one being read from
// the file gone now, or that could not be read
export const rereadAfterMove = (model: Model, to: string): OpenBook | null => {
  const book = openBookOf(model)
  return book !== null &&
    book.id === to &&
    (book.content === null || book.failed !== null)
    ? book
    : null
}

// The downloads without one book's
const withoutDownload = (
  downloads: Model['downloads'],
  id: string,
): Model['downloads'] =>
  Object.fromEntries(Object.entries(downloads).filter(([each]) => each !== id))

// No book open: the library shows, also on a phone
const closeBook = (model: Model): [Model, Cmd<Msg>] => {
  const [shown, cmd] = showOnPhone(
    { ...model, opening: { _tag: 'None' } },
    'books',
  )
  return [shown, Cmd.batch([cmd, freeImages(model)])]
}

// --- The layout and the dialog (`reader-ui/layout`, `reader-ui/overlay`)

// A layout changed here goes in the entry of this device in the box; one
// taken from another device is stamped by its step
const layoutStep = (model: Model, msg: LayoutMsg<Panel>): [Model, Cmd<Msg>] => {
  const step = layoutStepOf(model, msg)
  return msg._tag !== 'Restore' &&
    msg._tag !== 'Followed' &&
    layoutSaved(model.layout, step[0].layout)
    ? andThen(step, (moved) =>
        update({ _tag: 'SettingsSync', msg: { _tag: 'LayoutChanged' } }, moved),
      )
    : step
}

const layoutStepOf = (
  model: Model,
  msg: LayoutMsg<Panel>,
): [Model, Cmd<Msg>] => {
  const [layout, cmd] = layoutUpdate(msg, model.layout, LAYOUT, STORE)
  const step: [Model, Cmd<Msg>] = [
    layout === model.layout ? model : { ...model, layout },
    cmd.map((layoutMsg): Msg => ({ _tag: 'Layout', msg: layoutMsg })),
  ]
  const before = screenOf(model.layout)
  const after = screenOf(layout)
  // The window crossed the breakpoint, or asked for another motion: the
  // dialog moves with the pages, the reader, drawn in another place when
  // the breakpoint was crossed, goes back to the place it had reached, and
  // the bars of every page start shown
  const screened = ScreenEq.equals(before, after)
    ? step
    : andThen(step, (moved) =>
        dialogStep(
          before.phone === after.phone
            ? moved
            : {
                ...placedAgain(moved),
                // On either screen: a desktop takes no message of the bars
                bars: {
                  books: resetBars(moved.bars.books, after.reducedMotion),
                  toc: resetBars(moved.bars.toc, after.reducedMotion),
                  content: resetBars(moved.bars.content, after.reducedMotion),
                },
              },
          { _tag: 'ScreenChanged', screen: after },
        ),
      )
  // A page that comes on top of a phone, slid in or left on top by the one
  // over it, shows its bars, so its Back and its header are there; but the
  // reader in Swipe mode, whose page controls start hidden, the page all
  // text, as when a chapter starts
  const top = phonePanelOf(layout, LAYOUT)
  const paged =
    phonePanelOf(model.layout, LAYOUT) !== top
      ? withBars(
          screened,
          top,
          top === 'content' && model.reading.mode === 'swipe'
            ? { _tag: 'Hide' }
            : { _tag: 'Show' },
        )
      : screened
  // A phone gone back to the library (back, a swipe) leaves the book once
  // its contents have slid away, so they show the book while they slide,
  // also when a window made wide ends the slide at once
  return before.phone &&
    isPageShown(model.layout, 'toc') &&
    !isPageShown(layout, 'toc') &&
    phonePanelOf(layout, LAYOUT) === 'books' &&
    openIdOf(model) !== null
    ? andThen(paged, closeBook)
    : paged
}

// The reader goes again to the place it had reached, once it is drawn
// again (a move to its own place)
const placedAgain = (model: Model): Model => {
  const book = openBookOf(model)
  return book === null
    ? model
    : {
        ...model,
        opening: {
          _tag: 'Open',
          book: {
            ...book,
            moveTarget: book.target,
            moveSeq: book.moveSeq + 1,
          },
        },
      }
}

// The pages of a phone up to a panel, the others closed
const showOnPhone = (
  model: Model,
  panel: Panel,
  instant = false,
): [Model, Cmd<Msg>] =>
  layoutStep(
    model,
    instant
      ? { _tag: 'ShowOnPhone', panel, instant: true }
      : { _tag: 'ShowOnPhone', panel },
  )

const andThen = (
  [model, cmd]: [Model, Cmd<Msg>],
  next: (model: Model) => [Model, Cmd<Msg>],
): [Model, Cmd<Msg>] => {
  const [after, nextCmd] = next(model)
  return [after, Cmd.batch([cmd, nextCmd])]
}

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

// Opens a dialog, or shows another tab of the one open
const openDialog = (model: Model, dialog: Dialog): [Model, Cmd<Msg>] =>
  withTopBarsShown(
    dialogStep(model, {
      _tag: 'Open',
      item: dialog,
      screen: screenOf(model.layout),
      skipAnimation: false,
    }),
  )

const closeDialog = (model: Model): [Model, Cmd<Msg>] =>
  dialogStep(model, { _tag: 'Close' })

// The library as the app answered it: the books found that were never
// read for their title are read, and the book the URL named on start opens
const scannedStep = (
  model: Model,
  state: LibraryState,
  seq: number,
): [Model, Cmd<Msg>] => {
  // An answer older than the last request is not the library any more
  if (seq !== model.scanSeq) {
    return [model, Cmd.none()]
  }
  // The books found that were never read for their title, and can be,
  // the ones kept before their chapters were counted (format 1), and the
  // ones whose chapters its own contents name were never counted here
  // (`ownChapters`: kept before it, synced in, restored from a backup)
  const known = new Set(
    model.books
      .filter(
        (book) => book.chapters !== null && book.ownChapters !== undefined,
      )
      .map((book) => book.id),
  )
  // A book of Drive not read here yet is downloaded only when opened
  const fresh = state.files.filter(
    (file) =>
      file.cached && !known.has(file.id) && !(file.id in model.unreadable),
  )
  const at = Date.now()
  const listed: Model = {
    ...model,
    library: state,
    readingTitles: model.readingTitles + fresh.length,
  }
  const readCmd = Cmd.batch([
    ...fresh.map((file) => readBookCmd(file, at)),
    // Asked of Drive only once it answers (no error): offline, a scan
    // makes no request for it
    state.drive.connected && state.drive.error === null
      ? driveEmailCmd(model.drive)
      : Cmd.none<Msg>(),
  ])
  // The book the URL named on start opens once it is found
  if (model.opening._tag !== 'Wanted') {
    return [listed, readCmd]
  }
  const [placed, placeCmd] = isReadable(listed, model.opening.id)
    ? startOpening(listed, model.opening.id, model.opening.at)
    : closeBook(listed)
  return [placed, Cmd.batch([readCmd, placeCmd])]
}

// The answer of a sync that a page out of date started before: dropped, as
// another tab may have cleared this device meanwhile, and its account is
// not this page's to write or clear any more
const isStaleSyncAnswer = (msg: Msg, model: Model): boolean =>
  model.outdated &&
  (msg._tag === 'SyncPulled' ||
    msg._tag === 'SyncPushed' ||
    (msg._tag === 'Sync' && msg.msg._tag === 'AccountDeleted'))

// --- The bars of the pages of a phone (`reader-ui/layout/bars`)

const resetBars = (bars: BarsModel, reducedMotion: boolean): BarsModel =>
  barsUpdate({ _tag: 'Reset' }, bars, { reducedMotion, kept: false })[0]

// A message of the bars of a page, taken on a phone only: a desktop keeps
// the headers above the panels, and a window made narrow starts with them
// shown. Each page has bars of its own: the library, the table of contents
// and the reader
const withBars = (
  [model, cmd]: [Model, Cmd<Msg>],
  page: Panel,
  msg: BarsMsg,
): [Model, Cmd<Msg>] => {
  const screen = screenOf(model.layout)
  if (!screen.phone) {
    return [model, cmd]
  }
  const [bars, barsCmd] = barsUpdate(msg, model.bars[page], {
    reducedMotion: screen.reducedMotion,
    kept: barsKeptShown(model),
  })
  return [
    { ...model, bars: { ...model.bars, [page]: bars } },
    Cmd.batch([
      cmd,
      barsCmd.map((barsMsg): Msg => ({ _tag: 'Bars', page, msg: barsMsg })),
    ]),
  ]
}

// Something opened over the page on top (a dialog, a sheet, the actions of
// a row) shows its bars, as it keeps them shown (`barsKeptShown`): the
// actions of a row open from the list, where the bars may be hidden
const withTopBarsShown = (step: [Model, Cmd<Msg>]): [Model, Cmd<Msg>] =>
  withBars(step, phonePanelOf(step[0].layout, LAYOUT), { _tag: 'Show' })

// What the bars lead to, open over the reader: a dialog or a sheet (the
// search, the settings), the reading settings, or the actions of a row. It
// opens from the bars shown, and keeps them shown: a scroll under it does
// not hide them
const barsKeptShown = (model: Model): boolean =>
  !isOverlayClosed(model.dialog) ||
  openFloatingOf(model.layout).length > 0 ||
  Drawer.isOpen(model.actions.animate)

// --- Pages (Swipe mode, `pages.ts` and `paged.tsx`)

// Swipe or Scroll chosen: the book open goes on at the place reached, laid
// out anew. The bars of the reader of a phone show (its page controls in
// Swipe mode), also with no book open, so Scroll mode starts with them
// shown
const modeChanged = (model: Model): [Model, Cmd<Msg>] => {
  const book = openBookOf(model)
  const kept =
    book === null ? undefined : model.books.find((each) => each.id === book.id)
  const shown = (step: [Model, Cmd<Msg>]) =>
    withBars(step, 'content', { _tag: 'Show' })
  if (book === null || kept === undefined) {
    return shown([model, Cmd.none()])
  }
  const [moved, cmd] = moveTo(
    model,
    { ...book, pages: null, layout: null, counting: null },
    book.chapter,
    { _tag: 'Progress', progress: kept.position.progress },
  )
  return shown([
    moved,
    Cmd.batch([cmd, freeImagesCmd(countingImages(book.counting))]),
  ])
}

// The chapter on screen laid out in pages: its count and the page it
// shows, kept as the place reached, as the jump of a move keeps it
const paginated = (
  model: Model,
  msg: Extract<Msg, { _tag: 'Paginated' }>,
): [Model, Cmd<Msg>] => {
  const book = openBookOf(model)
  if (
    book === null ||
    book.id !== msg.id ||
    book.chapter !== msg.chapter ||
    book.content === null ||
    model.reading.mode !== 'swipe'
  ) {
    return [model, Cmd.none()]
  }
  // The layout it was laid out in: its count kept with the counts of that
  // layout, and a chapter counted in another one dropped
  const key = layoutKeyOf(msg.box, model.reading, isFocused(model.layout))
  const stale = book.counting !== null && book.counting.layout !== key
  const laidOut: OpenBook = {
    ...book,
    pages: { count: msg.count, page: msg.page, marks: msg.marks },
    layout: { key, box: msg.box },
    counting: stale ? null : book.counting,
  }
  // A count before the images of the chapter loaded may be short: kept
  // only once they did, as a chapter left meanwhile is never laid out again
  // A big book keeps no counts
  const [counted, countedCmd] =
    msg.settled && !isBigBook(book.epub.chapters.length)
      ? keepCount(
          model,
          book.id,
          key,
          book.epub.chapters.length,
          msg.chapter,
          msg.count,
        )
      : [model, Cmd.none<Msg>()]
  const freed: Cmd<Msg> = stale
    ? freeImagesCmd(countingImages(book.counting))
    : Cmd.none()
  const [placed, placeCmd] = scrolledStep(
    counted,
    {
      _tag: 'Placed',
      progress: progressOfPage(msg.page, msg.count),
      top: 0,
    },
    laidOut,
  )
  const kept = placed.books.find((each) => each.id === book.id)
  const cmd = Cmd.batch<Msg>([placeCmd, countedCmd, freed])
  // A chapter of one page is shown whole: read, as one that fits the
  // screen of Scroll mode
  return countNext(
    msg.count === 1 && kept !== undefined && !isChapterRead(kept, msg.chapter)
      ? syncSoonFor(book.id, placed, [
          withChapterOnScreenRead(placed, laidOut, Date.now()),
          cmd,
        ])
      : [placed, cmd],
  )
}

// --- The pages of the whole book (Swipe mode, `book-pages.ts`)

// The reader is left this long after a layout or a chapter counted before
// the next chapter is counted, where the browser cannot say when it is idle
export const COUNT_IDLE_MS = 400
// ... and at most this long where it can
const COUNT_IDLE_TIMEOUT_MS = 2000

// The `blob:` addresses of the images of a chapter being counted
const countingImages = (counting: Counting | null): string[] =>
  counting?.step._tag === 'Laying' ? counting.step.images : []

const withOpenBook = (model: Model, book: OpenBook): Model => ({
  ...model,
  opening: { _tag: 'Open', book },
})

const savePageCountsCmd = (counts: PageCounts): Cmd<Msg> =>
  Task.attempt(
    Task.fromLambda(() => savePageCounts(STORE, counts)),
    (): Msg => ({ _tag: 'NoOp' }),
  )

// The pages of a chapter counted in a layout, kept on this device when
// they changed
const keepCount = (
  model: Model,
  id: string,
  layout: string,
  chapters: number,
  chapter: number,
  count: number,
): [Model, Cmd<Msg>] => {
  const pageCounts = withCount(
    model.pageCounts,
    id,
    layout,
    chapters,
    chapter,
    count,
  )
  return pageCounts === model.pageCounts
    ? [model, Cmd.none()]
    : [{ ...model, pageCounts }, savePageCountsCmd(pageCounts)]
}

// Waits for the reader to be idle: the opening of a book and the turns of
// its pages come first
class IdleCmd extends Cmd<Msg> {
  constructor(private readonly msg: Msg) {
    super()
  }

  execute(dispatch: Dispatcher<Msg>): void {
    const done = () => dispatch(this.msg)
    if (typeof window.requestIdleCallback === 'function') {
      window.setTimeout(
        () =>
          window.requestIdleCallback(done, { timeout: COUNT_IDLE_TIMEOUT_MS }),
        COUNT_IDLE_MS,
      )
    } else {
      window.setTimeout(done, COUNT_IDLE_MS)
    }
  }
}

// --- The chapters the contents skip

// The file of a book as the last scan found it changed, for the labels of
// its chapters (`sections.ts`); 0 for a book not listed
const modifiedAtOf = (model: Model, id: string): number =>
  model.library?.files.find((file) => file.id === id)?.modifiedAt ?? 0

// A book with the labels kept of the chapters its contents skip
const withKeptSections = (model: Model, id: string, epub: Epub): Epub => {
  const toc = withSectionLabels(
    epub.toc,
    sectionLabelsOf(model.sections, id, modifiedAtOf(model, id)),
  )
  return toc === epub.toc ? epub : { ...epub, toc }
}

// The chapters added to the contents of a book whose label is not read yet
const unlabelled = (model: Model, book: OpenBook): string[] => {
  const kept = sectionLabelsOf(
    model.sections,
    book.id,
    modifiedAtOf(model, book.id),
  )
  return addedChapters(book.epub.toc).filter((path) => !(path in kept))
}

// Reads the labels of the chapters the contents of the book opened skip,
// once the reader is idle, when some are not read yet: opening a book is
// no slower
const withSectionsDue = (
  [model, cmd]: [Model, Cmd<Msg>],
  book: OpenBook,
): [Model, Cmd<Msg>] =>
  unlabelled(model, book).length === 0
    ? [model, cmd]
    : [
        model,
        Cmd.batch([cmd, new IdleCmd({ _tag: 'SectionsDue', id: book.id })]),
      ]

// The reader idle: the labels not read yet of the book still open are read
// from its files, one file at a time
const sectionsDue = (model: Model, id: string): [Model, Cmd<Msg>] => {
  const book = openBookOf(model)
  if (book === null || book.id !== id) {
    return [model, Cmd.none()]
  }
  const paths = unlabelled(model, book)
  const modifiedAt = modifiedAtOf(model, id)
  return paths.length === 0
    ? [model, Cmd.none()]
    : [
        model,
        Task.attempt(
          Task.fromPromise(() =>
            readSectionLabels(
              book.epub,
              (path) => window.books.entry(id, path),
              paths,
            ),
          ),
          (result) =>
            result.match<Msg>(
              (labels) => ({ _tag: 'SectionsRead', id, modifiedAt, labels }),
              (): Msg => ({ _tag: 'NoOp' }),
            ),
        ),
      ]
}

// The labels read, kept on this device and shown in the contents of the
// book, when it is still open
const sectionsRead = (
  model: Model,
  msg: Extract<Msg, { _tag: 'SectionsRead' }>,
): [Model, Cmd<Msg>] => {
  if (Object.keys(msg.labels).length === 0) {
    return [model, Cmd.none()]
  }
  const sections = withSectionLabelsKept(
    model.sections,
    msg.id,
    msg.modifiedAt,
    msg.labels,
  )
  const kept = { ...model, sections }
  const book = openBookOf(kept)
  const shown =
    book === null || book.id !== msg.id
      ? kept
      : withOpenBook(kept, {
          ...book,
          epub: withKeptSections(kept, book.id, book.epub),
        })
  return [shown, saveKeptSectionsCmd(sections)]
}

const saveKeptSectionsCmd = (sections: KeptSections): Cmd<Msg> =>
  Task.attempt(
    Task.fromLambda(() => saveKeptSections(STORE, sections)),
    (): Msg => ({ _tag: 'NoOp' }),
  )

// The next chapter whose pages are not counted in the layout on screen,
// one at a time, once the reader is idle; none of a big book
const countNext = ([model, cmd]: [Model, Cmd<Msg>]): [Model, Cmd<Msg>] => {
  const book = openBookOf(model)
  if (
    book === null ||
    book.layout === null ||
    book.counting !== null ||
    model.reading.mode !== 'swipe' ||
    isBigBook(book.epub.chapters.length)
  ) {
    return [model, cmd]
  }
  const layout = book.layout.key
  const chapter = uncountedChapter(
    countsOf(model.pageCounts, book.id, layout, book.epub.chapters.length),
  )
  return chapter === null
    ? [model, cmd]
    : [
        withOpenBook(model, {
          ...book,
          counting: { chapter, layout, step: { _tag: 'Waiting' } },
        }),
        Cmd.batch([
          cmd,
          new IdleCmd({ _tag: 'CountDue', id: book.id, chapter, layout }),
        ]),
      ]
}

// The counting of the book open, when it is the one of this chapter and
// layout
const countingOf = (
  model: Model,
  id: string,
  chapter: number,
  layout: string,
): { book: OpenBook; counting: Counting } | null => {
  const book = openBookOf(model)
  const counting = book?.counting ?? null
  return book === null ||
    book.id !== id ||
    counting === null ||
    counting.chapter !== chapter ||
    counting.layout !== layout
    ? null
    : { book, counting }
}

// Reads a chapter for the counter
const countCmd = (book: OpenBook, chapter: number, layout: string): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() =>
      chapterContent(book.epub, chapter, (path) =>
        window.books.entry(book.id, path),
      ),
    ),
    (result) =>
      result.match<Msg>(
        ({ html, base, images }) => ({
          _tag: 'CountRead',
          id: book.id,
          chapter,
          layout,
          content: { html, base },
          images,
        }),
        (): Msg => ({ _tag: 'CountFailed', id: book.id, chapter, layout }),
      ),
  )

// The reader idle: the chapter waiting is read, unless it was counted
// meanwhile (it came on screen)
const countDue = (
  model: Model,
  msg: Extract<Msg, { _tag: 'CountDue' }>,
): [Model, Cmd<Msg>] => {
  const found = countingOf(model, msg.id, msg.chapter, msg.layout)
  if (found === null || found.counting.step._tag !== 'Waiting') {
    return [model, Cmd.none()]
  }
  const { book, counting } = found
  const counts = countsOf(
    model.pageCounts,
    book.id,
    counting.layout,
    book.epub.chapters.length,
  )
  if (counts[counting.chapter] != null) {
    return countNext([
      withOpenBook(model, { ...book, counting: null }),
      Cmd.none(),
    ])
  }
  return [
    withOpenBook(model, {
      ...book,
      counting: { ...counting, step: { _tag: 'Reading' } },
    }),
    countCmd(book, counting.chapter, counting.layout),
  ]
}

// A chapter read for the counter, which lays it out off screen; one no
// longer counted (another book, layout or mode) has its images freed
const countRead = (
  model: Model,
  msg: Extract<Msg, { _tag: 'CountRead' }>,
): [Model, Cmd<Msg>] => {
  const found = countingOf(model, msg.id, msg.chapter, msg.layout)
  if (found === null || found.counting.step._tag !== 'Reading') {
    return [model, freeImagesCmd(msg.images)]
  }
  return [
    withOpenBook(model, {
      ...found.book,
      counting: {
        ...found.counting,
        step: { _tag: 'Laying', content: msg.content, images: msg.images },
      },
    }),
    Cmd.none(),
  ]
}

// A chapter counted (0 pages: it could not be read), kept with the counts
// of its layout, its images freed, and the next one started
const counted = (
  model: Model,
  id: string,
  chapter: number,
  layout: string,
  count: number,
): [Model, Cmd<Msg>] => {
  const found = countingOf(model, id, chapter, layout)
  if (found === null) {
    return [model, Cmd.none()]
  }
  const { book, counting } = found
  const [kept, keptCmd] = keepCount(
    withOpenBook(model, { ...book, counting: null }),
    id,
    layout,
    book.epub.chapters.length,
    chapter,
    count,
  )
  return countNext([
    kept,
    Cmd.batch([keptCmd, freeImagesCmd(countingImages(counting))]),
  ])
}

// A page turned: within the chapter it moves the place reached as a scroll
// does, the last page reading the chapter; past its last page the next
// chapter opens at its top, the chapter left read, and before its first
// page the chapter before opens at its last. The page controls of a phone
// hide (the bars of the reader page), as the reader reads on
const turnPage = (model: Model, by: 1 | -1): [Model, Cmd<Msg>] => {
  const book = openBookOf(model)
  const pages = book?.pages ?? null
  if (book === null || pages === null || book.content === null) {
    return [model, Cmd.none()]
  }
  const count = pages.count
  const next = pages.page + by
  const hide = (step: [Model, Cmd<Msg>]) =>
    withBars(step, 'content', { _tag: 'Hide' })
  if (next >= 0 && next < count) {
    return hide(
      scrolledStep(
        model,
        { _tag: 'Scrolled', progress: progressOfPage(next, count), top: 0 },
        { ...book, pages: { ...pages, page: next } },
      ),
    )
  }
  if (by > 0 && book.chapter < book.epub.chapters.length - 1) {
    return hide(
      moveTo(
        withChapterOnScreenRead(model, book, Date.now()),
        book,
        book.chapter + 1,
        { _tag: 'Top' },
      ),
    )
  }
  if (by < 0 && book.chapter > 0) {
    return hide(
      moveTo(model, book, book.chapter - 1, {
        _tag: 'Progress',
        progress: 1,
      }),
    )
  }
  return [model, Cmd.none()]
}

// --- Bookmarks (`bookmark.ts`), of the pages of Swipe mode and of the text
// of Scroll mode: one set, in one format

const bookmarkOfBook = (model: Model, book: string, id: string) => {
  const kept = model.books.find((each) => each.id === book)
  return kept === undefined ? null : bookmarkOf(kept.bookmarks, id)
}

// The bookmarks of a book changed: kept, and synced soon for a book named
// the same on every device
const changeBookmarks = (
  model: Model,
  id: string,
  change: (bookmarks: Bookmarks) => Bookmarks,
): [Model, Cmd<Msg>] => {
  const changed = withBook(model, id, (book) => ({
    ...book,
    bookmarks: change(book.bookmarks),
  }))
  return syncSoonFor(id, model, [changed, saveLibraryCmd(changed.books)])
}

// The bookmark shown, the first in reading order: on the page shown in
// Swipe mode, or within the text on screen in Scroll mode
const bookmarkShown = (model: Model, book: OpenBook): string | null => {
  const pages = book.pages
  const kept = model.books.find((each) => each.id === book.id)
  const shown = (id: string): boolean =>
    model.reading.mode === 'swipe'
      ? pages !== null && pages.marks[id] === pages.page
      : book.onScreen.includes(id)
  return kept === undefined
    ? null
    : (shownBookmarks(kept.bookmarks).find(
        ({ id, bookmark }) => bookmark.chapter === book.chapter && shown(id),
      )?.id ?? null)
}

// The ribbon of a page and the bookmark button of the Reader: the bookmark
// shown goes, or a new one is made there once the first words of the page,
// or of the first line at the top of the scroll, are read
const toggleBookmark = (model: Model): [Model, Cmd<Msg>] => {
  const book = openBookOf(model)
  const swipe = model.reading.mode === 'swipe'
  if (
    book === null ||
    (swipe && book.pages === null) ||
    book.content === null
  ) {
    return [model, Cmd.none()]
  }
  const shown = bookmarkShown(model, book)
  return shown !== null
    ? changeBookmarks(model, book.id, (bookmarks) =>
        withoutBookmark(bookmarks, shown, Date.now()),
      )
    : [model, bookmarkCmd(book.id, book.chapter, swipe)]
}

// Reads the page shown and its first words (or the scroll and the words at
// its top), and makes the id of the bookmark
const bookmarkCmd = (book: string, chapter: number, swipe: boolean): Cmd<Msg> =>
  Task.attempt(
    Task.fromLambda(() => ({
      place: swipe ? pageOnScreen() : scrollOnScreen(),
      id: crypto.randomUUID(),
    })),
    (result) =>
      result.match<Msg>(
        ({ place, id }) => ({
          _tag: 'BookmarkMade',
          book,
          id,
          chapter,
          place,
        }),
        failed('Could not add the bookmark'),
      ),
  )

// A bookmark made on the page read from the screen: not when another book
// or chapter is open since, nor when a bookmark is on that page already
// (the ribbon pressed twice before the first was made), and a toast says
// why when the page has no text to keep
const bookmarkMade = (
  model: Model,
  msg: Extract<Msg, { _tag: 'BookmarkMade' }>,
): [Model, Cmd<Msg>] => {
  const book = openBookOf(model)
  if (book?.id !== msg.book || book.chapter !== msg.chapter) {
    return [model, Cmd.none()]
  }
  if (model.reading.mode !== 'swipe') {
    return scrollBookmarkMade(model, book, msg)
  }
  const pages = book.pages
  if (pages === null) {
    return [model, Cmd.none()]
  }
  const place = msg.place
  if (place === null) {
    return toastStep(
      model,
      showToast('No text on this page to keep a bookmark at', 'Failed'),
    )
  }
  // Read in Scroll mode, before Swipe was chosen
  if (!('page' in place)) {
    return [model, Cmd.none()]
  }
  const kept = model.books.find((each) => each.id === msg.book)
  const there =
    kept !== undefined &&
    shownBookmarks(kept.bookmarks).some(
      ({ id, bookmark }) =>
        bookmark.chapter === msg.chapter && pages.marks[id] === place.page,
    )
  return there
    ? [model, Cmd.none()]
    : changeBookmarks(model, msg.book, (bookmarks) =>
        withBookmark(bookmarks, msg.id, {
          chapter: msg.chapter,
          progress: progressOfPage(place.page, pages.count),
          words: place.words,
          name: null,
          at: Date.now(),
        }),
      )
}

// A bookmark made at the scroll read from the screen, Scroll mode: the same
// bookmark as one of a page, its progress the place of the scroll; not when
// one is within the text on screen already, as the reader last measured it
const scrollBookmarkMade = (
  model: Model,
  book: OpenBook,
  msg: Extract<Msg, { _tag: 'BookmarkMade' }>,
): [Model, Cmd<Msg>] => {
  const place = msg.place
  if (place === null) {
    return toastStep(
      model,
      showToast('No text on screen to keep a bookmark at', 'Failed'),
    )
  }
  // Read in Swipe mode, before Scroll was chosen
  if (!('progress' in place)) {
    return [model, Cmd.none()]
  }
  return bookmarkShown(model, book) !== null
    ? [model, Cmd.none()]
    : changeBookmarks(model, msg.book, (bookmarks) =>
        withBookmark(bookmarks, msg.id, {
          chapter: msg.chapter,
          progress: place.progress,
          words: place.words,
          name: null,
          at: Date.now(),
        }),
      )
}

// The bookmarks within the text on screen, Scroll mode, as the reader
// measured them: kept for the chapter it measured, the one on screen
const bookmarksOnScreen = (
  model: Model,
  msg: Extract<Msg, { _tag: 'BookmarksOnScreen' }>,
): [Model, Cmd<Msg>] => {
  const book = openBookOf(model)
  return book === null ||
    book.id !== msg.id ||
    book.chapter !== msg.chapter ||
    (book.onScreen.length === msg.ids.length &&
      book.onScreen.every((id, index) => msg.ids[index] === id))
    ? [model, Cmd.none()]
    : [withOpenBook(model, { ...book, onScreen: msg.ids }), Cmd.none()]
}

// The dialog that renames a bookmark of the book open, with its name
const renameBookmark = (model: Model, id: string): [Model, Cmd<Msg>] => {
  const book = openBookOf(model)
  const bookmark = book === null ? null : bookmarkOfBook(model, book.id, id)
  return book === null || bookmark === null
    ? [model, Cmd.none()]
    : openDialog(model, {
        _tag: 'RenameBookmark',
        book: book.id,
        id,
        name: bookmark.name ?? '',
      })
}

const removeBookmark = (model: Model, id: string): [Model, Cmd<Msg>] => {
  const book = openBookOf(model)
  return book === null || bookmarkOfBook(model, book.id, id) === null
    ? [model, Cmd.none()]
    : changeBookmarks(model, book.id, (bookmarks) =>
        withoutBookmark(bookmarks, id, Date.now()),
      )
}

// A scroll of the chapter: by the reader (`Scrolled`), or of a move landing
// on its target (`Placed`)
const scrolledStep = (
  model: Model,
  msg: Extract<Msg, { _tag: 'Scrolled' | 'Placed' }>,
  book: OpenBook,
): [Model, Cmd<Msg>] => {
  const seq = model.positionSeq + 1
  // A scroll of the reader moves the place in the chapter; the scroll
  // of a move leaves its target
  const target: Target =
    msg._tag === 'Scrolled'
      ? { _tag: 'Progress', progress: msg.progress }
      : book.target
  // Read to its end by the reader, not by a jump of the contents to a
  // place near it; kept with the place once the scrolling stops
  const at = Date.now()
  const reached =
    msg._tag === 'Scrolled' && msg.progress >= READ_AT
      ? withChapterOnScreenRead(model, book, at)
      : model
  const place = { chapter: book.chapter, progress: msg.progress }
  return [
    {
      // The scroll of a move lands near its target by itself: the place
      // is the one of the move, made when the move was
      ...(msg._tag === 'Scrolled'
        ? withPosition(reached, book.id, place, at)
        : withBook(reached, book.id, (each) => ({
            ...each,
            position: { ...each.position, ...place },
          }))),
      opening: { _tag: 'Open', book: { ...book, target } },
      positionSeq: seq,
    },
    Task.perform(Time.in(POSITION_DELAY_MS), (): Msg => ({
      _tag: 'PositionDue',
      seq,
    })),
  ]
}

export const update = (msg: Msg, model: Model): [Model, Cmd<Msg>] => {
  if (isStaleSyncAnswer(msg, model)) {
    return [model, Cmd.none()]
  }
  switch (msg._tag) {
    case 'NoOp':
      return [model, Cmd.none()]
    case 'TouchChecked':
      return [{ ...model, touch: msg.touch }, Cmd.none()]
    case 'Actions':
      return actionsUpdate(msg.msg, model)
    case 'Layout':
      return layoutStep(model, msg.msg)
    case 'Reading': {
      const [reading, cmd] = readingUpdate(
        msg.msg,
        model.reading,
        STORE,
        readingDefaultsOf(
          model.settingsSync,
          model.startKind,
          APP_READING_DEFAULTS,
        ),
      )
      const [moved, moveCmd] =
        reading.mode === model.reading.mode
          ? [{ ...model, reading }, Cmd.none<Msg>()]
          : modeChanged({ ...model, reading })
      const next: [Model, Cmd<Msg>] = [
        moved,
        Cmd.batch([
          cmd.map((readingMsg): Msg => ({ _tag: 'Reading', msg: readingMsg })),
          moveCmd,
        ]),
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
          APP_READING_DEFAULTS,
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
    case 'AddBooks':
      return [
        model,
        dialogCmd(() =>
          window.books.add(
            msg.from === 'apple-books' ? 'apple-books' : undefined,
          ),
        ),
      ]
    case 'EntriesDropped':
      return [
        model,
        Task.attempt(
          Task.fromPromise(() => readDropped(msg.entries)),
          (result) =>
            result.match<Msg>(
              ({ files, failed }) => ({ _tag: 'DropRead', files, failed }),
              failed('Could not read the books dropped'),
            ),
        ),
      ]
    case 'DropRead': {
      // Its answer is the one taken next, as for any change of the library
      const seq = model.scanSeq + 1
      return [
        { ...model, scanSeq: seq },
        Task.attempt(
          Task.fromPromise(() =>
            addDropped(window.books, msg.files, msg.failed),
          ),
          (result) =>
            result.match<Msg>(
              ({ state, failed: missed }) => ({
                _tag: 'DropAdded',
                state,
                failed: missed,
                seq,
              }),
              failed('Could not change the library'),
            ),
        ),
      ]
    }
    case 'DropAdded': {
      // The books added show; the ones that could not be are named
      const [listed, cmd] = scannedStep(model, msg.state, msg.seq)
      return [
        msg.failed.length === 0
          ? listed
          : {
              ...listed,
              notice: `${msg.failed.join(', ')} could not be added`,
            },
        cmd,
      ]
    }
    case 'AddFolder':
      return [
        model,
        dialogCmd(() =>
          window.books.addFolder(
            msg.from === 'apple-books' ? 'apple-books' : undefined,
          ),
        ),
      ]
    case 'DialogAnswered': {
      // The library after the change, newer than any scan asked while the
      // dialog was open: it is taken as the last answer
      const seq = model.scanSeq + 1
      return scannedStep({ ...model, scanSeq: seq }, msg.state, seq)
    }
    case 'RemoveFolder':
      return toLibrary(model, () => window.books.removeFolder(msg.folder))
    case 'SetAddTo':
      return toLibrary(model, () => window.books.setAddTo(msg.folder))
    case 'SetAddToDrive':
      return toLibrary(model, () => window.books.setAddToDrive())
    case 'ToggleGroup': {
      const closedGroups = toggledGroups(model.closedGroups, msg.id)
      return [{ ...model, closedGroups }, saveClosedGroupsCmd(closedGroups)]
    }
    case 'Rescan':
      return toLibrary(model, () => window.books.library())
    // The press keeps no state: its request carries the books listed then,
    // and its answer says how many books are new, whether or not a newer
    // request has taken the library meanwhile
    case 'LookForBooks': {
      if (model.library === null) {
        return toLibrary(model, () => window.books.library())
      }
      const before = model.library.files.map((file) => file.id)
      const seq = model.scanSeq + 1
      return [
        { ...model, scanSeq: seq },
        Task.attempt(
          Task.fromPromise(() => window.books.library()),
          (result) =>
            result.match<Msg>(
              (state) => ({ _tag: 'LookedForBooks', state, seq, before }),
              (error: unknown) => ({
                _tag: 'Toast',
                msg: showToast(
                  `Could not look for new books (${errorText(error)})`,
                  'Failed',
                ),
              }),
            ),
        ),
      ]
    }
    case 'LookedForBooks':
      return lookedForBooks(model, msg.state, msg.seq, msg.before)
    case 'Scanned':
      return scannedStep(model, msg.state, msg.seq)
    case 'BookRead': {
      // A book read again keeps when it was added, its place, the
      // chapters read in it, the scroll of its contents and its bookmarks
      const kept = model.books.find((book) => book.id === msg.book.id)
      const read: Book =
        kept === undefined
          ? msg.book
          : {
              ...msg.book,
              addedAt: kept.addedAt,
              position: kept.position,
              read: kept.read,
              marks: kept.marks,
              contentsScroll: kept.contentsScroll,
              bookmarks: kept.bookmarks,
            }
      const books = [
        ...model.books.filter((book) => book.id !== msg.book.id),
        read,
      ]
      return syncSoonFor(msg.book.id, model, [
        {
          ...model,
          books,
          readingTitles: Math.max(0, model.readingTitles - 1),
        },
        saveLibraryCmd(books),
      ])
    }
    case 'BookUnreadable':
      return [
        {
          ...model,
          unreadable: { ...model.unreadable, [msg.id]: msg.error },
          readingTitles: Math.max(0, model.readingTitles - 1),
        },
        Cmd.none(),
      ]
    case 'DownloadBook': {
      // As `OpenBook` does once answered: its contents slide in on a
      // phone, showing the download, or its reader for a place asked
      const [closed, closeCmd] = closeDialog(model)
      return andThen(
        andThen([closed, closeCmd], (shown) =>
          startOpening(shown, msg.id, msg.at, true),
        ),
        (opening) => showOnPhone(opening, msg.at === null ? 'toc' : 'content'),
      )
    }
    case 'DownloadProgressed':
      // A progress that comes after the end is left
      return model.downloads[msg.id]?._tag === 'Downloading'
        ? [
            {
              ...model,
              downloads: {
                ...model.downloads,
                [msg.id]: { _tag: 'Downloading', ...msg.progress },
              },
            },
            Cmd.none(),
          ]
        : [model, Cmd.none()]
    case 'Downloaded': {
      const library =
        model.library === null
          ? null
          : {
              ...model.library,
              files: model.library.files.map((file) =>
                file.id === msg.id ? { ...file, cached: true } : file,
              ),
            }
      const done: Model = {
        ...model,
        library,
        downloads: withoutDownload(model.downloads, msg.id),
      }
      // The link of a book of the web gives it again
      const [linked, linkCmd] = withWebLibrary(
        done,
        withLink(done.web, msg.id, false, Date.now()),
        true,
      )
      // The book still being opened opens; another picked meanwhile
      // leaves this one downloaded for later
      return model.opening._tag === 'Opening' && model.opening.id === msg.id
        ? [linked, Cmd.batch([linkCmd, openBookCmd(msg.id)])]
        : [linked, linkCmd]
    }
    case 'DownloadStopped': {
      // A download given up meanwhile (its book removed) leaves nothing
      if (model.downloads[msg.id] === undefined) {
        return [model, Cmd.none()]
      }
      const opening =
        model.opening._tag === 'Opening' && model.opening.id === msg.id
      if (msg.error === DOWNLOAD_CANCELLED) {
        const cancelled: Model = {
          ...model,
          downloads: withoutDownload(model.downloads, msg.id),
        }
        return opening ? closeBook(cancelled) : [cancelled, Cmd.none()]
      }
      const stopped: Model = {
        ...model,
        downloads: {
          ...model.downloads,
          [msg.id]: { _tag: 'Failed', error: msg.error },
        },
      }
      // A book of the web whose link no longer gives it: every device of
      // the sync key shows it, as none can download it any more
      return isDeadLinkError(msg.error)
        ? withWebLibrary(
            stopped,
            withLink(stopped.web, msg.id, true, Date.now()),
            true,
          )
        : [stopped, Cmd.none()]
    }
    case 'CancelDownload':
      return [model, cancelDownloadCmd(msg.id)]
    case 'RetryDownload': {
      const at =
        model.opening._tag === 'Opening' && model.opening.id === msg.id
          ? model.opening.at
          : null
      // From the row of the library on a phone, its page slides in again,
      // as for `OpenBook`; with no question (`asked`), the book is always
      // the one opening
      return andThen(startOpening(model, msg.id, at, true), (opening) =>
        showOnPhone(opening, at === null ? 'toc' : 'content'),
      )
    }
    case 'OpenBook':
      // A book opened starts with its bars shown
      return withBars(openBook(model, msg.id), 'content', { _tag: 'Show' })
    case 'BookOpened': {
      // Another book was picked meanwhile
      if (model.opening._tag !== 'Opening' || model.opening.id !== msg.id) {
        return [model, Cmd.none()]
      }
      const position =
        model.books.find((book) => book.id === msg.id)?.position ?? START
      const at: Place = model.opening.at ?? {
        chapter: position.chapter,
        target: { _tag: 'Progress', progress: position.progress },
      }
      const book: OpenBook = {
        id: msg.id,
        // The chapters the contents skip, with the labels read before
        epub: withKeptSections(model, msg.id, msg.epub),
        images: [],
        chapter: -1,
        content: null,
        failed: null,
        target: { _tag: 'Top' },
        moveTarget: { _tag: 'Top' },
        moveSeq: 0,
        pages: null,
        layout: null,
        counting: null,
        neighbours: [],
        onScreen: [],
      }
      // The chapters counted, from the book as it is now: for a book kept
      // before they were, and for a file changed since it was first read
      const counted = model.books.some((each) => each.id === msg.id)
        ? withBook(model, msg.id, (each) => ({
            ...each,
            ...chapterCountsOf(msg.epub),
          }))
        : // A book of Drive opened before it was read for its title
          {
            ...model,
            books: [
              ...model.books,
              {
                id: msg.id,
                title: msg.epub.title,
                author: msg.epub.author,
                addedAt: Date.now(),
                position: START,
                read: [],
                marks: {},
                ...chapterCountsOf(msg.epub),
                contentsScroll: CONTENTS_TOP,
                bookmarks: NO_BOOKMARKS,
              },
            ],
          }
      const moved = withSectionsDue(
        moveTo(counted, book, at.chapter, at.target),
        book,
      )
      // On a desktop the book shows in the reader, which a window made
      // narrow then shows as its page
      return screenOf(model.layout).phone
        ? moved
        : andThen(moved, (shown) => showOnPhone(shown, 'content'))
    }
    case 'ShowChapter': {
      const book = openBookOf(model)
      return book === null
        ? [model, Cmd.none()]
        : readOnPhone(moveTo(model, book, msg.chapter, msg.target))
    }
    case 'NextChapter': {
      const book = openBookOf(model)
      if (book === null || book.chapter >= book.epub.chapters.length - 1) {
        return [model, Cmd.none()]
      }
      // The move keeps the library, the mark with it
      return readOnPhone(
        moveTo(
          withChapterOnScreenRead(model, book, Date.now()),
          book,
          book.chapter + 1,
          { _tag: 'Top' },
        ),
      )
    }
    case 'GoTo': {
      const book = openBookOf(model)
      if (book === null) {
        return [model, Cmd.none()]
      }
      const chapter = chapterOf(book.epub, msg.path)
      if (chapter < 0) {
        return [model, Cmd.none()]
      }
      const target: Target =
        msg.fragment === null
          ? { _tag: 'Top' }
          : { _tag: 'Fragment', id: msg.fragment }
      if (msg.via === 'link') {
        return readOnPhone(moveTo(model, book, chapter, target))
      }
      // Picked in the table of contents: read, and kept at once
      const read = withBook(model, book.id, (each) =>
        withChapterRead(each, chapter, true, Date.now()),
      )
      const [moved, cmd] = readOnPhone(moveTo(read, book, chapter, target))
      return [moved, Cmd.batch([cmd, saveLibraryCmd(moved.books)])]
    }
    case 'ChapterLoaded': {
      const book = openBookOf(model)
      // Left meanwhile: its images are not shown
      if (book === null || book.id !== msg.id || book.chapter !== msg.chapter) {
        return [model, freeImagesCmd(msg.images)]
      }
      // Its neighbours read ahead, now that it shows
      const [shown, besideCmd] = withNeighbours(model, {
        ...book,
        content: msg.content,
        images: msg.images,
        failed: null,
      })
      const loaded: [Model, Cmd<Msg>] = [
        withOpenBook(model, shown),
        // The images of the chapter shown before
        Cmd.batch([freeImagesCmd(book.images), besideCmd]),
      ]
      // A chapter starts with the page controls of a phone hidden, the
      // page all text; Scroll mode shows its bars at the top of a chapter
      return model.reading.mode === 'swipe'
        ? withBars(loaded, 'content', { _tag: 'Hide' })
        : loaded
    }
    case 'NeighbourRead':
      return neighbourDone(
        model,
        msg.id,
        msg.chapter,
        { _tag: 'Read', content: msg.content, images: msg.images },
        msg.images,
      )
    case 'NeighbourFailed':
      return neighbourDone(model, msg.id, msg.chapter, { _tag: 'Failed' }, [])
    case 'Bars':
      return withBars([model, Cmd.none()], msg.page, msg.msg)
    case 'Scrolled':
    case 'Placed': {
      const book = openBookOf(model)
      if (book === null) {
        return [model, Cmd.none()]
      }
      return withBars(scrolledStep(model, msg, book), 'content', {
        _tag: msg._tag,
        top: msg.top,
      })
    }
    case 'PositionDue': {
      const book = openBookOf(model)
      return msg.seq === model.positionSeq
        ? syncSoonFor(book?.id ?? null, null, [
            model,
            saveLibraryCmd(model.books),
          ])
        : [model, Cmd.none()]
    }
    case 'ContentsScrolled': {
      const bars = { _tag: 'Scrolled', top: msg.top } as const
      // A book whose title is still being read has no scroll to keep
      if (!model.books.some((book) => book.id === msg.id)) {
        return withBars([model, Cmd.none()], 'toc', bars)
      }
      const seq = model.contentsSeq + 1
      return withBars(
        [
          {
            ...withBook(model, msg.id, (book) =>
              withContentsScroll(book, msg.progress, Date.now()),
            ),
            contentsSeq: seq,
          },
          Task.perform(Time.in(POSITION_DELAY_MS), (): Msg => ({
            _tag: 'ContentsScrollDue',
            seq,
          })),
        ],
        'toc',
        bars,
      )
    }
    case 'ContentsScrollDue':
      return msg.seq === model.contentsSeq
        ? [model, saveLibraryCmd(model.books)]
        : [model, Cmd.none()]
    case 'ContinueReading': {
      const book = openBookOf(model)
      const kept =
        book === null
          ? undefined
          : model.books.find((each) => each.id === book.id)
      if (book === null || kept === undefined) {
        return [model, Cmd.none()]
      }
      // Not read by the pick, as an entry picked is: the reader is in the
      // middle of it
      return readOnPhone(
        moveTo(model, book, kept.position.chapter, {
          _tag: 'Progress',
          progress: kept.position.progress,
        }),
      )
    }
    case 'ShownWhole': {
      const book = openBookOf(model)
      if (book === null) {
        return [model, Cmd.none()]
      }
      const kept = model.books.find((each) => each.id === book.id)
      if (kept === undefined || isChapterRead(kept, book.chapter)) {
        return [model, Cmd.none()]
      }
      const read = withChapterOnScreenRead(model, book, Date.now())
      return syncSoonFor(book.id, model, [read, saveLibraryCmd(read.books)])
    }
    case 'MarkChapter':
      return markChapter(model, msg.chapter, msg.read)
    case 'CountDue':
      return countDue(model, msg)
    case 'CountRead':
      return countRead(model, msg)
    case 'CountFailed':
      return counted(model, msg.id, msg.chapter, msg.layout, 0)
    case 'SectionsDue':
      return sectionsDue(model, msg.id)
    case 'SectionsRead':
      return sectionsRead(model, msg)
    case 'PagesCounted':
      return counted(model, msg.id, msg.chapter, msg.layout, msg.count)
    case 'Paginated':
      return paginated(model, msg)
    case 'TurnPage':
      return turnPage(model, msg.by)
    case 'ShowTocTab':
      return [{ ...model, tocTab: msg.tab }, Cmd.none()]
    case 'ToggleBookmark':
      return toggleBookmark(model)
    case 'BookmarkMade':
      return bookmarkMade(model, msg)
    case 'BookmarksOnScreen':
      return bookmarksOnScreen(model, msg)
    case 'GoToBookmark': {
      const book = openBookOf(model)
      const bookmark =
        book === null ? null : bookmarkOfBook(model, book.id, msg.id)
      return book === null || bookmark === null
        ? [model, Cmd.none()]
        : readOnPhone(
            moveTo(model, book, bookmark.chapter, {
              _tag: 'Text',
              progress: bookmark.progress,
              words: bookmark.words,
            }),
          )
    }
    case 'RenameBookmark':
      return renameBookmark(model, msg.id)
    case 'BookmarkNameChanged': {
      const dialog = dialogOf(model)
      return dialog?._tag === 'RenameBookmark'
        ? openDialog(model, { ...dialog, name: msg.name })
        : [model, Cmd.none()]
    }
    case 'BookmarkRenamed': {
      const dialog = dialogOf(model)
      if (dialog?._tag !== 'RenameBookmark') {
        return [model, Cmd.none()]
      }
      const [closed, closeCmd] = closeDialog(model)
      const [renamed, cmd] = changeBookmarks(closed, dialog.book, (bookmarks) =>
        withBookmarkName(bookmarks, dialog.id, dialog.name, Date.now()),
      )
      return [renamed, Cmd.batch([closeCmd, cmd])]
    }
    case 'RemoveBookmark':
      return removeBookmark(model, msg.id)
    case 'CopyReference': {
      const book = openBookOf(model)
      return [
        model,
        book === null
          ? Cmd.none()
          : copyReferenceCmd(book, model.theme.addMissingChapters),
      ]
    }
    case 'ReferenceCopied':
      return toastStep(
        { ...model, copiedReference: msg.key },
        showToast('Reference copied', 'Done'),
      )
    case 'CopyBookUrl':
      return [model, copyLinkCmd('Link', msg.url)]
    case 'CopyShareLink':
      return [model, copyLinkCmd('ShareLink', msg.url)]
    case 'Toast':
      return toastStep(model, msg.msg)
    case 'Tooltip': {
      const [tooltip, cmd] = tooltipUpdate(msg.msg, model.tooltip)
      return [
        { ...model, tooltip },
        cmd.map((sub): Msg => ({ _tag: 'Tooltip', msg: sub })),
      ]
    }
    case 'SharedLinkRead':
      return sharedLinkRead(model, msg.url, msg.id)
    case 'OpenAddFromUrl':
      return openDialog(model, {
        _tag: 'AddFromUrl',
        url: '',
        adding: { _tag: 'Typing' },
      })
    case 'AddFromUrlChanged': {
      const dialog = dialogOf(model)
      return dialog?._tag === 'AddFromUrl' && dialog.adding._tag !== 'Adding'
        ? openDialog(model, {
            ...dialog,
            url: msg.url,
            adding: { _tag: 'Typing' },
          })
        : [model, Cmd.none()]
    }
    case 'AddFromUrlSubmitted': {
      const dialog = dialogOf(model)
      if (dialog?._tag !== 'AddFromUrl' || dialog.adding._tag === 'Adding') {
        return [model, Cmd.none()]
      }
      // Told at once when the app would refuse it too
      const checked = checkBookUrl(dialog.url)
      return checked._tag === 'Refused'
        ? openDialog(model, {
            ...dialog,
            adding: { _tag: 'Failed', error: checked.error },
          })
        : andThen(
            andThen(
              openDialog(model, {
                ...dialog,
                adding: { _tag: 'Adding', url: checked.url },
              }),
              // The app keeps its copy while it is being added
              (opened) =>
                giveWebBooks({
                  ...opened,
                  addingUrls: [...opened.addingUrls, checked.url],
                }),
            ),
            (adding) => [adding, new AddFromUrlCmd(checked.url)],
          )
    }
    case 'AddedFromUrl':
      if (isSharedUrl(model, msg.url)) {
        return sharedBookAdded(model, msg.url, msg.book, msg.at)
      }
      // Add from URL closes its dialog either way: a book that was in the
      // library already shows nothing new, so a toast says which it was (a
      // share link opens the book instead)
      return andThen(
        addedFromUrl(
          { ...model, addingUrls: withoutUrl(model.addingUrls, msg.url) },
          msg.url,
          msg.book,
          msg.at,
        ),
        (added) =>
          toastStep(
            added,
            urlOf(model.web, msg.book.id) === null
              ? showToast('Book added', 'Done')
              : showToast('This book is in your library already', 'Info'),
          ),
      )
    case 'AddFromUrlFailed': {
      if (isSharedUrl(model, msg.url)) {
        return sharedBookFailed(model, msg.url, msg.error)
      }
      // Told in the dialog that waits for it, else as a notice
      const dialog = dialogOf(model)
      const done = {
        ...model,
        addingUrls: withoutUrl(model.addingUrls, msg.url),
      }
      return dialog?._tag === 'AddFromUrl' && isAddingUrl(model, msg.url)
        ? openDialog(done, {
            ...dialog,
            adding: { _tag: 'Failed', error: msg.error },
          })
        : [
            {
              ...done,
              notice: `Could not add the book of ${msg.url} (${msg.error})`,
            },
            Cmd.none(),
          ]
    }
    case 'MarkBook': {
      const book = openBookOf(model)
      if (book === null) {
        return [model, Cmd.none()]
      }
      const marked = withBook(model, book.id, (each) =>
        withBookRead(each, book.epub.chapters.length, msg.read, Date.now()),
      )
      return syncSoonFor(book.id, model, [marked, saveLibraryCmd(marked.books)])
    }
    case 'ShowCurrentEntry': {
      const book = openBookOf(model)
      const kept =
        book === null
          ? undefined
          : model.books.find((each) => each.id === book.id)
      const epub =
        book === null
          ? null
          : shownContents(book.epub, model.theme.addMissingChapters)
      if (
        book === null ||
        epub === null ||
        contentsTargetOf(epub, book.chapter, lastReadEntryOf(epub, kept)) ===
          null
      ) {
        return [model, Cmd.none()]
      }
      // The panel scrolls to the entry it shows as the target; on a phone
      // the bars show, as for a tap
      return withBars(
        [
          {
            ...model,
            contentsJump: {
              book: book.id,
              seq: (model.contentsJump?.seq ?? 0) + 1,
            },
          },
          Cmd.none(),
        ],
        'toc',
        { _tag: 'Show' },
      )
    }
    case 'OpenDialog': {
      const [opened, openCmd] = openDialog(model, msg.dialog)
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
    case 'WorkerVersionLoaded':
      return [
        { ...model, workerVersion: workerVersionOf(msg.deployed) },
        Cmd.none(),
      ]
    case 'CloseDialog':
      return closeDialog(model)
    case 'OpenSearch':
      return openSearch(model)
    case 'Search':
      return searchStep(model, msg.msg)
    case 'DialogOverlay':
      return dialogStep(model, msg.msg)
    case 'ShowSettingsTab':
      return dialogOf(model)?._tag === 'Settings'
        ? openDialog(model, { _tag: 'Settings', tab: msg.tab })
        : [model, Cmd.none()]
    case 'RemoveBook': {
      // The file goes to the Trash; the place reached in it is forgotten
      const books = model.books.filter((book) => book.id !== msg.id)
      const closing = openIdOf(model) === msg.id
      const [closed, closeCmd] = closeDialog(model)
      // A download of it on its way stops, with nothing kept
      const downloading = model.downloads[msg.id]?._tag === 'Downloading'
      const gone: Model = {
        ...closed,
        books,
        // Gone from the library at once, so back to it shows the library
        library:
          model.library === null
            ? null
            : {
                ...model.library,
                files: model.library.files.filter((file) => file.id !== msg.id),
              },
        opening: closing ? { _tag: 'None' } : model.opening,
        downloads: withoutDownload(model.downloads, msg.id),
      }
      // A book of the web leaves the library of every device of the key,
      // here through the list given to the app, as every change of that
      // list; any other book goes to the Trash
      const [asked, askCmd] = isWebId(msg.id)
        ? withWebLibrary(
            gone,
            withoutWebBook(model.web, msg.id, Date.now()),
            true,
          )
        : toLibrary(gone, () => window.books.trash(msg.id))
      return [
        asked,
        Cmd.batch([
          closeCmd,
          downloading ? cancelDownloadCmd(msg.id) : Cmd.none(),
          closing ? freeImages(model) : Cmd.none(),
          saveLibraryCmd(books),
          askCmd,
        ]),
      ]
    }
    case 'ChapterFailed': {
      const book = openBookOf(model)
      // Left meanwhile
      if (book === null || book.id !== msg.id || book.chapter !== msg.chapter) {
        return [model, Cmd.none()]
      }
      // Shown with its bars, so its Back is there: the view of the failure
      // has nothing to scroll that would show them
      return withBars(
        [
          {
            ...model,
            opening: { _tag: 'Open', book: { ...book, failed: msg.error } },
          },
          Cmd.none(),
        ],
        'content',
        { _tag: 'Show' },
      )
    }
    case 'RetryChapter': {
      const book = openBookOf(model)
      if (book === null || book.failed === null) {
        return [model, Cmd.none()]
      }
      // A book of Drive with no copy here (one not kept after a move to
      // Drive) is downloaded first, then opens at the same place
      const file = model.library?.files.find((each) => each.id === book.id)
      return needsDownload(file)
        ? startOpening(model, book.id, {
            chapter: book.chapter,
            target: book.moveTarget,
          })
        : [
            {
              ...model,
              opening: { _tag: 'Open', book: { ...book, failed: null } },
            },
            chapterCmd(book, book.chapter),
          ]
    }
    case 'Failed': {
      const noticed = { ...model, notice: msg.error }
      // A book being opened, or waiting for a scan that failed, is given
      // up, and a phone goes back to the library; one still downloading
      // stays, and opens once whole
      const downloading =
        model.opening._tag === 'Opening' &&
        model.downloads[model.opening.id]?._tag === 'Downloading'
      return (model.opening._tag === 'Opening' && !downloading) ||
        model.opening._tag === 'Wanted'
        ? closeBook(noticed)
        : [noticed, Cmd.none()]
    }
    case 'CloseNotice':
      return [{ ...model, notice: null }, Cmd.none()]
    case 'ExportBackup':
      return [model, exportBackupCmd(model)]
    // Saved, or the save dialog or share sheet closed with no choice
    case 'BackupExported':
      return msg.saved
        ? toastStep(model, showToast('Backup exported', 'Done'))
        : [model, Cmd.none()]
    case 'ImportBackup':
      return [model, openBackupCmd()]
    case 'BackupRead': {
      if (msg.text === null) {
        return [model, Cmd.none()]
      }
      const read = readEbookBackup(msg.text)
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
        ? openDialog(model, { ...dialog, confirm: true })
        : [model, Cmd.none()]
    }
    case 'RestoreBackup': {
      const dialog = dialogOf(model)
      return dialog?._tag === 'ImportBackup'
        ? restoreBackup(model, dialog.backup, msg.replace)
        : [model, Cmd.none()]
    }
    case 'PageOutdated':
      return [{ ...model, outdated: true }, Cmd.none()]
    // Another tab stored them: taken with the later change winning, so this
    // tab never saves its older copy over them. Written back only when this
    // tab holds something newer, which the other tab then takes the same
    // way and writes no more
    case 'LibraryFollowed': {
      const books = withFollowedBooks(model.books, msg.books)
      return [
        { ...model, books },
        sameBooks(books, msg.books) ? Cmd.none() : saveLibraryCmd(books),
      ]
    }
    case 'WebFollowed': {
      const web = mergeWeb(model.web, msg.web)
      const [followed, cmd] = followWeb(model, web)
      return [
        followed,
        sameWeb(web, msg.web) ? cmd : Cmd.batch([cmd, saveWebCmd(web)]),
      ]
    }
    case 'ReloadPage':
      return [
        model,
        Task.attempt(
          Task.fromLambda(() => window.location.reload()),
          (): Msg => ({ _tag: 'NoOp' }),
        ),
      ]
    case 'UrlChanged':
      return showPlace(
        { ...model, history: historyLanded(model.history, msg.index) },
        msg.appUrl,
      )
    case 'MoveInHistory':
      return [
        model,
        Task.attempt(
          Task.fromLambda(() => window.history.go(msg.by)),
          (): Msg => ({ _tag: 'NoOp' }),
        ),
      ]
    case 'Sync': {
      const [sync, cmd] = syncUpdate(msg.msg, model.sync, SYNC_ENV)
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
    case 'SyncDue':
      return msg.seq === model.syncSeq ? startSync(model) : [model, Cmd.none()]
    case 'SyncNow':
      return startSync(model)
    case 'SyncTick':
      return isTickDue(model.sync, msg.at)
        ? startSync(model)
        : [model, Cmd.none()]
    case 'SyncPulled':
      return syncPulled(model, msg.pulled.snapshot, msg.pulled.version, msg.at)
    case 'SyncPushed':
      // Another device wrote first: merge with what it wrote, and try again
      return runStep(model, pushedRun(model.sync, msg.pushed, msg.at, SYNC_ENV))
    case 'SyncRunFailed':
      return [
        syncStep(model, { _tag: 'SyncFailed', error: msg.error }),
        Cmd.none(),
      ]
    case 'ConnectDrive':
      return model.driveBusy
        ? [model, Cmd.none()]
        : [
            { ...model, driveBusy: true },
            Task.attempt(
              Task.fromPromise(() => window.books.connectDrive()),
              (result) =>
                result.match<Msg>(
                  ({ token, email }) => ({
                    _tag: 'DriveConnected',
                    token,
                    email,
                    at: Date.now(),
                  }),
                  (error) => ({ _tag: 'DriveFailed', error: errorText(error) }),
                ),
            ),
          ]
    case 'DriveConnected':
      return syncSoon(
        withDriveConnection(
          { ...model, driveBusy: false },
          { token: msg.token, email: msg.email, at: msg.at },
        ),
      )
    case 'DriveFailed':
      return [{ ...model, driveBusy: false, notice: msg.error }, Cmd.none()]
    case 'MoveToDriveFailed':
      // The move took the turn of the library: it is asked again, as an
      // answer to a scan that ran meanwhile was not taken
      return toLibrary({ ...model, driveBusy: false, notice: msg.error }, () =>
        window.books.library(),
      )
    case 'DisconnectDrive': {
      const drive: DriveConnection = { token: null, at: Date.now() }
      const [asked, cmd] = toLibrary({ ...model, drive }, () =>
        window.books.disconnectDrive(model.drive.token),
      )
      return syncSoon([asked, Cmd.batch([saveDriveCmd(drive), cmd])])
    }
    case 'MoveToDrive': {
      const seq = model.scanSeq + 1
      const [closed, closeCmd] = closeDialog(model)
      return [
        { ...closed, scanSeq: seq, driveBusy: true },
        Cmd.batch([
          closeCmd,
          Task.attempt(
            Task.fromPromise(() => window.books.moveToDrive(msg.id)),
            (result) =>
              result.match<Msg>(
                ({ state, id, trashError }) => ({
                  _tag: 'MovedToDrive',
                  state,
                  from: msg.id,
                  to: id,
                  trashError,
                  seq,
                }),
                (error) => ({
                  _tag: 'MoveToDriveFailed',
                  error: `Could not move the book to Google Drive (${errorText(error)})`,
                }),
              ),
          ),
        ]),
      ]
    }
    case 'ImportFromDrive':
      return model.driveBusy
        ? [model, Cmd.none()]
        : andThen(
            [
              { ...model, driveBusy: true },
              Task.attempt(
                Task.fromPromise(() => window.books.importFromDrive()),
                (result) =>
                  result.match<Msg>(
                    (imported) => ({ _tag: 'ImportedFromDrive', imported }),
                    (error) => ({
                      _tag: 'ImportFromDriveFailed',
                      error: `Could not import from Google Drive (${errorText(error)})`,
                    }),
                  ),
              ),
            ],
            closeDialog,
          )
    case 'ImportedFromDrive': {
      // The user picked in the browser meanwhile, and the scans asked when
      // the window came back were answered before the books joined: the
      // library is asked again
      const { failed, count } = msg.imported
      const books = count === 1 ? '1 book' : `${count} books`
      const asked = toLibrary(
        {
          ...model,
          driveBusy: false,
          notice:
            failed.length === 0
              ? model.notice
              : `${books} imported from Google Drive; not imported: ${failed.join('; ')}`,
        },
        () => window.books.library(),
      )
      // They join the Google Drive group, maybe closed or out of sight; none
      // picked (the tab of the Picker closed) says nothing
      return syncSoon(
        failed.length === 0 && count > 0
          ? andThen(asked, (each) =>
              toastStep(
                each,
                showToast(`${books} imported from Google Drive`, 'Done'),
              ),
            )
          : asked,
      )
    }
    case 'ImportFromDriveFailed':
      // Books may have joined before it failed
      return toLibrary({ ...model, driveBusy: false, notice: msg.error }, () =>
        window.books.library(),
      )
    case 'DriveEmailRead': {
      // A connection kept before the email was asked takes the one of its
      // own token, and syncs it to the other devices
      const drive = withEmail(model.drive, msg.token, msg.email)
      return drive === model.drive
        ? [model, Cmd.none()]
        : syncSoon([{ ...model, drive }, saveDriveCmd(drive)])
    }
    case 'MovedToDrive': {
      // The place and the chapters read go with the book to its new id, and
      // the book open stays open under it
      const moved: Model = {
        ...model,
        driveBusy: false,
        notice:
          msg.trashError === null
            ? model.notice
            : ON_PHONE
              ? `The book is in Google Drive, but its file on this iPhone could not be deleted (${msg.trashError})`
              : `The book is in Google Drive, but its file here could not go to the Trash (${msg.trashError})`,
        // A book the new id names already (read for its title from a scan
        // that listed it during the upload) gives way to the moved one
        books: model.books
          .filter((book) => book.id !== msg.to)
          .map((book) =>
            book.id === msg.from ? { ...book, id: msg.to } : book,
          ),
        opening:
          model.opening._tag === 'Open' && model.opening.book.id === msg.from
            ? {
                _tag: 'Open',
                book: { ...model.opening.book, id: msg.to },
              }
            : model.opening,
      }
      const [scanned, scanCmd] = scannedStep(moved, msg.state, msg.seq)
      // The row leaves its folder for the Google Drive group, maybe out of
      // sight: a toast says where it went, unless the notice tells more
      const [listed, cmd] =
        msg.trashError === null
          ? andThen([scanned, scanCmd], (each) =>
              toastStep(each, showToast('Moved to Google Drive', 'Done')),
            )
          : [scanned, scanCmd]
      const reading = rereadAfterMove(moved, msg.to)
      const reread =
        reading === null
          ? Cmd.none<Msg>()
          : chapterCmd(reading, reading.chapter)
      return syncSoon([
        listed,
        Cmd.batch([cmd, saveLibraryCmd(moved.books), reread]),
      ])
    }
  }
}

// The answer of Look for new books: taken as any scan (left when a newer
// request is on its way, whose answer takes the library), and a toast says
// how many books it lists that were not listed at the press, also when a
// scan on focus showed them first. A book moved to Drive meanwhile counts
// as new under its new id, a rare race left as it is: missing books that
// were found would be worse
const lookedForBooks = (
  model: Model,
  state: LibraryState,
  seq: number,
  before: string[],
): [Model, Cmd<Msg>] => {
  const known = new Set(before)
  const found = state.files.filter((file) => !known.has(file.id)).length
  return andThen(scannedStep(model, state, seq), (listed) =>
    toastStep(
      listed,
      found === 0
        ? showToast('No new books found', 'Info')
        : showToast(
            found === 1 ? '1 new book found' : `${found} new books found`,
            'Done',
          ),
    ),
  )
}

// A chapter of the book open marked by hand, from its control or the
// drawer of its actions
const markChapter = (
  model: Model,
  chapter: number,
  read: boolean,
): [Model, Cmd<Msg>] => {
  const book = openBookOf(model)
  if (book === null) {
    return [model, Cmd.none()]
  }
  const marked = withBook(model, book.id, (each) =>
    withChapterRead(each, chapter, read, Date.now()),
  )
  return syncSoonFor(book.id, model, [marked, saveLibraryCmd(marked.books)])
}

// --- The drawer of the actions of a row (`src/renderer/actions.tsx`)

// An action picked closes the drawer and does what the hover button of its
// row does, once: not while the drawer closes already, nor for a row it no
// longer shows
const actionsUpdate = (msg: ActionsMsg, model: Model): [Model, Cmd<Msg>] => {
  const drawerStep = (
    drawerMsg: ActionsMsg,
    from: Model,
  ): [Model, Cmd<Msg>] => {
    const [actions, cmd] = Drawer.update(drawerMsg, from.actions)
    return [
      { ...from, actions },
      cmd.map((sub): Msg => ({ _tag: 'Actions', msg: sub })),
    ]
  }
  if (msg._tag !== 'ContentMsg') {
    return msg._tag === 'Open'
      ? withTopBarsShown(drawerStep(msg, model))
      : drawerStep(msg, model)
  }
  if (
    !Drawer.isOpen(model.actions.animate) ||
    Drawer.getContent(msg.key)(model.actions)._tag === 'None'
  ) {
    return [model, Cmd.none()]
  }
  const [closed, closeCmd] = drawerStep({ _tag: 'Close' }, model)
  const [next, cmd] = rowActionStep(msg.msg, closed)
  return [next, Cmd.batch([closeCmd, cmd])]
}

const rowActionStep = (
  action: RowActionMsg,
  model: Model,
): [Model, Cmd<Msg>] => {
  switch (action._tag) {
    // A dialog that asks first, as from the hover button
    case 'OpenDialog':
      return openDialog(model, action.dialog)
    // Back or forward may have opened another book meanwhile: its chapter
    // of the same number is not the one the drawer showed
    case 'MarkChapter':
      return openBookOf(model)?.id === action.book
        ? markChapter(model, action.chapter, action.read)
        : [model, Cmd.none()]
    case 'CopyBookUrl':
      return [model, copyLinkCmd('Link', action.url)]
    case 'CopyShareLink':
      return [model, copyLinkCmd('ShareLink', action.url)]
    // As a chapter, a bookmark of the book the drawer showed
    case 'RenameBookmark':
      return openBookOf(model)?.id === action.book
        ? renameBookmark(model, action.id)
        : [model, Cmd.none()]
    case 'RemoveBookmark':
      return openBookOf(model)?.id === action.book
        ? removeBookmark(model, action.id)
        : [model, Cmd.none()]
  }
}

// --- Sync (`reader-ui/sync`, `src/renderer/sync/`)

const syncStep = (model: Model, msg: SyncMsg): Model => ({
  ...model,
  sync: syncUpdate(msg, model.sync, SYNC_ENV)[0],
})

// A change of a book to sync (one of Google Drive): the sync starts once no
// other change came for a while. A step that left the book as it was
// (`before`, none for a place kept once the scrolling stopped) is none
const syncSoonFor = (
  id: string | null,
  before: Model | null,
  [model, cmd]: [Model, Cmd<Msg>],
): [Model, Cmd<Msg>] => {
  const bookOf = (each: Model) => each.books.find((book) => book.id === id)
  if (
    model.sync._tag !== 'KeyOn' ||
    id === null ||
    !isSyncedId(id) ||
    (before !== null && bookOf(before) === bookOf(model))
  ) {
    return [model, cmd]
  }
  return syncSoon([model, cmd])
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

// Starts a sync, or asks for one more after the one running, never in a
// window that is out of date
const startSync = (model: Model): [Model, Cmd<Msg>] =>
  model.outdated
    ? [model, Cmd.none()]
    : runStep(model, startRun(model.sync, SYNC_ENV))

// The last sync of a Log out, or, when none can run (the window is out of
// date), the clearing at once
const lastSync = (model: Model): [Model, Cmd<Msg>] => {
  if (!model.outdated) {
    return startSync(model)
  }
  const [sync, cmd] = syncUpdate(
    { _tag: 'LastSyncSkipped' },
    model.sync,
    SYNC_ENV,
  )
  return [{ ...model, sync }, cmd.map((msg): Msg => ({ _tag: 'Sync', msg }))]
}

// A sync over: another one follows if something changed meanwhile
const syncFinished = (model: Model, at: number): [Model, Cmd<Msg>] =>
  runStep(model, finishRun(model.sync, at, SYNC_ENV))

// What the key holds, merged with this device and made true here, then sent
// back when the merge changed it
const syncPulled = (
  model: Model,
  remote: Snapshot | null,
  version: number | null,
  at: number,
): [Model, Cmd<Msg>] => {
  if (model.sync._tag !== 'KeyOn') {
    return [model, Cmd.none()]
  }
  const { key, replacing, joining } = model.sync
  // Joined with Replace: this device takes the synced data alone, its
  // profile included; with nothing synced yet there is nothing to replace
  // with, and it merges
  const replace = replacing && remote !== null
  const merged = mergeSnapshots(
    replace
      ? { ...EMPTY_SNAPSHOT, settings: settingsBoxHere(model, true) }
      : snapshotOf(
          model.books,
          model.drive,
          profileEntryOf(model.profile),
          settingsBoxHere(model, false),
          isSyncedId,
          model.web,
        ),
    remote ?? EMPTY_SNAPSHOT,
  )
  const books = booksOf(merged, model.books)
  const taken: Model = replacing
    ? syncStep({ ...model, books }, { _tag: 'Replaced' })
    : { ...model, books }
  const [followed, followCmd] = followOpenBook(model, taken)
  // Drive connected or disconnected on another device: the app takes it
  const [connected, driveCmd] = sameDrive(merged.drive, model.drive)
    ? [followed, Cmd.none<Msg>()]
    : withDriveConnection(followed, merged.drive)
  // Books of the web added or removed on another device: the app lists
  // them (sent back with the push below)
  const [webbed, webCmd] = withWebLibrary(connected, merged.web, false)
  // The name and picture chosen last, on every device; an account with
  // none in its box (joined here) gets one, sent at the next sync
  const [profiled, profileCmd] = update(
    {
      _tag: 'Profile',
      msg:
        merged.profile === null
          ? { _tag: 'Make', joining }
          : syncedProfileMsg(merged.profile),
    },
    webbed,
  )
  // The settings of the account, and the devices of the key
  const [applied, settingsCmd] = applySettings(
    [profiled, Cmd.none()],
    merged.settings,
    replace,
  )
  const saved = Cmd.batch([
    followCmd,
    driveCmd,
    webCmd,
    profileCmd,
    settingsCmd,
    saveLibraryCmd(applied.books),
  ])
  // Nothing new for the server: the sync is over
  if (remote !== null && sameSnapshot(merged, remote)) {
    const [finished, finishCmd] = syncFinished(applied, at)
    return [finished, Cmd.batch([saved, finishCmd])]
  }
  return [applied, Cmd.batch([saved, pushCmd(key, merged, version)])]
}

// --- The backup file (`sync/backup.ts`)

const everyBook = (): boolean => true

// What this device keeps, as a backup file: the snapshot of its box with
// every book and no connection of Google Drive, the settings of this
// device apart, and the library folders
export const backupOf = (model: Model, at: number): EbookBackup => {
  const snapshot = snapshotOf(
    model.books,
    NO_DRIVE,
    profileEntryOf(model.profile),
    settingsBoxHere(model, false),
    everyBook,
    model.web,
  )
  const { settings, device } = backupSettingsOf(
    snapshot.settings,
    model.settingsSync,
  )
  const library = model.library?.settings ?? null
  return {
    app: 'ebook-reader',
    exportedAt: at,
    snapshot: { ...snapshot, settings },
    device,
    local: {
      library:
        library === null
          ? null
          : {
              folders: library.folders,
              addTo: library.addTo,
              addToDrive: library.addToDrive,
            },
      contents: Object.fromEntries(
        model.books
          .filter((book) => book.contentsScroll.at > 0)
          .map((book) => [book.id, book.contentsScroll]),
      ),
    },
  }
}

// The scroll of the contents of each book once a file is taken: the one of
// the file with Replace (the top for a book it has none of), and with Merge
// the later of the two
const withContentsScrolls = (
  books: Book[],
  scrolls: EbookBackup['local']['contents'],
  replace: boolean,
): Book[] =>
  books.map((book) => {
    const kept = scrolls[book.id]
    return replace
      ? { ...book, contentsScroll: kept ?? CONTENTS_TOP }
      : kept !== undefined && kept.at > book.contentsScroll.at
        ? { ...book, contentsScroll: kept }
        : book
  })

// A backup file taken on this device as a join of a sync key takes a box:
// with Merge the books of both, the later place and mark winning; with
// Replace the file alone, every book only here started again. The
// connection of Google Drive stays as it is here, the profile is taken
// only with a sync account, the settings of the device the file was made
// on are taken with Replace (with Merge when they changed later than the
// ones here), and the app takes the library folders of the file
// (`restoreLibrary`)
export const restoreBackup = (
  model: Model,
  backup: EbookBackup,
  replace: boolean,
): [Model, Cmd<Msg>] => {
  const [closed, closeCmd] = closeDialog(model)
  const here: Snapshot = replace
    ? {
        ...EMPTY_SNAPSHOT,
        drive: model.drive,
        settings: settingsBoxHere(model, true),
      }
    : snapshotOf(
        model.books,
        model.drive,
        profileEntryOf(model.profile),
        settingsBoxHere(model, false),
        everyBook,
        model.web,
      )
  const merged = mergeSnapshots(here, {
    ...backup.snapshot,
    drive: model.drive,
  })
  const books = withContentsScrolls(
    booksOf(merged, model.books, everyBook),
    backup.local.contents,
    replace,
  )
  const [opened, followCmd] = followOpenBook(model, { ...closed, books })
  // The books of the web of the file, listed by the app
  const [followed, webCmd] = withWebLibrary(opened, merged.web, false)
  const profile = replace
    ? (backup.snapshot.profile ?? profileEntryOf(model.profile))
    : merged.profile
  const [profiled, profileCmd] =
    model.sync._tag === 'KeyOn' && profile !== null
      ? update({ _tag: 'Profile', msg: syncedProfileMsg(profile) }, followed)
      : [followed, Cmd.none<Msg>()]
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
          { _tag: 'SettingsSync', msg: { _tag: 'TakeDevice', entry: device } },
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
      followCmd,
      webCmd,
      profileCmd,
      settingsCmd,
      deviceCmd,
      saveLibraryCmd(restored.books),
      dialogCmd(() => window.books.restoreLibrary(replace)),
    ]),
  ])
}

// Writes the backup file: to the share sheet on a phone, else saved where
// the user picks with the save dialog of the app
const exportBackupCmd = (model: Model): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() => {
      const at = Date.now()
      const name = backupFileName(APP_NAME, at)
      const text = backupText(backupOf(model, at))
      return ON_PHONE
        ? saveFile(name, text, true, false)
        : window.books.saveBackup(name, text)
    }),
    (result) =>
      result.match<Msg>(
        (saved): Msg => ({ _tag: 'BackupExported', saved }),
        failed('Could not export the backup'),
      ),
  )

// Picks a backup file with the open dialog of the app, or the document
// picker of a phone
const openBackupCmd = (): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() => window.books.openBackup()),
    (result) =>
      result.match<Msg>(
        (text) => ({ _tag: 'BackupRead', text }),
        failed('Could not read the backup'),
      ),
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
    APP_READING_DEFAULTS,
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
    (step, msg) => andThen(step, (each) => update(msg, each)),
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
  step: [Model, Cmd<Msg>],
): [Model, Cmd<Msg>] => {
  const names = changedSettings(settingsOf(before), settingsOf(step[0]))
  return names.length === 0
    ? step
    : andThen(step, (after) =>
        settingsSyncStep(
          after,
          settingsSyncUpdate(
            { _tag: 'Changed', names },
            after.settingsSync,
            settingsOf(after),
            STORE,
            APP_READING_DEFAULTS,
          ),
        ),
      )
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
    APP_READING_DEFAULTS,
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

// Another connection of Drive, kept here, and the library listed with it
const withDriveConnection = (
  model: Model,
  drive: DriveConnection,
): [Model, Cmd<Msg>] => {
  const [listed, cmd] = toLibrary({ ...model, drive }, () =>
    withDrive(drive.token),
  )
  return [listed, Cmd.batch([saveDriveCmd(drive), cmd])]
}

// A change to sync soon: the connection of Drive, a book moved to it, or
// the name and picture of the profile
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

// The book open, read further on another device since: the reader goes to
// the place reached there. A place the merge left as it was (the reader
// still at the place a link went to included) moves nothing
const followOpenBook = (before: Model, model: Model): [Model, Cmd<Msg>] => {
  const open = openBookOf(model)
  const positionIn = (each: Model) =>
    each.books.find((book) => book.id === open?.id)?.position
  const position = positionIn(model)
  const was = positionIn(before)
  if (
    open === null ||
    position === undefined ||
    (was !== undefined &&
      was.chapter === position.chapter &&
      was.progress === position.progress)
  ) {
    return [model, Cmd.none()]
  }
  return moveTo(model, open, position.chapter, {
    _tag: 'Progress',
    progress: position.progress,
  })
}

// A pull or push that failed: the account of the key deleted logs this
// device out and clears it (or refuses a key just joined), anything else
// is said in the sync key card
export const runFailed = (error: unknown): Msg =>
  error instanceof AccountDeletedError
    ? { _tag: 'Sync', msg: { _tag: 'AccountDeleted' } }
    : { _tag: 'SyncRunFailed', error: runErrorText(error) }

const pullCmd = (key: string): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() => pullSnapshot(SYNC_SERVER, key)),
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
    Task.fromPromise(() => pushSnapshot(SYNC_SERVER, key, snapshot, version)),
    (result) =>
      result.match<Msg>(
        (pushed) => ({ _tag: 'SyncPushed', pushed, at: Date.now() }),
        runFailed,
      ),
  )

// --- The URL (`src/url.ts`)

// The reader moved to a place: the book and the place in it. A book that
// is not in the library any more falls back to the library; before the
// first scan, the book waits for it (`Wanted`)
export const showPlace = (
  model: Model,
  appUrl: AppUrl,
  instant = false,
): [Model, Cmd<Msg>] => {
  if (appUrl.book === null) {
    // On a phone the contents slide away first, and the book closes once
    // they are gone (`layoutStep`)
    return model.opening._tag === 'None' ||
      (screenOf(model.layout).phone && isPageShown(model.layout, 'toc'))
      ? showOnPhone(model, 'books', instant)
      : closeBook(model)
  }
  const { id, at } = appUrl.book
  const open = openBookOf(model)
  const paged = (step: [Model, Cmd<Msg>]) =>
    andThen(step, (placed) => showPage(placed, appUrl.page, instant))
  // The book open stays where it is for a URL that names no place in it
  if (open?.id === id) {
    return at === null
      ? paged([model, Cmd.none()])
      : paged(moveTo(model, open, at.chapter, at.target))
  }
  if (model.opening._tag === 'Opening' && model.opening.id === id) {
    return paged([{ ...model, opening: { ...model.opening, at } }, Cmd.none()])
  }
  if (model.library === null) {
    return paged([
      { ...model, opening: { _tag: 'Wanted', id, at } },
      freeImages(model),
    ])
  }
  return isReadable(model, id)
    ? paged(startOpening(model, id, at))
    : closeBook(model)
}

// The pages of a phone the URL names over the book: its contents or the
// reader. A URL with no page, from a desktop, shows the reader, as a move
// there does
const showPage = (
  model: Model,
  page: PhonePage | null,
  instant: boolean,
): [Model, Cmd<Msg>] => {
  switch (page) {
    case 'contents':
      return showOnPhone(model, 'toc', instant)
    case 'reader':
    case null:
      return showOnPhone(model, 'content', instant)
  }
}

// A move in the book, on a phone, shows the reader
const readOnPhone = (step: [Model, Cmd<Msg>]): [Model, Cmd<Msg>] =>
  andThen(step, (moved) => showOnPhone(moved, 'content'))

// The window opens on the place of its URL, or with none (a start of the
// app) on the book and the pages left open (`startUrlOf`), and the URL is
// corrected to how that place is spelled, at the index of its entry
// (`historyOnLoad`)
export const initWrapper = (): [Model, Cmd<Msg>] => {
  const [model, cmd] = init()
  const loaded = historyOnLoad(window.history.state)
  const location = `${window.location.search}${window.location.hash}`
  const shared = sharedUrlOf(location)
  // A share link opens the library while its book is worked out
  const [shown, placeCmd] =
    shared !== null
      ? startShare({ ...model, history: loaded }, shared)
      : showPlace(
          { ...model, history: loaded },
          startUrlOf(decodeAppUrl(location), loadLastOpen(STORE)),
          true,
        )
  const write: UrlWrite = { _tag: 'ReplaceUrl', place: placeTextOf(shown) }
  const history = historyAfter(loaded, write)
  return [
    { ...shown, history },
    Cmd.batch([urlCmd(write, history, history), cmd, placeCmd]),
  ]
}

// The one wrapper around `update`: after every step the URL follows the
// model (`urlWriteOf`), and the model follows where the window is in its
// history (`historyAfter`). Its command answers only `NoOp`, so it never
// writes twice
export const withUrl = (
  msg: Msg,
  before: Model,
  [model, cmd]: [Model, Cmd<Msg>],
): [Model, Cmd<Msg>] => {
  const write = urlWriteOf(msg, before, model)
  if (write === null) {
    return [model, cmd]
  }
  const history = historyAfter(model.history, write)
  return [
    { ...model, history },
    Cmd.batch([urlCmd(write, model.history, history), cmd]),
  ]
}

export const updateWrapper = (msg: Msg, model: Model): [Model, Cmd<Msg>] =>
  withUrl(msg, model, update(msg, model))

// Pushes or replaces the entries of the history (no popstate fires for
// them), on the path the window loaded: the file of the app, or the dev
// server. The place and the index of each entry are its state
// (`entryWrites`), which back and forward read (`UrlChanged`). The book and
// the page of the place written are kept too (`keepLastOpen`), for a start
// of the app, whose URL names none; back writes no place of its own, the
// `UrlChanged` of its landing does. A window out of date writes the history
// but not the store, which refuses it, as every write it makes
// (`OutdatedPageError`)
const urlCmd = (
  write: UrlWrite,
  before: HistoryPlace,
  after: HistoryPlace,
): Cmd<Msg> =>
  Task.attempt(
    Task.fromLambda(() => {
      for (const entry of entryWrites(write, before, after)) {
        const url = `${window.location.pathname}${entry.url}`
        switch (entry._tag) {
          case 'Replace':
            window.history.replaceState(entry.state, '', url)
            break
          case 'Push':
            window.history.pushState(entry.state, '', url)
            break
        }
      }
      switch (write._tag) {
        case 'PushUrl':
        case 'ReplaceUrl':
          keepLastOpen(STORE, write.place)
          break
        case 'BackUrl':
          window.history.back()
          break
      }
    }),
    (): Msg => ({ _tag: 'NoOp' }),
  )

// The epub of the book open, for the views
export const openEpubOf = (model: Model): Epub | null =>
  openBookOf(model)?.epub ?? null
