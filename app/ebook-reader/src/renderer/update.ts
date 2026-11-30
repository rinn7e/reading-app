/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { initLayout, layoutUpdate } from 'reader-ui/layout/layout'
import { initReading, readingUpdate } from 'reader-ui/reading/reading'
import { pullSnapshot, pushSnapshot } from 'reader-ui/sync/remote'
import {
  type SyncModel,
  type SyncMsg,
  initSync,
  isSyncQueued,
  isSyncing,
  lastSyncedAt,
  syncUpdate,
} from 'reader-ui/sync/sync'
import { loadTheme, themeUpdate } from 'reader-ui/theme/theme'
import { Cmd, Task, Time } from 'tea-cup-fp'

import { type LibraryFile, type LibraryState } from '../shared/api'
import { LAYOUT, STORE } from './app'
import { addDropped, readDropped } from './drop'
import {
  type Epub,
  chapterContent,
  chapterOf,
  imageUrls,
  openEpub,
} from './epub/epub'
import {
  type Book,
  type Position,
  READ_AT,
  START,
  countedChapters,
  isChapterRead,
  loadLibrary,
  saveLibrary,
  withBookRead,
  withChapterRead,
  withPlace,
} from './library'
import { referenceKey, referenceText } from './reference'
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
  type Model,
  type Msg,
  type OpenBook,
  type Place,
  type Target,
} from './type'
import {
  type AppUrl,
  FIRST_ENTRY,
  type HistoryPlace,
  type UrlWrite,
  appUrlOf,
  decodeAppUrl,
  encodeAppUrl,
  entryWrites,
  historyAfter,
  historyLanded,
  historyOnLoad,
  urlWriteOf,
} from './url'

// The ebook reader: the library on the left, the book open in the middle,
// its contents on the right. Side effects are `Cmd`s

// The place reached in a book is kept once the scrolling stops for this long
export const POSITION_DELAY_MS = 1000
// A sync starts this long after the last change, so a burst of changes
// (reading one chapter after another) makes one sync
export const SYNC_DELAY_MS = 15 * 1000
// Now and then, and when the window comes back, a sync brings the changes
// of the other devices, unless one ran this recently
export const SYNC_EVERY_MS = 5 * 60 * 1000
export const SYNC_FRESH_MS = 60 * 1000

const SYNC_OFF: SyncModel = {
  _tag: 'Off',
  joinKey: '',
  joinError: null,
  confirmReplace: false,
}

export const modelWith = (
  books: Book[] = [],
  sync: SyncModel = SYNC_OFF,
): Model => ({
  layout: initLayout(LAYOUT, STORE),
  reading: initReading(STORE),
  theme: loadTheme(STORE),
  library: null,
  books,
  unreadable: {},
  opening: { _tag: 'None' },
  dialog: null,
  readingTitles: 0,
  scanSeq: 0,
  notice: null,
  copiedReference: null,
  positionSeq: 0,
  outdated: false,
  history: FIRST_ENTRY,
  sync,
  syncSeq: 0,
})

