/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as t from 'io-ts'
import { READING_DEFAULTS } from 'reader-ui/reading/reading'
import {
  EMPTY_SETTINGS_BOX,
  EMPTY_SETTINGS_SYNC,
  applySettingsBox,
  newSettingsOf,
  settingsBoxOf,
} from 'reader-ui/sync/settings'
import { readSnapshotOf } from 'reader-ui/sync/snapshot'
import { describe, expect, it } from 'vitest'

import {
  type Bookmarks,
  NO_BOOKMARKS,
  shownBookmarks,
  withBookmark,
  withBookmarkName,
  withoutBookmark,
} from '../src/renderer/bookmark'
import { DriveConnectionCodec } from '../src/renderer/drive'
import { type Book, CONTENTS_TOP, START } from '../src/renderer/library'
import {
  EMPTY_SNAPSHOT,
  SNAPSHOT_FORMAT,
  SNAPSHOT_STEPS,
  SNAPSHOT_VERSION,
  booksOf,
  isSyncedId,
  mergeSnapshots,
  sameSnapshot,
  snapshotOf,
} from '../src/renderer/sync/snapshot'
import {
  EMPTY_WEB,
  type WebLibrary,
  webBooksOf,
  withLink,
  withWebBook,
  withoutWebBook,
} from '../src/renderer/web'
import format2 from './fixture/sync-snapshot-format-2.json'
import format3 from './fixture/sync-snapshot-format-3.json'
import format4 from './fixture/sync-snapshot-format-4.json'
import format7 from './fixture/sync-snapshot-format-7.json'

const COMPUTER_SETTINGS = newSettingsOf('computer', READING_DEFAULTS)

const DRIVE = 'drive:1AbC-dEf_2'

const bookWith = (change: Partial<Book> = {}): Book => ({
  id: DRIVE,
  title: 'A Sample Book',
  author: 'Ann Author',
  addedAt: 100,
  position: START,
  read: [],
  marks: {},
  chapters: [0, 1, 2, 3],
  contentsScroll: CONTENTS_TOP,
  bookmarks: { kept: {}, removed: {} },
  ...change,
})

describe('the snapshot of the ebook reader', () => {
  it('carries only the books named the same on every device', () => {
    expect(isSyncedId(DRIVE)).toBe(true)
    expect(isSyncedId('3fbfc531324635dbec7d027a4fd8553e')).toBe(false)
    const snapshot = snapshotOf([
      bookWith(),
      bookWith({ id: '3fbfc531324635dbec7d027a4fd8553e' }),
    ])
    expect(Object.keys(snapshot.books)).toEqual([DRIVE])
  })

  it('keeps each chapter read, and each marked not read since', () => {
    const snapshot = snapshotOf([
      bookWith({ read: [0, 2], marks: { 2: 50, 3: 60 } }),
    ])
    expect(snapshot.books[DRIVE]?.read).toEqual({
      0: [1, 0],
      2: [1, 50],
      3: [0, 60],
    })
  })

  it('reads back what it wrote, and refuses a newer format', () => {
    const snapshot = snapshotOf([bookWith({ read: [1] })])
    expect(readSnapshotOf(SNAPSHOT_FORMAT, JSON.stringify(snapshot))).toEqual({
      _tag: 'Read',
      snapshot,
    })
    expect(readSnapshotOf(SNAPSHOT_FORMAT, '{"v":9,"books":{}}')).toEqual({
      _tag: 'Newer',
      version: 9,
    })
    expect(readSnapshotOf(SNAPSHOT_FORMAT, '{"v":1}')._tag).toBe('Broken')
  })
})

