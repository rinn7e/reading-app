/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import * as EqClass from 'fp-ts/Eq'
import * as O from 'fp-ts/Option'
import * as A from 'fp-ts/ReadonlyArray'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { type BarsModel, type BarsMsg } from 'reader-ui/layout/bars'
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
import { type Pulled, type Pushed } from 'reader-ui/sync/remote'
import {
  type DeviceKind,
  type SettingsSyncModel,
  type SettingsSyncMsg,
} from 'reader-ui/sync/settings'
import { type SyncModel, type SyncMsg } from 'reader-ui/sync/sync'
import { type ThemeModel, type ThemeMsg } from 'reader-ui/theme/theme'
import { type ToastModel, type ToastMsg } from 'reader-ui/toast/toast'
import { type TooltipModel, type TooltipMsg } from 'reader-ui/tooltip/tooltip'

import {
  type DownloadProgress,
  type ImportedFromDrive,
  type LibraryState,
  type WebBookRef,
} from '../shared/api'
import { type ActionsModel, type ActionsMsg } from './actions'
import { type Panel } from './app'
import { type PageCounts } from './book-pages'
import { type Download } from './download'
import { type DriveConnection } from './drive'
import { type Epub, type SectionLabels } from './epub/epub'
import { type Book } from './library'
import { type PageBox, type Pagination } from './pages'
import { type Found, FoundEq } from './search'
import { type KeptSections } from './sections'
import { type EbookBackup } from './sync/backup'
import { type Snapshot } from './sync/snapshot'
import { type AppUrl, type HistoryPlace } from './url'
import { type WebLibrary } from './web'

// Where the reader goes in a chapter once it shows: back to where it was
// left, to a place of the contents, to the top, to the first of the
// words of a search, which it marks (folded, `queryWords`), or to the page
// of a bookmark, found again by its words whatever the layout, or else at
// its progress
export type Target =
  | { _tag: 'Progress'; progress: number }
  | { _tag: 'Fragment'; id: string }
  | { _tag: 'Top' }
  | { _tag: 'Match'; words: string[] }
  | { _tag: 'Text'; progress: number; words: string }

export const TargetEq: EqClass.Eq<Target> = EqClass.fromEquals((x, y) => {
  switch (x._tag) {
    case 'Progress':
      return y._tag === 'Progress' && x.progress === y.progress
    case 'Fragment':
      return y._tag === 'Fragment' && x.id === y.id
    case 'Top':
      return y._tag === 'Top'
    case 'Match':
      return y._tag === 'Match' && A.getEq(S.Eq).equals(x.words, y.words)
    case 'Text':
      return (
        y._tag === 'Text' && x.progress === y.progress && x.words === y.words
      )
  }
})

// A chapter of a book and the place to go to in it
export interface Place {
  chapter: number
  target: Target
}

// The content of a chapter, ready for the sanitizer
export interface ChapterContent {
  html: string
  base: string
}

export const ChapterContentEq: EqClass.Eq<ChapterContent> =
  EqClass.struct<ChapterContent>({ html: S.Eq, base: S.Eq })

// Where a bookmark is made, read from the reader: the page shown and its
// first words, in Swipe mode, or the place of the scroll and the first
// words of the first line at the top, in Scroll mode
export type BookmarkPlace =
  { page: number; words: string } | { progress: number; words: string }