// With sync on, the window starts with a sync, which brings the changes the
// other devices made meanwhile
export const init = (): [Model, Cmd<Msg>] => {
  const [model, cmd] = toLibrary(
    modelWith(loadLibrary(STORE), initSync(SYNC_ENV)),
    () => window.books.library(),
  )
  const [synced, syncCmd] = startSync(model)
  return [synced, Cmd.batch([cmd, syncCmd])]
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

// Reads the title and the author of a book found in the library
const readBookCmd = (file: LibraryFile, at: number): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(async (): Promise<Book> => {
      const epub = openEpub(await window.books.read(file.id))
      return {
        id: file.id,
        title: epub.title,
        author: epub.author,
        addedAt: at,
        position: START,
        read: [],
        marks: {},
        chapters: countedChapters(epub),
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
    Task.fromPromise(async () => openEpub(await window.books.read(id))),
    (result) =>
      result.match<Msg>(
        (epub) => ({ _tag: 'BookOpened', id, epub }),
        failed('Could not open the book'),
      ),
  )

// Reads a chapter out of the book: its HTML and its images
const chapterCmd = (book: OpenBook, chapter: number): Cmd<Msg> =>
  Task.attempt(
    Task.fromLambda(() => chapterContent(book.epub, chapter, book.images.url)),
    (result) =>
      result.match<Msg>(
        (content) => ({ _tag: 'ChapterLoaded', id: book.id, chapter, content }),
        failed('Could not read the chapter'),
      ),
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

// Asks the app where the book is, then copies the reference to it
const copyReferenceCmd = (book: OpenBook): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(async () => {
      const { path, isFolder } = await window.books.path(book.id)
      await navigator.clipboard.writeText(
        referenceText({
          epub: book.epub,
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
        failed('Could not copy the reference'),
      ),
  )

const openBookOf = (model: Model): OpenBook | null =>
  model.opening._tag === 'Open' ? model.opening.book : null

// A move to another chapter, or to another place: the chapter is read
// again only when it changes
const moveTo = (
  model: Model,
  book: OpenBook,
  chapter: number,
  target: Target,
): [Model, Cmd<Msg>] => {
  const index = Math.min(book.epub.chapters.length - 1, Math.max(0, chapter))
  const sameChapter = index === book.chapter && book.content !== null
  const moved: OpenBook = {
    ...book,
    chapter: index,
    content: sameChapter ? book.content : null,
    target,
    moveSeq: book.moveSeq + 1,
  }
  const placed = withPosition(
    {
      ...model,
      opening: { _tag: 'Open', book: moved },
      // On a phone the reader shows the place picked
      layout: { ...model.layout, phoneView: 'content' },
    },
    book.id,
    {
      chapter: index,
      progress: target._tag === 'Progress' ? target.progress : 0,
    },
    Date.now(),
  )
  return syncSoonFor(book.id, model, [
    placed,
    Cmd.batch([
      sameChapter ? Cmd.none() : chapterCmd(moved, index),
      saveLibraryCmd(placed.books),
    ]),
  ])
}

const freeImages = (model: Model) =>
  Task.attempt(
    Task.fromLambda(() => openBookOf(model)?.images.free()),
    (): Msg => ({ _tag: 'NoOp' }),
  )

// A book the app can read: found by the last scan, and not
// locked to another app
const isReadable = (model: Model, id: string): boolean =>
  model.library !== null &&
  model.library.files.some((file) => file.id === id) &&
  !(id in model.unreadable)

// Opens a book, at a place or where it was left
const startOpening = (
  model: Model,
  id: string,
  at: Place | null,
): [Model, Cmd<Msg>] => [
  { ...model, opening: { _tag: 'Opening', id, at } },
  Cmd.batch([freeImages(model), openBookCmd(id)]),
]

// No book open: the library shows, also on a phone
const closeBook = (model: Model): [Model, Cmd<Msg>] => {
  const [layout] = layoutUpdate(
    { _tag: 'ShowOnPhone', panel: 'books' },
    model.layout,
    LAYOUT,
    STORE,
  )
  return [{ ...model, opening: { _tag: 'None' }, layout }, freeImages(model)]
}

export const update = (msg: Msg, model: Model): [Model, Cmd<Msg>] => {
  switch (msg._tag) {
    case 'NoOp':
      return [model, Cmd.none()]
    case 'Layout': {
      const [layout, cmd] = layoutUpdate(msg.msg, model.layout, LAYOUT, STORE)
      return [
        { ...model, layout },
        cmd.map((layoutMsg): Msg => ({ _tag: 'Layout', msg: layoutMsg })),
      ]
    }
    case 'Reading': {
      const [reading, cmd] = readingUpdate(msg.msg, model.reading, STORE)
      return [
        { ...model, reading },
        cmd.map((readingMsg): Msg => ({ _tag: 'Reading', msg: readingMsg })),
      ]
    }
    case 'Theme': {
      const [theme, cmd] = themeUpdate(msg.msg, model.theme, STORE)
      return [
        { ...model, theme },
        cmd.map((themeMsg): Msg => ({ _tag: 'Theme', msg: themeMsg })),
      ]
    }
    case 'AddBooks':
      return toLibrary(model, () =>
        window.books.add(
          msg.from === 'apple-books' ? 'apple-books' : undefined,
        ),
      )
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
      const [scanned, cmd] = update(
        { _tag: 'Scanned', state: msg.state, seq: msg.seq },
        model,
      )
      return [
        msg.failed.length === 0
          ? scanned
          : {
              ...scanned,
              notice: `${msg.failed.join(', ')} could not be added`,
            },
        cmd,
      ]
    }
    case 'AddFolder':
      return toLibrary(model, () =>
        window.books.addFolder(
          msg.from === 'apple-books' ? 'apple-books' : undefined,
        ),
      )
    case 'RemoveFolder':
      return toLibrary(model, () => window.books.removeFolder(msg.folder))
    case 'SetAddTo':
      return toLibrary(model, () => window.books.setAddTo(msg.folder))
    case 'Rescan':
      return toLibrary(model, () => window.books.library())
    case 'Scanned': {
      // An answer older than the last request is not the library any more
      if (msg.seq !== model.scanSeq) {
        return [model, Cmd.none()]
      }
      // The books found that were never read for their title, and can be,
      // and the ones kept before their chapters were counted (format 1)
      const known = new Set(
        model.books
          .filter((book) => book.chapters !== null)
          .map((book) => book.id),
      )
      const fresh = msg.state.files.filter(
        (file) => !known.has(file.id) && !(file.id in model.unreadable),
      )
      const at = Date.now()
      const scanned: Model = {
        ...model,
        library: msg.state,
        readingTitles: model.readingTitles + fresh.length,
      }
      const readCmd = Cmd.batch(fresh.map((file) => readBookCmd(file, at)))
      // The book the URL named on start opens once it is found
      if (model.opening._tag !== 'Wanted') {
        return [scanned, readCmd]
      }
      const [placed, placeCmd] = isReadable(scanned, model.opening.id)
        ? startOpening(scanned, model.opening.id, model.opening.at)
        : closeBook(scanned)
      return [placed, Cmd.batch([readCmd, placeCmd])]
    }
    case 'BookRead': {
      // A book read again keeps when it was added, its place and the
      // chapters read in it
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
    case 'OpenBook': {
      const open = openBookOf(model)
      if (open?.id === msg.id) {
        return [
          { ...model, layout: { ...model.layout, phoneView: 'content' } },
          Cmd.none(),
        ]
      }
      return startOpening(model, msg.id, null)
    }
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
        epub: msg.epub,
        images: imageUrls(msg.epub),
        chapter: -1,
        content: null,
        target: { _tag: 'Top' },
        moveSeq: 0,
      }
      // The chapters counted, from the book as it is now: for a book kept
      // before they were, and for a file changed since it was first read
      const counted = withBook(model, msg.id, (each) => ({
        ...each,
        chapters: countedChapters(msg.epub),
      }))
      return moveTo(counted, book, at.chapter, at.target)
    }
    case 'ShowChapter': {
      const book = openBookOf(model)
      return book === null
        ? [model, Cmd.none()]
        : moveTo(model, book, msg.chapter, msg.target)
    }
    case 'NextChapter': {
      const book = openBookOf(model)
      if (book === null || book.chapter >= book.epub.chapters.length - 1) {
        return [model, Cmd.none()]
      }
      // The move keeps the library, the mark with it
      return moveTo(
        withChapterOnScreenRead(model, book, Date.now()),
        book,
        book.chapter + 1,
        {
          _tag: 'Top',
        },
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
        return moveTo(model, book, chapter, target)
      }
      // Picked in the table of contents: read, and kept at once
      const read = withBook(model, book.id, (each) =>
        withChapterRead(each, chapter, true, Date.now()),
      )
      const [moved, cmd] = moveTo(read, book, chapter, target)
      return [moved, Cmd.batch([cmd, saveLibraryCmd(moved.books)])]
    }
    case 'ChapterLoaded': {
      const book = openBookOf(model)
      if (book === null || book.id !== msg.id || book.chapter !== msg.chapter) {
        return [model, Cmd.none()]
      }
      return [
        {
          ...model,
          opening: { _tag: 'Open', book: { ...book, content: msg.content } },
        },
        Cmd.none(),
      ]
    }
    case 'Scrolled':
    case 'Placed': {
      const book = openBookOf(model)
      if (book === null) {
        return [model, Cmd.none()]
      }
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
    case 'PositionDue': {
      const book = openBookOf(model)
      return msg.seq === model.positionSeq
        ? syncSoonFor(book?.id ?? null, null, [
            model,
            saveLibraryCmd(model.books),
          ])
        : [model, Cmd.none()]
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
    case 'MarkChapter': {
      const book = openBookOf(model)
      if (book === null) {
        return [model, Cmd.none()]
      }
      const marked = withBook(model, book.id, (each) =>
        withChapterRead(each, msg.chapter, msg.read, Date.now()),
      )
      return syncSoonFor(book.id, model, [marked, saveLibraryCmd(marked.books)])
    }
    case 'CopyReference': {
      const book = openBookOf(model)
      return [model, book === null ? Cmd.none() : copyReferenceCmd(book)]
    }
    case 'ReferenceCopied':
      return [{ ...model, copiedReference: msg.key }, Cmd.none()]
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
    case 'OpenDialog':
      return [{ ...model, dialog: msg.dialog }, Cmd.none()]
    case 'CloseDialog':
      return [{ ...model, dialog: null }, Cmd.none()]
    case 'ShowSettingsTab':
      return model.dialog?._tag === 'Settings'
        ? [{ ...model, dialog: { _tag: 'Settings', tab: msg.tab } }, Cmd.none()]
        : [model, Cmd.none()]
    case 'RemoveBook': {
      // The file goes to the Trash; the place reached in it is forgotten
      const books = model.books.filter((book) => book.id !== msg.id)
      const closing = openBookOf(model)?.id === msg.id
      const [asked, trashCmd] = toLibrary(
        {
          ...model,
          books,
          // Gone from the library at once, so back to it shows the library
          library:
            model.library === null
              ? null
              : {
                  ...model.library,
                  files: model.library.files.filter(
                    (file) => file.id !== msg.id,
                  ),
                },
          dialog: null,
          opening: closing ? { _tag: 'None' } : model.opening,
        },
        () => window.books.trash(msg.id),
      )
      return [
        asked,
        Cmd.batch([
          closing ? freeImages(model) : Cmd.none(),
          saveLibraryCmd(books),
          trashCmd,
        ]),
      ]
    }
    case 'Failed':
      return [
        {
          ...model,
          notice: msg.error,
          // A book being opened, or waiting for a scan that failed, is given up
          opening:
            model.opening._tag === 'Opening' || model.opening._tag === 'Wanted'
              ? { _tag: 'None' }
              : model.opening,
        },
        Cmd.none(),
      ]
    case 'CloseNotice':
      return [{ ...model, notice: null }, Cmd.none()]
    case 'PageOutdated':
      return [{ ...model, outdated: true }, Cmd.none()]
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
      // A key just turned on or joined: the first sync merges this device
      // with what the key holds (or replaces it)
      if (model.sync._tag === 'Off' && sync._tag === 'KeyOn') {
        const [started, syncCmd] = startSync({ ...model, sync })
        return [started, Cmd.batch([childCmd, syncCmd])]
      }
      return [{ ...model, sync }, childCmd]
    }
    case 'SyncDue':
      return msg.seq === model.syncSeq ? startSync(model) : [model, Cmd.none()]
    case 'SyncNow':
      return startSync(model)
    case 'SyncTick': {
      const syncedAt = lastSyncedAt(model.sync)
      const fresh = syncedAt !== null && msg.at - syncedAt < SYNC_FRESH_MS
      return fresh || isSyncing(model.sync)
        ? [model, Cmd.none()]
        : startSync(model)
    }
    case 'SyncPulled':
      return syncPulled(model, msg.pulled.snapshot, msg.pulled.version, msg.at)
    case 'SyncPushed':
      if (model.sync._tag !== 'KeyOn') {
        return [model, Cmd.none()]
      }
      // Another device wrote first: merge with what it wrote, and try again
      return msg.pushed._tag === 'Conflict'
        ? [model, pullCmd(model.sync.key)]
        : syncFinished(model, msg.at)
    case 'SyncRunFailed':
      return [
        syncStep(model, { _tag: 'SyncFailed', error: msg.error }),
        Cmd.none(),
      ]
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

// Starts a sync, or asks for one more after the one running
const startSync = (model: Model): [Model, Cmd<Msg>] => {
  if (model.sync._tag !== 'KeyOn') {
    return [model, Cmd.none()]
  }
  if (isSyncing(model.sync)) {
    return [syncStep(model, { _tag: 'SyncQueued' }), Cmd.none()]
  }
  return [syncStep(model, { _tag: 'SyncStarted' }), pullCmd(model.sync.key)]
}

// A sync over: another one follows if something changed meanwhile
const syncFinished = (model: Model, at: number): [Model, Cmd<Msg>] => {
  const queued = isSyncQueued(model.sync)
  const done = syncStep(model, { _tag: 'SyncSucceeded', at })
  return queued ? startSync(done) : [done, Cmd.none()]
}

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
  const { key, replacing } = model.sync
  // Joined with Replace: this device takes the synced data alone; with
  // nothing synced yet there is nothing to replace with, and it merges
  const replace = replacing && remote !== null
  const merged = mergeSnapshots(
    replace ? EMPTY_SNAPSHOT : snapshotOf(model.books),
    remote ?? EMPTY_SNAPSHOT,
  )
  const books = booksOf(merged, model.books)
  const taken: Model = replacing
    ? syncStep({ ...model, books }, { _tag: 'Replaced' })
    : { ...model, books }
  const [applied, applyCmd] = followOpenBook(taken)
  const saved = Cmd.batch([applyCmd, saveLibraryCmd(applied.books)])
  // Nothing new for the server: the sync is over
  if (remote !== null && sameSnapshot(merged, remote)) {
    const [finished, finishCmd] = syncFinished(applied, at)
    return [finished, Cmd.batch([saved, finishCmd])]
  }
  return [applied, Cmd.batch([saved, pushCmd(key, merged, version)])]
}

// The book open, read further on another device since: the reader goes to
// the place reached there
const followOpenBook = (model: Model): [Model, Cmd<Msg>] => {
  const open = openBookOf(model)
  const position = model.books.find((book) => book.id === open?.id)?.position
  if (
    open === null ||
    position === undefined ||
    (position.chapter === open.chapter &&
      open.target._tag === 'Progress' &&
      open.target.progress === position.progress)
  ) {
    return [model, Cmd.none()]
  }
  return moveTo(model, open, position.chapter, {
    _tag: 'Progress',
    progress: position.progress,
  })
}

// A failed sync in words: a fetch that could not reach the server says so
const syncError = (error: unknown): string =>
  error instanceof TypeError ? 'Cannot reach the sync server' : errorText(error)

const pullCmd = (key: string): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() => pullSnapshot(SYNC_SERVER, key)),
    (result) =>
      result.match<Msg>(
        (pulled) => ({ _tag: 'SyncPulled', pulled, at: Date.now() }),
        (error: unknown) => ({
          _tag: 'SyncRunFailed',
          error: syncError(error),
        }),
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
        (error: unknown) => ({
          _tag: 'SyncRunFailed',
          error: syncError(error),
        }),
      ),
  )

// --- The URL (`src/url.ts`)

// The reader moved to a place: the book and the place in it. A book that
// is not in the library any more falls back to the library; before the
// first scan, the book waits for it (`Wanted`)
export const showPlace = (model: Model, appUrl: AppUrl): [Model, Cmd<Msg>] => {
  if (appUrl.book === null) {
    return model.opening._tag === 'None'
      ? [model, Cmd.none()]
      : closeBook(model)
  }
  const { id, at } = appUrl.book
  const open = openBookOf(model)
  // The book open stays where it is for a URL that names no place in it
  if (open?.id === id) {
    return at === null
      ? [model, Cmd.none()]
      : moveTo(model, open, at.chapter, at.target)
  }
  if (model.opening._tag === 'Opening' && model.opening.id === id) {
    return [{ ...model, opening: { ...model.opening, at } }, Cmd.none()]
  }
  if (model.library === null) {
    return [
      { ...model, opening: { _tag: 'Wanted', id, at } },
      freeImages(model),
    ]
  }
  return isReadable(model, id) ? startOpening(model, id, at) : closeBook(model)
}

// The window opens on the place of its URL, and the URL is corrected to
// how that place is spelled, at the index of its entry (`historyOnLoad`)
export const initWrapper = (): [Model, Cmd<Msg>] => {
  const [model, cmd] = init()
  const history = historyOnLoad(window.history.state)
  const [shown, placeCmd] = showPlace(
    { ...model, history },
    decodeAppUrl(`${window.location.search}${window.location.hash}`),
  )
  return [
    shown,
    Cmd.batch([
      urlCmd(
        { _tag: 'ReplaceUrl', place: encodeAppUrl(appUrlOf(shown)) },
        history,
        history,
      ),
      cmd,
      placeCmd,
    ]),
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
// (`entryWrites`), which back and forward read (`UrlChanged`)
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
    }),
    (): Msg => ({ _tag: 'NoOp' }),
  )

// The epub of the book open, for the views
export const openEpubOf = (model: Model): Epub | null =>
  openBookOf(model)?.epub ?? null