describe('the merge of two devices', () => {
  const here = snapshotOf([
    bookWith({
      position: { chapter: 2, progress: 0.5, at: 300 },
      read: [0, 1],
      marks: { 0: 100, 1: 400 },
    }),
  ])
  const there = snapshotOf([
    bookWith({
      position: { chapter: 1, progress: 0.9, at: 200 },
      read: [0, 3],
      marks: { 0: 150, 1: 500, 3: 250 },
      addedAt: 50,
    }),
  ])

  it('takes the later place and, chapter by chapter, the later mark', () => {
    const merged = mergeSnapshots(here, there)
    expect(merged.books[DRIVE]?.position).toEqual({
      chapter: 2,
      progress: 0.5,
      at: 300,
    })
    // Chapter 1 was marked not read there after it was read here
    expect(merged.books[DRIVE]?.read).toEqual({
      0: [1, 150],
      1: [0, 500],
      3: [1, 250],
    })
    expect(merged.books[DRIVE]?.addedAt).toBe(50)
  })

  it('ends the same whichever device merges', () => {
    expect(
      sameSnapshot(mergeSnapshots(here, there), mergeSnapshots(there, here)),
    ).toBe(true)
    // Two places made at the same time settle the same way everywhere
    const a = snapshotOf([
      bookWith({ position: { chapter: 1, progress: 0.2, at: 9 } }),
    ])
    const b = snapshotOf([
      bookWith({ position: { chapter: 1, progress: 0.7, at: 9 } }),
    ])
    expect(mergeSnapshots(a, b)).toEqual(mergeSnapshots(b, a))
    // What was read from the file too, even when a device has not counted
    // its chapters yet
    const uncounted = snapshotOf([bookWith({ chapters: null })])
    expect(mergeSnapshots(uncounted, here)).toEqual(
      mergeSnapshots(here, uncounted),
    )
    expect(mergeSnapshots(uncounted, here).books[DRIVE]?.chapters).toEqual([
      0, 1, 2, 3,
    ])
  })

  it('tells two snapshots apart by what they hold, not the order of it', () => {
    const merged = mergeSnapshots(here, there)
    const entry = merged.books[DRIVE]
    if (entry === undefined) {
      throw new Error('no book')
    }
    const { title, ...rest } = entry
    expect(
      sameSnapshot(merged, {
        ...merged,
        books: { [DRIVE]: { ...rest, title } },
      }),
    ).toBe(true)
    expect(
      sameSnapshot(merged, {
        ...merged,
        books: { [DRIVE]: { ...entry, title: 'Another' } },
      }),
    ).toBe(false)
  })

  it('changes nothing merged again with itself', () => {
    const merged = mergeSnapshots(here, there)
    expect(sameSnapshot(mergeSnapshots(merged, there), merged)).toBe(true)
    expect(sameSnapshot(mergeSnapshots(EMPTY_SNAPSHOT, merged), merged)).toBe(
      true,
    )
  })
})

describe('the books of this device after a sync', () => {
  it('take the place and chapters read of the merge', () => {
    const local = [
      bookWith({ addedAt: 7, chapters: null }),
      bookWith({ id: 'local', position: { chapter: 4, progress: 0, at: 1 } }),
    ]
    const merged = snapshotOf([
      bookWith({
        position: { chapter: 3, progress: 0.25, at: 900 },
        read: [0, 2],
        marks: { 2: 800, 1: 700 },
      }),
    ])
    const books = booksOf(merged, local)
    expect(books.find((book) => book.id === DRIVE)).toEqual({
      ...bookWith(),
      // Kept from this device: when it came here, and its count
      addedAt: 7,
      chapters: [0, 1, 2, 3],
      position: { chapter: 3, progress: 0.25, at: 900 },
      read: [0, 2],
      marks: { 1: 700, 2: 800 },
    })
    // A book of a library folder stays as it is
    expect(books.find((book) => book.id === 'local')).toBe(local[1])
  })

  it('keep the scroll of the contents of this device, which they never carry', () => {
    const scrolled = bookWith({ contentsScroll: { progress: 0.4, at: 3 } })
    const merged = snapshotOf([
      bookWith({ position: { chapter: 2, progress: 0.5, at: 900 } }),
    ])
    expect(booksOf(merged, [scrolled])[0]).toEqual({
      ...scrolled,
      position: { chapter: 2, progress: 0.5, at: 900 },
    })
  })

  it('keep the chapters the contents of a book name, counted only here', () => {
    const counted = { ...bookWith({}), ownChapters: [1] }
    const merged = snapshotOf([
      bookWith({ position: { chapter: 2, progress: 0.5, at: 900 } }),
    ])
    expect(booksOf(merged, [counted])[0]?.ownChapters).toEqual([1])
    // Never in the box
    expect(JSON.stringify(snapshotOf([counted]))).not.toContain('ownChapters')
  })

  it('bring a book first read on another device', () => {
    const books = booksOf(snapshotOf([bookWith({ read: [1] })]), [])
    expect(books).toEqual([bookWith({ read: [1] })])
  })

  it('start again a synced book the key does not have, joined with Replace', () => {
    const books = booksOf(EMPTY_SNAPSHOT, [
      bookWith({ position: { chapter: 2, progress: 0.5, at: 5 }, read: [1] }),
    ])
    expect(books).toEqual([bookWith()])
  })
})

