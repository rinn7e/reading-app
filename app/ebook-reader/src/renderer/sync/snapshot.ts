/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as t from 'io-ts'
import {
  type ProfileEntry,
  ProfileEntryCodec,
  laterProfile,
} from 'reader-ui/profile/sync'
import {
  EMPTY_SETTINGS_BOX,
  type SettingsBox,
  SettingsBoxCodec,
  canonicalSettings,
  mergeSettingsBox,
  settingsPerKind,
} from 'reader-ui/sync/settings'
import {
  type SnapshotFormat,
  type SnapshotRead as SnapshotReadOf,
  type SnapshotStep,
} from 'reader-ui/sync/snapshot'

import {
  BookmarksCodec,
  NO_BOOKMARKS,
  canonicalBookmarks,
  mergeBookmarks,
} from '../bookmark'
import {
  type DriveConnection,
  DriveConnectionCodec,
  NO_DRIVE,
  laterDrive,
} from '../drive'
import {
  type Book,
  CONTENTS_TOP,
  START,
  laterMeta,
  laterPosition,
} from '../library'
import {
  EMPTY_WEB,
  type WebLibrary,
  WebLibraryCodec,
  canonicalWeb,
  isWebId,
  mergeWeb,
} from '../web'

// What the devices of a sync key share in the ebook reader: the name and
// picture of the reader, the connection of Google Drive, its refresh token
// included (sealed in the box, so only the devices of the key read it),
// the books added from a URL and their removals (`web.ts`), and for each
// book named the same on every device (a book of Google Drive or of the
// web, `isSyncedId`), what was read from it, the place reached in it, the
// chapters marked read or not read and its bookmarks. Books of a library
// folder have an id made from their path on this computer, so they stay
// on it. Two snapshots merge with no conflict to settle: the profile
// chosen later wins, the later connection, the later place, for each
// chapter the later mark, for each bookmark the later change or removal,
// for each book of the web the later adding or removal, and for each
// setting the later change
// (`reader-ui/sync/settings`)

// A book named by an id every device shares: its Google Drive file, or its
// URL
export const isSyncedId = (id: string): boolean =>
  id.startsWith('drive:') || isWebId(id)

const PositionEntryCodec = t.type({
  chapter: t.number,
  progress: t.number,
  at: t.number,
})

const BookEntryCodec = t.type({
  title: t.string,
  author: t.union([t.string, t.null]),
  addedAt: t.number,
  chapters: t.union([t.array(t.number), t.null]),
  position: PositionEntryCodec,
  // A chapter by its index in the spine: read (1) or not read (0), and
  // when it was marked (0: read before marks had a time)
  read: t.record(
    t.string,
    t.tuple([t.union([t.literal(0), t.literal(1)]), t.number]),
  ),
  // Its bookmarks and their removals (`bookmark.ts`); none in a box from
  // before format 8
  bookmarks: BookmarksCodec,
})
type BookEntry = t.TypeOf<typeof BookEntryCodec>

export const SnapshotCodec = t.type({
  v: t.literal(8),
  drive: DriveConnectionCodec,
  books: t.record(t.string, BookEntryCodec),
  // The name and picture of the reader, and when they were chosen
  // (`reader-ui/profile/sync`); none in a box from before format 2, until
  // a device of format 2 syncs
  profile: t.union([ProfileEntryCodec, t.null]),
  // The settings of the account, of each kind of device (since format
  // 4) and of each device; none in a box from before format 3
  settings: SettingsBoxCodec,
  // The books added from a URL and their removals; none in a box from
  // before format 5
  web: WebLibraryCodec,
})
export type Snapshot = t.TypeOf<typeof SnapshotCodec>

export const EMPTY_SNAPSHOT: Snapshot = {
  v: 8,
  drive: NO_DRIVE,
  books: {},
  profile: null,
  settings: EMPTY_SETTINGS_BOX,
  web: EMPTY_WEB,
}

// The format of the snapshot, its `v`, apart from the one of the RSS
// reader: bump it with each step, and `v` of `SnapshotCodec` with it;
// never edit a step that has shipped
export const SNAPSHOT_VERSION = 8