// The book open: its package and contents read once, then one chapter at a
// time with its images
export interface OpenBook {
  id: string
  epub: Epub
  // The `blob:` addresses of the images of the chapter on screen, freed
  // when another is shown or the book closes
  images: string[]
  chapter: number
  // None while the chapter is being read
  content: ChapterContent | null
  // Why the chapter on screen could not be read (its file gone meanwhile),
  // shown with Retry in place of its content
  failed: string | null
  // The place the reader was moved to in the chapter, followed by a scroll
  // of the reader (`Scrolled`, not the jump of the move, `Placed`): where
  // the reader is in it, for the URL
  target: Target
  // The target of the last move, which a scroll leaves as it is: the place
  // the reader goes to, once per move
  moveTarget: Target
  // Counts the moves, so the reader goes to the target of each once
  moveSeq: number
  // In Swipe mode, the chapter on screen in pages as the reader measured it
  // (`Paginated`): its count, the page shown and the pages of its
  // bookmarks; none in Scroll mode, and until the reader laid the chapter
  // out in pages
  pages: Pagination | null
  // In Swipe mode, the layout the chapter on screen was last laid out in:
  // its key (`layoutKeyOf`), whose counts of the pages of the chapters
  // number the pages of the book, and the box of a page, which the counter
  // lays the other chapters out in; none in Scroll mode, and until the
  // reader first laid a chapter out in pages
  layout: PageLayout | null
  // A chapter whose pages are being counted off screen, in that layout
  counting: Counting | null
  // In Swipe mode, the chapters just before and after the one on screen,
  // read ahead once it shows, which the reader lays out beside it so a
  // turn across chapters slides as any other; none in Scroll mode
  neighbours: readonly Neighbour[]
  // In Scroll mode, the bookmarks of the chapter on screen whose words are
  // within the text shown, by id, as the reader measured them
  // (`BookmarksOnScreen`): the bookmark button is on while there is one;
  // none in Swipe mode, whose pages say it (`pages`)
  onScreen: readonly string[]
}

// A chapter beside the one on screen: being read, read with its content
// and the `blob:` addresses of its images (freed once it is no longer
// beside the chapter on screen), or not read (a turn to it then reads it
// as a move of before)
export interface Neighbour {
  chapter: number
  step:
    | { _tag: 'Reading' }
    | { _tag: 'Read'; content: ChapterContent; images: string[] }
    | { _tag: 'Failed' }
}

export interface PageLayout {
  key: string
  box: PageBox
}

// A chapter being counted (`PageCounterMemo`): waiting for the reader to
// be idle, being read, then laid out off screen with its content and the
// `blob:` addresses of its images, freed once counted
export interface Counting {
  chapter: number
  layout: string
  step:
    | { _tag: 'Waiting' }
    | { _tag: 'Reading' }
    | { _tag: 'Laying'; content: ChapterContent; images: string[] }
}

// A book named by the URL opens at its place; one opened from the library
// opens where it was left (`at` none)
export type Opening =
  | { _tag: 'None' }
  // Named by the URL before the library was first looked at: the main
  // process can read a book only once a scan found it. Only while
  // `library` is none: the first scan opens it or gives it up
  | { _tag: 'Wanted'; id: string; at: Place | null }
  | { _tag: 'Opening'; id: string; at: Place | null }
  | { _tag: 'Open'; book: OpenBook }

// Profile first: who this reader is, sync and Google Drive, and About
export type SettingsTab = 'profile' | 'library' | 'customize'

// How the adding of a book from a URL goes: typed, being downloaded by the
// app from the address sent, so only its answer is taken by the dialog, or
// refused with why
export type AddingFromUrl =
  | { _tag: 'Typing' }
  | { _tag: 'Adding'; url: string }
  | { _tag: 'Failed'; error: string }

export const AddingFromUrlEq: EqClass.Eq<AddingFromUrl> = EqClass.fromEquals(
  (x, y) => {
    switch (x._tag) {
      case 'Typing':
        return y._tag === 'Typing'
      case 'Adding':
        return y._tag === 'Adding' && x.url === y.url
      case 'Failed':
        return y._tag === 'Failed' && x.error === y.error
    }
  },
)

export type Dialog =
  | { _tag: 'Settings'; tab: SettingsTab }
  | { _tag: 'RemoveBook'; id: string }
  | { _tag: 'MoveToDrive'; id: string }
  // A large book of Drive, on a phone: downloaded only once the user says
  // so, at the place it was opened at
  | { _tag: 'BigDownload'; id: string; at: Place | null }
  // The search of the books (`search` of the model): a result opens a
  // book, or a chapter at the first word found
  | { _tag: 'Search' }
  // A backup file read, asking Merge or Replace, and whether Replace is
  // being confirmed
  | { _tag: 'ImportBackup'; backup: EbookBackup; confirm: boolean }
  // A book added from the `https` address of an EPUB file: the address
  // typed, and how its adding goes
  | { _tag: 'AddFromUrl'; url: string; adding: AddingFromUrl }
  // A bookmark of a book renamed: the name typed, its words when it has
  // none
  | { _tag: 'RenameBookmark'; book: string; id: string; name: string }

export const SearchEq = getSearchModelEq<Found>(FoundEq)