describe('the connection of Google Drive in the box', () => {
  const connected = { token: 'refresh-1', at: 100 }

  it('travels with the books, sealed in the box of the key', () => {
    expect(snapshotOf([], connected).drive).toEqual(connected)
    expect(EMPTY_SNAPSHOT.drive).toEqual({ token: null, at: 0 })
  })

  it('takes the later connection or disconnection, the same on every device', () => {
    const disconnected = snapshotOf([], { token: null, at: 200 })
    const here = snapshotOf([], connected)
    expect(mergeSnapshots(here, disconnected).drive).toEqual({
      token: null,
      at: 200,
    })
    expect(mergeSnapshots(disconnected, here).drive).toEqual({
      token: null,
      at: 200,
    })
    // A device that never connected takes the connection of another
    expect(mergeSnapshots(EMPTY_SNAPSHOT, here).drive).toEqual(connected)
    const other = snapshotOf([], { token: 'refresh-2', at: 100 })
    expect(mergeSnapshots(here, other)).toEqual(mergeSnapshots(other, here))
    expect(sameSnapshot(here, other)).toBe(false)
  })

  it('carries the email of the account, and a connection kept before it was asked still reads', () => {
    const withEmail = { ...connected, email: 'reader@example.com' }
    const here = snapshotOf([], connected)
    const told = snapshotOf([], withEmail)
    // The same connection: the one that knows the account wins, on every
    // device, and the change is worth sending
    expect(mergeSnapshots(here, told).drive).toEqual(withEmail)
    expect(mergeSnapshots(told, here).drive).toEqual(withEmail)
    expect(sameSnapshot(here, told)).toBe(false)
    expect(DriveConnectionCodec.is({ token: 'r', at: 1 })).toBe(true)
    expect(DriveConnectionCodec.is(withEmail)).toBe(true)
  })
})

describe('the profile in the box', () => {
  const chosen = { name: 'Quiet Owl', seed: 7, at: 300 }
  const random = { name: 'Rapid Yak', seed: 9, at: 0 }

  it('travels with the books, none when this device sends none', () => {
    expect(snapshotOf([], undefined, chosen).profile).toEqual(chosen)
    expect(snapshotOf([]).profile).toBeNull()
    expect(EMPTY_SNAPSHOT.profile).toBeNull()
  })

  it('takes the name and picture chosen later, the same on every device', () => {
    const here = snapshotOf([], undefined, chosen)
    const there = snapshotOf([], undefined, random)
    expect(mergeSnapshots(here, there).profile).toEqual(chosen)
    expect(mergeSnapshots(there, here).profile).toEqual(chosen)
    // A box with none takes the one of this device
    expect(mergeSnapshots(EMPTY_SNAPSHOT, there).profile).toEqual(random)
    // Two random ones: one of them, whichever device merges
    const other = snapshotOf([], undefined, {
      name: 'Calm Fox',
      seed: 2,
      at: 0,
    })
    expect(mergeSnapshots(there, other)).toEqual(mergeSnapshots(other, there))
    expect(sameSnapshot(here, there)).toBe(false)
  })

  it('reads a box of format 1 with no profile', () => {
    const box = JSON.stringify({
      v: 1,
      drive: { token: null, at: 0 },
      books: {},
    })
    expect(readSnapshotOf(SNAPSHOT_FORMAT, box)).toEqual({
      _tag: 'Read',
      snapshot: { ...EMPTY_SNAPSHOT },
    })
  })
})