// The box with each of its books changed by `change`; a book a step cannot
// read is left as it is, and the decoder refuses the box, as it would have
const withBooksOf =
  (change: (book: Record<string, unknown>) => Record<string, unknown>) =>
  (snapshot: Record<string, unknown>): Record<string, unknown> => {
    const books = snapshot.books
    if (typeof books !== 'object' || books === null) {
      return snapshot
    }
    return {
      ...snapshot,
      books: Object.fromEntries(
        Object.entries(books).map(([id, book]: [string, unknown]) => [
          id,
          typeof book === 'object' && book !== null
            ? change(book as Record<string, unknown>)
            : book,
        ]),
      ),
    }
  }

// Every step, in order; the last goes to `SNAPSHOT_VERSION`
export const SNAPSHOT_STEPS: SnapshotStep[] = [
  // Format 2: the name and picture of the reader sync too
  { to: 2, migrate: (snapshot) => ({ ...snapshot, profile: null }) },
  // Format 3: the settings of the account and of each device (none yet)
  {
    to: 3,
    // As it shipped: no settings of a kind of device yet
    migrate: (snapshot) => ({
      ...snapshot,
      settings: { account: {}, devices: {} },
    }),
  },
  // Format 4: the reading settings of each kind of device, phones and
  // computers; the one value of each in a box of the format before goes to
  // both kinds (`settingsPerKind`)
  { to: 4, migrate: settingsPerKind },
  // Format 5: the books added from a URL (none yet)
  { to: 5, migrate: (snapshot) => ({ ...snapshot, web: EMPTY_WEB }) },
  // Format 6: each book of the box keeps its bookmarks, as it shipped
  {
    to: 6,
    migrate: withBooksOf((book) => ({
      ...book,
      bookmarks: { kept: {}, removed: {} },
    })),
  },
  // Format 7: the bookmarks of format 6 taken out again (they come back with
  // the pages of a book), so a box moves on and is never refused as newer
  { to: 7, migrate: withBooksOf(({ bookmarks: _bookmarks, ...book }) => book) },
  // Format 8: the bookmarks of the pages of each book (none yet)
  {
    to: 8,
    migrate: withBooksOf((book) => ({
      ...book,
      bookmarks: { kept: {}, removed: {} },
    })),
  },
]

export const SNAPSHOT_FORMAT: SnapshotFormat<Snapshot> = {
  codec: SnapshotCodec,
  version: SNAPSHOT_VERSION,
  steps: SNAPSHOT_STEPS,
}

export type SnapshotRead = SnapshotReadOf<Snapshot>

// The chapters of a book as the snapshot keeps them: every chapter read,
// and every one marked not read since it was
const readOf = (book: Book): BookEntry['read'] => {
  const read: BookEntry['read'] = {}
  for (const chapter of book.read) {
    read[chapter] = [1, book.marks[chapter] ?? 0]
  }
  for (const [chapter, at] of Object.entries(book.marks)) {
    read[chapter] ??= [0, at]
  }
  return read
}

// The snapshot of this device: its profile (none: this device sends none,
// a join with Replace taking the synced one), its connection of Drive, its
// books of the web, and its books named the same everywhere, or every book
// (`isKept`: a backup file, which keeps the books of the library folders
// too)
export const snapshotOf = (
  books: Book[],
  drive: DriveConnection = NO_DRIVE,
  profile: ProfileEntry | null = null,
  settings: SettingsBox = EMPTY_SETTINGS_BOX,
  isKept: (id: string) => boolean = isSyncedId,
  web: WebLibrary = EMPTY_WEB,
): Snapshot => ({
  v: 8,
  profile,
  settings,
  drive,
  web,
  books: Object.fromEntries(
    books
      .filter((book) => isKept(book.id))
      .map((book): [string, BookEntry] => [
        book.id,
        {
          title: book.title,
          author: book.author,
          addedAt: book.addedAt,
          chapters: book.chapters,
          position: book.position,
          read: readOf(book),
          bookmarks: book.bookmarks,
        },
      ]),
  ),
})

// What was read from a book, the same whichever device merges
// (`laterMeta`)
const metaOf = (a: BookEntry, b: BookEntry): BookEntry => laterMeta(a, b)