export const PlaceEq: EqClass.Eq<Place> = EqClass.struct<Place>({
  chapter: N.Eq,
  target: TargetEq,
})

export const DialogEq: EqClass.Eq<Dialog> = EqClass.fromEquals((x, y) => {
  switch (x._tag) {
    case 'Settings':
      return y._tag === 'Settings' && S.Eq.equals(x.tab, y.tab)
    case 'RemoveBook':
    case 'MoveToDrive':
      return y._tag === x._tag && S.Eq.equals(x.id, y.id)
    case 'BigDownload':
      return (
        y._tag === 'BigDownload' &&
        S.Eq.equals(x.id, y.id) &&
        NullableEq(PlaceEq).equals(x.at, y.at)
      )
    case 'Search':
      return y._tag === 'Search'
    case 'ImportBackup':
      return (
        y._tag === 'ImportBackup' &&
        // One export, by when it was made to the millisecond
        x.backup.exportedAt === y.backup.exportedAt &&
        x.confirm === y.confirm
      )
    case 'AddFromUrl':
      return (
        y._tag === 'AddFromUrl' &&
        x.url === y.url &&
        AddingFromUrlEq.equals(x.adding, y.adding)
      )
    case 'RenameBookmark':
      return (
        y._tag === 'RenameBookmark' &&
        x.book === y.book &&
        x.id === y.id &&
        x.name === y.name
      )
  }
})

// Another tab of the settings is the same dialog; a dialog about another
// book is another one
const dialogKey = (dialog: Dialog): string => {
  switch (dialog._tag) {
    case 'Settings':
      return 'settings'
    case 'RemoveBook':
    case 'MoveToDrive':
      return `${dialog._tag}:${dialog.id}`
    case 'BigDownload':
      return `BigDownload:${dialog.id}`
    // The same search as it goes on
    case 'Search':
      return 'search'
    case 'ImportBackup':
      return 'import-backup'
    // The same form as it is typed in
    case 'AddFromUrl':
      return 'add-from-url'
    case 'RenameBookmark':
      return `RenameBookmark:${dialog.id}`
  }
}

// A dialog on a desktop, a sheet from the bottom on a phone, named by its
// title (`dialogView` and `sheetDialogView` of `reader-ui/layout/view`)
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

// What the Table of contents panel lists: the entries of the book open, or
// its bookmarks (in Swipe mode)
export type TocTab = 'contents' | 'bookmarks'

// A press of the button of the header of the contents: in which book, and
// its count
export interface ContentsJump {
  book: string
  seq: number
}

// A share link being taken: the URL of its book, checked as Add from URL
// checks one, while its id is worked out (`bookIdOf`), then while its book
// is added under that id
export type Sharing =
  { _tag: 'Naming'; url: string } | { _tag: 'Adding'; url: string; id: string }