describe('the settings in the snapshot of the ebook reader', () => {
  const mac = { id: 'mac-id', name: 'Mac', kind: 'computer' as const }

  it('come as none from a box of format 2, as a real release wrote it', () => {
    const read = readSnapshotOf(SNAPSHOT_FORMAT, JSON.stringify(format2))
    expect(read._tag).toBe('Read')
    const snapshot = read._tag === 'Read' ? read.snapshot : EMPTY_SNAPSHOT
    expect(snapshot).toEqual({
      ...format2,
      v: SNAPSHOT_VERSION,
      settings: EMPTY_SETTINGS_BOX,
      web: EMPTY_WEB,
      books: {
        'drive:1AbCdEf': {
          ...format2.books['drive:1AbCdEf'],
          bookmarks: NO_BOOKMARKS,
        },
      },
    })
  })

  it('give the one reading value of a box of format 3, as a real release wrote it, to both kinds', () => {
    const read = readSnapshotOf(SNAPSHOT_FORMAT, JSON.stringify(format3))
    expect(read._tag).toBe('Read')
    const snapshot = read._tag === 'Read' ? read.snapshot : EMPTY_SNAPSHOT
    const { account } = format3.settings
    const reading = {
      'reading.fontSize': account['reading.fontSize'],
      'reading.lineHeight': account['reading.lineHeight'],
      'reading.width': account['reading.width'],
      'reading.font': account['reading.font'],
    }
    expect(snapshot.settings).toEqual({
      account: { theme: account.theme },
      kinds: { computer: reading, phone: reading },
      // Its devices had no kind: each sends its entry again once updated
      devices: {},
    })
    // The Mac and the iPhone of the key keep the reading values they had
    for (const device of [
      mac,
      { id: 'iphone-id', name: 'iPhone', kind: 'phone' as const },
    ]) {
      const applied = applySettingsBox(
        { ...EMPTY_SETTINGS_SYNC, device },
        COMPUTER_SETTINGS,
        snapshot.settings,
        READING_DEFAULTS,
      )
      expect(applied.settings.reading.fontSize).toBe(17)
      expect(applied.settings.reading.font).toBe('newyork')
      expect(applied.settings.theme.theme).toBe('cream')
    }
  })

  it('stop a device of format 3 from pushing over the values of each kind', () => {
    // The release before reads format 3 at most, with its first two steps
    const before = {
      codec: t.unknown,
      version: 3,
      steps: SNAPSHOT_STEPS.slice(0, 2),
    }
    expect(readSnapshotOf(before, JSON.stringify(format4))).toEqual({
      _tag: 'Newer',
      version: 4,
    })
  })

  it('take the later change of each setting, and keep each device', () => {
    const here = snapshotOf(
      [],
      undefined,
      null,
      settingsBoxOf(
        { ...EMPTY_SETTINGS_SYNC, device: mac, at: 5 },
        {
          ...COMPUTER_SETTINGS,
          reading: { ...COMPUTER_SETTINGS.reading, font: 'palatino' },
        },
        { order: ['books', 'content', 'toc'], hidden: ['toc'] },
        READING_DEFAULTS,
      ),
    )
    const there = snapshotOf([], undefined, null, {
      account: { scheme: ['dark', 3] },
      kinds: { computer: { 'reading.font': ['sans', 9] } },
      devices: {},
    })
    const merged = mergeSnapshots(here, there)
    // The font chosen on the Mac before settings synced loses to a change
    expect(merged.settings.account).toEqual({ scheme: ['dark', 3] })
    expect(merged.settings.kinds).toEqual({
      computer: { 'reading.font': ['sans', 9] },
    })
    expect(merged.settings.devices[mac.id]?.layout).toEqual({
      order: ['books', 'content', 'toc'],
      hidden: ['toc'],
    })
    expect(sameSnapshot(merged, mergeSnapshots(there, here))).toBe(true)
  })
})