const mergeEntries = (a: BookEntry, b: BookEntry): BookEntry => {
  const read: BookEntry['read'] = {}
  for (const chapter of new Set([
    ...Object.keys(a.read),
    ...Object.keys(b.read),
  ])) {
    const x = a.read[chapter]
    const y = b.read[chapter]
    // The later mark; on a tie, read
    const later =
      x === undefined
        ? y
        : y === undefined
          ? x
          : x[1] !== y[1]
            ? x[1] > y[1]
              ? x
              : y
            : x[0] >= y[0]
              ? x
              : y
    if (later !== undefined) {
      read[chapter] = later
    }
  }
  const meta = metaOf(a, b)
  return {
    title: meta.title,
    author: meta.author,
    chapters: meta.chapters,
    addedAt: Math.min(a.addedAt, b.addedAt),
    position: laterPosition(a.position, b.position),
    read,
    bookmarks: mergeBookmarks(a.bookmarks, b.bookmarks),
  }
}

// Two snapshots as one, the same whichever device merges
export const mergeSnapshots = (a: Snapshot, b: Snapshot): Snapshot => {
  const books: Snapshot['books'] = {}
  for (const id of new Set([
    ...Object.keys(a.books),
    ...Object.keys(b.books),
  ])) {
    const x = a.books[id]
    const y = b.books[id]
    const merged =
      x === undefined ? y : y === undefined ? x : mergeEntries(x, y)
    if (merged !== undefined) {
      books[id] = merged
    }
  }
  return {
    v: 8,
    drive: laterDrive(a.drive, b.drive),
    books,
    profile: laterProfile(a.profile, b.profile),
    settings: mergeSettingsBox(a.settings, b.settings),
    web: mergeWeb(a.web, b.web),
  }
}

const sortedObject = <A>(record: Record<string, A>): [string, A][] =>
  Object.entries(record).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))

// Every field in one order, whatever the order its object was made in
const canonical = (snapshot: Snapshot): string =>
  JSON.stringify([
    snapshot.profile === null
      ? null
      : [snapshot.profile.name, snapshot.profile.seed, snapshot.profile.at],
    [snapshot.drive.token, snapshot.drive.at, snapshot.drive.email ?? null],
    sortedObject(snapshot.books).map(([id, entry]) => [
      id,
      entry.title,
      entry.author,
      entry.addedAt,
      entry.chapters,
      [entry.position.chapter, entry.position.progress, entry.position.at],
      sortedObject(entry.read),
      canonicalBookmarks(entry.bookmarks),
    ]),
    canonicalSettings(snapshot.settings),
    canonicalWeb(snapshot.web),
  ])

// The same snapshot, whatever the order of its keys: whether a merge
// changed anything worth sending
export const sameSnapshot = (a: Snapshot, b: Snapshot): boolean =>
  canonical(a) === canonical(b)

// A book as a merged snapshot has it. A book of this device that the
// snapshot does not have (a join with Replace) starts again
const bookOf = (id: string, entry: BookEntry, kept: Book | undefined): Book => {
  const read = Object.entries(entry.read)
  return {
    id,
    title: entry.title,
    author: entry.author,
    addedAt: kept?.addedAt ?? entry.addedAt,
    // Counted here from the file itself when it was read here
    chapters: kept?.chapters ?? entry.chapters,
    // Counted only here, never synced
    ...(kept?.ownChapters === undefined
      ? {}
      : { ownChapters: kept.ownChapters }),
    position: entry.position,
    // Kept on this device only
    contentsScroll: kept?.contentsScroll ?? CONTENTS_TOP,
    read: read
      .filter(([, [mark]]) => mark === 1)
      .map(([chapter]) => Number(chapter))
      .sort((x, y) => x - y),
    marks: Object.fromEntries(
      read
        .filter(([, [, at]]) => at > 0)
        .map(([chapter, [, at]]) => [chapter, at]),
    ),
    bookmarks: entry.bookmarks,
  }
}

// The books of this device once a merged snapshot is taken: each synced
// book as the snapshot has it, a synced book only here started again (a
// join with Replace), the books of the library folders left as they are.
// A backup file keeps every book (`isKept`), so with Replace every book
// only here starts again
export const booksOf = (
  snapshot: Snapshot,
  books: Book[],
  isKept: (id: string) => boolean = isSyncedId,
): Book[] => {
  const kept = new Map(books.map((book) => [book.id, book]))
  const synced = Object.entries(snapshot.books).map(([id, entry]) =>
    bookOf(id, entry, kept.get(id)),
  )
  const others = books
    .filter((book) => !(book.id in snapshot.books))
    .map((book) =>
      isKept(book.id)
        ? {
            ...book,
            position: START,
            read: [],
            marks: {},
            bookmarks: NO_BOOKMARKS,
          }
        : book,
    )
  return [...others, ...synced]
}
