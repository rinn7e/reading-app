/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
  DEFAULT_SETTINGS,
  EMPTY_SETTINGS_BOX,
  EMPTY_SETTINGS_SYNC,
  settingsBoxOf,
} from 'reader-ui/sync/settings'
import { readSnapshotOf } from 'reader-ui/sync/snapshot'
import { describe, expect, it } from 'vitest'

import { DriveConnectionCodec } from '../src/renderer/drive'
import { type Book, CONTENTS_TOP, START } from '../src/renderer/library'
import {
  EMPTY_SNAPSHOT,
  SNAPSHOT_FORMAT,
  booksOf,
  isSyncedId,
  mergeSnapshots,
  sameSnapshot,
  snapshotOf,
} from '../src/renderer/sync/snapshot'
import format2 from './fixture/sync-snapshot-format-2.json'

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
    expect(readSnapshotOf(SNAPSHOT_FORMAT, '{"v":4,"books":{}}')).toEqual({
      _tag: 'Newer',
      version: 4,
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
  const mac = { id: 'mac-id', name: 'Mac' }

  it('come as none from a box of format 2, as a real release wrote it', () => {
    const read = readSnapshotOf(SNAPSHOT_FORMAT, JSON.stringify(format2))
    expect(read._tag).toBe('Read')
    const snapshot = read._tag === 'Read' ? read.snapshot : EMPTY_SNAPSHOT
    expect(snapshot).toEqual({
      ...format2,
      v: 3,
      settings: EMPTY_SETTINGS_BOX,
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
          ...DEFAULT_SETTINGS,
          reading: { ...DEFAULT_SETTINGS.reading, font: 'palatino' },
        },
        { order: ['books', 'content', 'toc'], hidden: ['toc'] },
      ),
    )
    const there = snapshotOf([], undefined, null, {
      account: { 'reading.font': ['sans', 9], scheme: ['dark', 3] },
      devices: {},
    })
    const merged = mergeSnapshots(here, there)
    // The font chosen on the Mac before settings synced loses to a change
    expect(merged.settings.account).toEqual({
      'reading.font': ['sans', 9],
      scheme: ['dark', 3],
    })
    expect(merged.settings.devices[mac.id]?.layout).toEqual({
      order: ['books', 'content', 'toc'],
      hidden: ['toc'],
    })
    expect(sameSnapshot(merged, mergeSnapshots(there, here))).toBe(true)
  })
})