describe('the books of the web in the snapshot of the ebook reader', () => {
  const URL_ID = 'url:0123456789abcdef'
  const ref = { id: URL_ID, url: 'https://example.org/a.epub', size: 10 }
  const added = withWebBook(EMPTY_WEB, ref, 100)
  const withWeb = (web: WebLibrary) =>
    snapshotOf([], undefined, null, undefined, isSyncedId, web)
  const merged = (a: WebLibrary, b: WebLibrary) => {
    const ab = mergeSnapshots(withWeb(a), withWeb(b))
    // The same whichever device merges
    expect(sameSnapshot(ab, mergeSnapshots(withWeb(b), withWeb(a)))).toBe(true)
    return ab.web
  }

  it('come as none from a box of format 4, as a real release wrote it', () => {
    const read = readSnapshotOf(SNAPSHOT_FORMAT, JSON.stringify(format4))
    expect(read).toEqual({
      _tag: 'Read',
      snapshot: {
        ...format4,
        v: SNAPSHOT_VERSION,
        web: EMPTY_WEB,
        books: Object.fromEntries(
          Object.entries(format4.books).map(([id, book]) => [
            id,
            { ...(book as object), bookmarks: NO_BOOKMARKS },
          ]),
        ),
      },
    })
  })

  it('read a box of format 6, whose books had bookmarks, with none', () => {
    const format6 = {
      ...format4,
      v: 6,
      web: EMPTY_WEB,
      books: Object.fromEntries(
        Object.entries(format4.books).map(([id, book]) => [
          id,
          {
            ...(book as object),
            bookmarks: {
              kept: { b1: { chapter: 1, progress: 0.4, words: 'x', at: 5 } },
              removed: {},
            },
          },
        ]),
      ),
    }
    expect(readSnapshotOf(SNAPSHOT_FORMAT, JSON.stringify(format6))).toEqual({
      _tag: 'Read',
      snapshot: { ...format4, v: SNAPSHOT_VERSION, web: EMPTY_WEB },
    })
  })

  it('sync the place and the chapters read of a book of the web', () => {
    expect(isSyncedId(URL_ID)).toBe(true)
    const snapshot = snapshotOf([bookWith({ id: URL_ID, read: [0] })])
    expect(Object.keys(snapshot.books)).toEqual([URL_ID])
  })

  it('reach another device, and a removal leaves every device', () => {
    // Added on one device: the other gets it
    expect(webBooksOf(merged(added, EMPTY_WEB))).toEqual([ref])
    // Removed later on the other device: it leaves both
    const removed = withoutWebBook(added, URL_ID, 200)
    expect(webBooksOf(merged(added, removed))).toEqual([])
    // Added again after its removal: it comes back
    const again = withWebBook(removed, ref, 300)
    expect(webBooksOf(merged(removed, again))).toEqual([ref])
    expect(
      webBooksOf(merged(again, withoutWebBook(again, URL_ID, 250))),
    ).toEqual([ref])
  })

  it('take the later state of a link, dead on a tie', () => {
    const dead = withLink(added, URL_ID, true, 200)
    expect(merged(added, dead).books[URL_ID]?.link).toEqual({
      dead: true,
      at: 200,
    })
    // Working again later on another device
    const working = withLink(dead, URL_ID, false, 300)
    expect(merged(dead, working).books[URL_ID]?.link).toEqual({
      dead: false,
      at: 300,
    })
    const tie = withLink(added, URL_ID, true, 100)
    expect(merged(added, tie).books[URL_ID]?.link.dead).toBe(true)
    // A link found as it was changes nothing to sync
    expect(withLink(added, URL_ID, false, 400)).toBe(added)
  })

  it('keep the books of the web of a backup file', () => {
    const snapshot = withWeb(added)
    expect(readSnapshotOf(SNAPSHOT_FORMAT, JSON.stringify(snapshot))).toEqual({
      _tag: 'Read',
      snapshot,
    })
  })
})