export interface Model {
  layout: LayoutModel<Panel>
  reading: Reading
  theme: ThemeModel
  // Who this reader is: a name and a picture, which belong to the sync
  // account, none without one (`reader-ui/profile/profile`)
  profile: ProfileState
  // This device and the settings of the sync account as it knows them:
  // which it keeps for itself, and the devices of the key
  settingsSync: SettingsSyncModel
  // The kind of this device decided on start: the one it keeps with its id,
  // or the one its id is then made with (`startKindOf` and `kindHere` of
  // `reader-ui/sync/settings`), whose reading settings a new reader starts
  // from
  startKind: DeviceKind
  // The library folders and the books found in them and in Google Drive,
  // none before the first scan
  library: LibraryState | null
  // What was read from each book found (its title and author) and the
  // place reached in it, by its id, kept on this device
  books: Book[]
  // The groups of the Books panel closed, by their id (`group.ts`), kept
  // on this device
  closedGroups: string[]
  // The pages of each chapter of the books read in Swipe mode, by book and
  // by layout (`book-pages.ts`), kept on this device, never synced
  pageCounts: PageCounts
  // The labels of the chapters each book leaves out of its contents, read
  // in the background (`sections.ts`), kept on this device, never synced
  sections: KeptSections
  // Why a book found cannot be read (a book bought in Apple Books, locked
  // to it), by its id, so it is not read again on every scan
  unreadable: Record<string, string>
  opening: Opening
  // The dialog open, or sliding away (`dialogOf`)
  dialog: OverlayModel<Dialog>
  // The search, kept as its dialog left it for the life of the page, so it
  // opens again with its words, results and the result picked
  search: SearchModel<Found>
  // Books found being read for their title
  readingTitles: number
  // The downloads of books of Drive, on their way or failed, by the id of
  // the book: shown on its row and in the Reader while it is being opened
  downloads: Record<string, Download>
  // Counts the requests to the library, so an answer older than the last
  // one (a scan that ran while a book went to the Trash) is not taken
  scanSeq: number
  // The last problem to tell, until the next one or until closed
  notice: string | null
  // The place a reference was copied for (`referenceKey`), so the button
  // shows it done while the reader stays there
  copiedReference: string | null
  // A short message that answers a press with no result on screen (a link
  // copied, or why not), the button of which shows a check meanwhile
  toast: ToastModel
  // The tooltip of a button of a desktop, one at a time
  tooltip: TooltipModel
  // Counts the scrolls, so only the last of a burst keeps the place
  positionSeq: number
  // Counts the scrolls of the table of contents, so only the last of a
  // burst is kept
  contentsSeq: number
  // The last press of the button that scrolls the contents to the current
  // entry (`ShowCurrentEntry`), numbered, so the panel scrolls once per
  // press, not when it is drawn again; none before the first press
  contentsJump: ContentsJump | null
  // What the Table of contents panel lists, not kept: it opens on the
  // contents
  tocTab: TocTab
  // A newer release took over the stored data in another window: this one
  // saves nothing more and asks to be reloaded
  outdated: boolean
  // Where the window is in its history, so back and forward show whether
  // there is an entry that way
  history: HistoryPlace
  // The sync key and how the last sync went (`reader-ui/sync/sync`)
  sync: SyncModel
  // Counts the changes to sync, so only the last of a burst starts one
  syncSeq: number
  // The connection of Google Drive, kept on this device and in the box of
  // the sync key (`drive.ts`)
  drive: DriveConnection
  // The books added from a URL and their removals, kept on this device and
  // in the box of the sync key (`web.ts`)
  web: WebLibrary
  // The addresses the app is downloading to add a book, given to the app
  // with each list of the books of the web, so it keeps their copies
  addingUrls: string[]
  // A share link being taken (`?url=`): the URL of its book, then also the
  // id of that book, while it downloads to be added. The window spells it
  // in its URL meanwhile (`placeTextOf`)
  sharing: Sharing | null
  // Google Drive is being connected in the browser, books are being picked
  // in the Google Picker, or a book moved to it
  driveBusy: boolean
  // The release of the Worker, the sync server, asked when the settings
  // open, for the About section
  workerVersion: WorkerVersion
  // The device has no hover (a phone, a tablet): its rows open their
  // actions from a drawer, by their `...` button or a long press, instead
  // of showing buttons on hover. Asked once on start (`TouchChecked`)
  touch: boolean
  // The drawer of the actions of one row (`actions.tsx`), with its phases
  actions: ActionsModel
  // The bars of each page of a phone, which hide while its text or list
  // scrolls (`reader-ui/layout/bars`): each page has its own
  bars: Record<Panel, BarsModel>
}

export const openBookOf = (model: Model): OpenBook | null =>
  model.opening._tag === 'Open' ? model.opening.book : null

// The book open or being opened
export const openIdOf = (model: Model): string | null => {
  switch (model.opening._tag) {
    case 'None':
      return null
    case 'Wanted':
    case 'Opening':
      return model.opening.id
    case 'Open':
      return model.opening.book.id
  }
}