describe('the bookmarks in the snapshot of the ebook reader', () => {
  const mark = (at: number, name: string | null = null) => ({
    chapter: 2,
    progress: 0.4,
    words: 'It was a dark and stormy night',
    name,
    at,
  })
  const withMarks = (bookmarks: Bookmarks) =>
    snapshotOf([bookWith({ bookmarks })])

  it('come as none for each book of a box of format 7, as the release before wrote it', () => {
    const read = readSnapshotOf(SNAPSHOT_FORMAT, JSON.stringify(format7))
    expect(read._tag).toBe('Read')
    const snapshot = read._tag === 'Read' ? read.snapshot : EMPTY_SNAPSHOT
    expect(snapshot).toEqual({
      ...format7,
      v: SNAPSHOT_VERSION,
      books: Object.fromEntries(
        Object.entries(format7.books).map(([id, book]) => [
          id,
          { ...book, bookmarks: NO_BOOKMARKS },
        ]),
      ),
    })
  })

  it('carry the bookmarks of a synced book, not of a book of a library folder', () => {
    const bookmarks = withBookmark(NO_BOOKMARKS, 'b1', mark(10))
    const snapshot = snapshotOf([
      bookWith({ bookmarks }),
      bookWith({ id: '3fbfc531324635dbec7d027a4fd8553e', bookmarks }),
    ])
    expect(Object.keys(snapshot.books)).toEqual([DRIVE])
    expect(snapshot.books[DRIVE]?.bookmarks).toEqual(bookmarks)
    // And come back on the other device
    expect(booksOf(snapshot, [])[0]?.bookmarks).toEqual(bookmarks)
  })

  it('take the later change of each, and keep a removal, the same whichever device merges', () => {
    const made = withBookmark(NO_BOOKMARKS, 'b1', mark(10))
    const renamed = withBookmarkName(made, 'b1', 'The storm', 20)
    const removed = withoutBookmark(made, 'b1', 15)
    const other = withBookmark(NO_BOOKMARKS, 'b2', mark(12))
    const merge = (a: Bookmarks, b: Bookmarks) => {
      const ab = mergeSnapshots(withMarks(a), withMarks(b))
      expect(sameSnapshot(ab, mergeSnapshots(withMarks(b), withMarks(a)))).toBe(
        true,
      )
      return ab.books[DRIVE]?.bookmarks ?? NO_BOOKMARKS
    }
    // A bookmark made on one device reaches the other
    expect(shownBookmarks(merge(made, other)).map(({ id }) => id)).toEqual([
      'b1',
      'b2',
    ])
    // Removed after it was made: it leaves every device, its removal kept
    const gone = merge(made, removed)
    expect(shownBookmarks(gone)).toEqual([])
    expect(gone.removed).toEqual({ b1: 15 })
    // Renamed later than its removal: the later change wins
    expect(shownBookmarks(merge(renamed, removed))).toEqual([
      { id: 'b1', bookmark: mark(20, 'The storm') },
    ])
  })

  it('start again with none for a book only here, on a join with Replace', () => {
    const bookmarks = withBookmark(NO_BOOKMARKS, 'b1', mark(10))
    expect(booksOf(EMPTY_SNAPSHOT, [bookWith({ bookmarks })])).toEqual([
      bookWith(),
    ])
  })
})