export type Msg =
  | { _tag: 'NoOp' }
  // Whether the device has no hover, asked once on start
  | { _tag: 'TouchChecked'; touch: boolean }
  // The drawer of the actions of a row: opened by the `...` button of the
  // row or a long press on it, and an
  // action picked in it (`ContentMsg`), which closes it and sends its own
  // message
  | { _tag: 'Actions'; msg: ActionsMsg }
  // A group of the Books panel opened or closed by its chevron
  | { _tag: 'ToggleGroup'; id: string }
  | { _tag: 'Layout'; msg: LayoutMsg<Panel> }
  | { _tag: 'Reading'; msg: ReadingMsg }
  | { _tag: 'Theme'; msg: ThemeMsg }
  | { _tag: 'Profile'; msg: ProfileMsg }
  | { _tag: 'SettingsSync'; msg: SettingsSyncMsg }
  // From the dialog of the system, opened in the folder of Apple Books
  // for an import from it
  | { _tag: 'AddBooks'; from: 'file' | 'apple-books' }
  // Books dropped on the window: the entries of the drop, then the books
  // read from them (`readDropped`) and the names of the ones that failed,
  // then the library once they are added (`addDropped`)
  | { _tag: 'EntriesDropped'; entries: FileSystemEntry[] }
  | { _tag: 'DropRead'; files: File[]; failed: string[] }
  | { _tag: 'DropAdded'; state: LibraryState; failed: string[]; seq: number }
  | { _tag: 'AddFolder'; from: 'folder' | 'apple-books' }
  | { _tag: 'RemoveFolder'; folder: string }
  // The place for new books: a library folder, or Google Drive
  | { _tag: 'SetAddTo'; folder: string }
  | { _tag: 'SetAddToDrive' }
  // The library looked at again: on start, when the window comes back, and
  // after every change
  | { _tag: 'Rescan' }
  // The refresh button of the Books panel: the library asked again, and a
  // toast says how many books it found that were not there
  | { _tag: 'LookForBooks' }
  | {
      _tag: 'LookedForBooks'
      state: LibraryState
      seq: number
      // The books listed at the press
      before: string[]
    }
  | { _tag: 'Scanned'; state: LibraryState; seq: number }
  // The answer of a dialog of the system (books or a folder added), the
  // library once the change is made
  | { _tag: 'DialogAnswered'; state: LibraryState }
  | { _tag: 'BookRead'; book: Book }
  | { _tag: 'BookUnreadable'; id: string; error: string }
  | { _tag: 'OpenBook'; id: string }
  // The download of a book of Drive: asked for (from the question about a
  // large book, at the place it was opened at), how far it is, ended
  // (whole, or stopped with why), cancelled by the user, tried again
  | { _tag: 'DownloadBook'; id: string; at: Place | null }
  | { _tag: 'DownloadProgressed'; id: string; progress: DownloadProgress }
  | { _tag: 'Downloaded'; id: string }
  | { _tag: 'DownloadStopped'; id: string; error: string }
  | { _tag: 'CancelDownload'; id: string }
  | { _tag: 'RetryDownload'; id: string }
  | { _tag: 'BookOpened'; id: string; epub: Epub }
  | { _tag: 'ShowChapter'; chapter: number; target: Target }
  // The Next button: the chapter left counts as read
  | { _tag: 'NextChapter' }
  // A link or an entry of the table of contents: a file of the book and a
  // place. A click on an entry reads its chapter, as opening an article in
  // the RSS reader reads it; a link of the book does not
  | {
      _tag: 'GoTo'
      path: string
      fragment: string | null
      via: 'contents' | 'link'
    }
  | {
      _tag: 'ChapterLoaded'
      id: string
      chapter: number
      content: ChapterContent
      // The `blob:` addresses of its images
      images: string[]
    }
  // A chapter beside the one on screen read ahead, Swipe mode, or not
  | {
      _tag: 'NeighbourRead'
      id: string
      chapter: number
      content: ChapterContent
      images: string[]
    }
  | { _tag: 'NeighbourFailed'; id: string; chapter: number }
  // A chapter that could not be read, and the Retry of the Reader
  | { _tag: 'ChapterFailed'; id: string; chapter: number; error: string }
  | { _tag: 'RetryChapter' }
  // The reader scrolled the chapter, which moves its place in it; `top` is
  // how far down it is, in points, for the bars that hide while reading
  | { _tag: 'Scrolled'; progress: number; top: number }
  // The chapter scrolled to the target of a move by itself: the place
  // reached is kept, the target stays (a place of the contents is still
  // the place of a link until the reader scrolls)
  | { _tag: 'Placed'; progress: number; top: number }
  // The bars of a page of a phone: the chapter tells them where each move
  // put it, the restore of the contents where it put them, and a tap on a
  // page that is not on a link or a button shows them; the library tells
  // them how far down it scrolled
  | { _tag: 'Bars'; page: Panel; msg: BarsMsg }
  | { _tag: 'PositionDue'; seq: number }
  // The table of contents of a book scrolled, kept once the scrolling
  // stops; `top` is how far down it is, for the bars of its page
  | { _tag: 'ContentsScrolled'; id: string; progress: number; top: number }
  | { _tag: 'ContentsScrollDue'; seq: number }
  // The entry of the contents marked Last read: the book open goes on at
  // the place reached in it, not at the top of the chapter of the entry
  | { _tag: 'ContinueReading' }
  // The chapter fits on the screen: shown whole, it counts as read
  | { _tag: 'ShownWhole' }
  // Swipe mode: the chapter on screen laid out in pages, after a move, a
  // new size or new reading settings: its count, the page it shows (the
  // page of the target of a move, or the one that holds the text shown
  // before) and the page of each of its bookmarks
  | {
      _tag: 'Paginated'
      id: string
      chapter: number
      // The box of a page it was laid out in
      box: PageBox
      count: number
      // Every image of the chapter loaded: before, the count may be short,
      // shown but not kept with the counts of the book
      settled: boolean
      page: number
      marks: Record<string, number>
    }
  // The counter of the pages of the other chapters, Swipe mode: the reader
  // idle, a chapter read for it (or not), and its pages counted in a layout
  | { _tag: 'CountDue'; id: string; chapter: number; layout: string }
  | {
      _tag: 'CountRead'
      id: string
      chapter: number
      layout: string
      content: ChapterContent
      images: string[]
    }
  | { _tag: 'CountFailed'; id: string; chapter: number; layout: string }
  // The labels of the chapters the contents skip: the reader idle, then
  // the labels read from the files of the book as it was at `modifiedAt`
  | { _tag: 'SectionsDue'; id: string }
  | {
      _tag: 'SectionsRead'
      id: string
      modifiedAt: number
      labels: SectionLabels
    }
  | {
      _tag: 'PagesCounted'
      id: string
      chapter: number
      layout: string
      count: number
    }
  // A page turned by a swipe, a tap on a side of the page, a key or the
  // wheel: past the last page into the next chapter, before the first into
  // the end of the chapter before
  | { _tag: 'TurnPage'; by: 1 | -1 }
  // Marks by hand, in the book open: a chapter, or every chapter
  | { _tag: 'MarkChapter'; chapter: number; read: boolean }
  | { _tag: 'MarkBook'; read: boolean }
  // The button of the header of the contents: they scroll to the entry of
  // the chapter on screen, or else to the one marked Last read
  | { _tag: 'ShowCurrentEntry' }
  // The tabs of the header of the Table of contents panel
  | { _tag: 'ShowTocTab'; tab: TocTab }
  // The ribbon of a page and the bookmark button of the Reader: the
  // bookmark of the page shown (or, in Scroll mode, of the text on screen)
  // removed, or else one made there, with the first words read from the
  // page (or the first line at the top) and an id made at random
  | { _tag: 'ToggleBookmark' }
  | {
      _tag: 'BookmarkMade'
      book: string
      id: string
      chapter: number
      // The page it was read from, Swipe mode, or the place of the
      // scroll, Scroll mode, and its words; none with no text there
      place: BookmarkPlace | null
    }
  // The bookmarks of the chapter on screen whose words are within the text
  // shown, Scroll mode, measured by the reader after each move and scroll
  | { _tag: 'BookmarksOnScreen'; id: string; chapter: number; ids: string[] }
  // A bookmark of the book open: gone to (a move of the URL), renamed in a
  // dialog that opens with its name, or removed
  | { _tag: 'GoToBookmark'; id: string }
  | { _tag: 'RenameBookmark'; id: string }
  | { _tag: 'BookmarkNameChanged'; name: string }
  | { _tag: 'BookmarkRenamed' }
  | { _tag: 'RemoveBookmark'; id: string }
  // Copy reference: the book file and the chapter in it, for an AI agent
  | { _tag: 'CopyReference' }
  | { _tag: 'ReferenceCopied'; key: string }
  | { _tag: 'OpenDialog'; dialog: Dialog }
  // The search icon: the search opens on the book open, or on every book
  | { _tag: 'OpenSearch' }
  // The search in its dialog; a result picked opens its book or chapter
  | { _tag: 'Search'; msg: SearchMsg<Found> }
  | { _tag: 'CloseDialog' }
  // Its phases, and a swipe down or a tap above a sheet, which closes it
  | { _tag: 'DialogOverlay'; msg: OverlayMsg<Dialog> }
  | { _tag: 'ShowSettingsTab'; tab: SettingsTab }
  | { _tag: 'WorkerVersionLoaded'; deployed: DeployedVersion | null }
  | { _tag: 'RemoveBook'; id: string }
  // The link button of the Books panel or Add from URL of the Library tab:
  // the form opens empty
  | { _tag: 'OpenAddFromUrl' }
  // A book from the `https` address of an EPUB file: the address typed,
  // sent to the app, which downloads it, then the book added, or why not
  | { _tag: 'AddFromUrlChanged'; url: string }
  | { _tag: 'AddFromUrlSubmitted' }
  | { _tag: 'AddedFromUrl'; url: string; book: WebBookRef; at: number }
  | { _tag: 'AddFromUrlFailed'; url: string; error: string }
  // The URL of a book of the web, copied from its row
  | { _tag: 'CopyBookUrl'; url: string }
  // The link of the web release that adds and opens a book of the web,
  // copied from its row or from the Reader (`shareLinkOf`)
  | { _tag: 'CopyShareLink'; url: string }
  // The id of the book of the share link being taken, worked out
  | { _tag: 'SharedLinkRead'; url: string; id: string }
  | { _tag: 'Toast'; msg: ToastMsg }
  | { _tag: 'Tooltip'; msg: TooltipMsg }
  | { _tag: 'Failed'; error: string }
  | { _tag: 'CloseNotice' }
  // A backup file (`sync/backup.ts`): written and saved, picked and read,
  // then taken with Merge or Replace
  | { _tag: 'ExportBackup' }
  | { _tag: 'BackupExported'; saved: boolean }
  | { _tag: 'ImportBackup' }
  | { _tag: 'BackupRead'; text: string | null }
  | { _tag: 'ReplaceBackupAsked' }
  | { _tag: 'RestoreBackup'; replace: boolean }
  | { _tag: 'PageOutdated' }
  // What another tab of the web release stored: its books, their places
  // and chapters read, and its books of the web (`storageMsg`)
  | { _tag: 'LibraryFollowed'; books: Book[] }
  | { _tag: 'WebFollowed'; web: WebLibrary }
  | { _tag: 'ReloadPage' }
  // Back and forward (`popstate`), with the index of the entry landed on
  // (none for an entry of the release before), and the buttons of the top
  // bar, Command [ and ] or the side buttons of a mouse asking for them
  | { _tag: 'UrlChanged'; appUrl: AppUrl; index: number | null }
  | { _tag: 'MoveInHistory'; by: -1 | 1 }
  // Sync: the sync key, a sync due after a burst of changes, asked for, or
  // due now and then and when the window comes back, then its pull and push
  | { _tag: 'Sync'; msg: SyncMsg }
  | { _tag: 'SyncDue'; seq: number }
  | { _tag: 'SyncNow' }
  | { _tag: 'SyncTick'; at: number }
  | { _tag: 'SyncPulled'; pulled: Pulled<Snapshot>; at: number }
  | { _tag: 'SyncPushed'; pushed: Pushed; at: number }
  | { _tag: 'SyncRunFailed'; error: string }
  // Google Drive: connected in the browser, its refresh token then kept,
  // disconnected, and a book of a library folder moved to it (uploaded, its
  // file moved to the Trash) with its place and chapters read
  | { _tag: 'ConnectDrive' }
  | {
      _tag: 'DriveConnected'
      token: string
      email: string | null
      at: number
    }
  | { _tag: 'DriveFailed'; error: string }
  | { _tag: 'MoveToDriveFailed'; error: string }
  | { _tag: 'DisconnectDrive' }
  | { _tag: 'MoveToDrive'; id: string }
  // Books picked anywhere in Drive in the Google Picker, which join the
  // library where they are
  | { _tag: 'ImportFromDrive' }
  | { _tag: 'ImportedFromDrive'; imported: ImportedFromDrive }
  | { _tag: 'ImportFromDriveFailed'; error: string }
  // The email of the account of a connection kept before it was asked
  | { _tag: 'DriveEmailRead'; token: string; email: string | null }
  | {
      _tag: 'MovedToDrive'
      state: LibraryState
      from: string
      to: string
      trashError: string | null
      seq: number
    }
