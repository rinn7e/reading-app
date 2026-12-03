/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { decodeLayout } from 'reader-ui/layout/layout'
import { decodeProfile, loadProfile } from 'reader-ui/profile/profile'
import { READING_DEFAULTS, decodeReading } from 'reader-ui/reading/reading'
import {
  OutdatedPageError,
  type StorageLike,
  prepareStorage,
  schemaKey,
  storeOf,
} from 'reader-ui/storage/schema'
import { EMPTY_SETTINGS_SYNC, loadSettingsSync } from 'reader-ui/sync/settings'
import { decodeSync } from 'reader-ui/sync/sync'
import { decodeTheme } from 'reader-ui/theme/theme'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { APP_NAME, LAYOUT } from '../src/renderer/app'
import { decodeLibrary } from '../src/renderer/library'
import {
  CURRENT_SCHEMA_VERSION,
  EBOOK_SCHEMA,
  MIGRATION_STEPS,
} from '../src/renderer/storage/schema'
import { decodeLastOpen } from '../src/renderer/url'
import format1 from './fixture/storage-format-1.json'
import format2 from './fixture/storage-format-2.json'
import format3 from './fixture/storage-format-3.json'
import format4 from './fixture/storage-format-4.json'
import format5 from './fixture/storage-format-5.json'
import format6 from './fixture/storage-format-6.json'
import format7 from './fixture/storage-format-7.json'
import format8 from './fixture/storage-format-8.json'
import format11 from './fixture/storage-format-11.json'

// A storage in memory, with the same API as localStorage
const storageWith = (entries: Record<string, string> = {}) => {
  const items = new Map(Object.entries(entries))
  const storage: StorageLike = {
    get length() {
      return items.size
    },
    key: (index) => [...items.keys()][index] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value)
    },
    removeItem: (key) => {
      items.delete(key)
    },
  }
  return storage
}

const LIBRARY_KEY = 'ebook-reader:library:v1'
const READING_KEY = 'ebook-reader:reading:v1'
const PROFILE_KEY = 'ebook-reader:profile:v1'
const ASIDE_KEY = 'ebook-reader:profile-aside:v1'

// The step of the kinds asks the browser what this device is: here a
// computer, as jsdom has no `matchMedia`
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
})

describe('the steps of the stored format', () => {
  it('go up one by one to the current version', () => {
    MIGRATION_STEPS.forEach((step, index) => expect(step.to).toBe(index + 2))
    expect(MIGRATION_STEPS.at(-1)?.to ?? 1).toBe(CURRENT_SCHEMA_VERSION)
  })

  it('add the chapters read to each book, and leave what is not one', () => {
    const storage = storageWith({
      [schemaKey(EBOOK_SCHEMA)]: '1',
      [LIBRARY_KEY]: '{"books":[42,{"id":"a"}]}',
    })
    prepareStorage(storage, EBOOK_SCHEMA)
    expect(JSON.parse(storage.getItem(LIBRARY_KEY) ?? '')).toEqual({
      books: [
        42,
        {
          id: 'a',
          read: [],
          marks: {},
          chapters: null,
          contentsScroll: { progress: 0, at: 0 },
          bookmarks: { kept: {}, removed: {} },
        },
      ],
    })
  })

  it('take out the bookmarks a device of format 10 kept, then start every book with none of the pages', () => {
    const book = { id: 'a', read: [1], marks: {}, chapters: 3 }
    const storage = storageWith({
      [schemaKey(EBOOK_SCHEMA)]: '10',
      [LIBRARY_KEY]: JSON.stringify({
        books: [
          {
            ...book,
            bookmarks: {
              kept: { b1: { chapter: 1, progress: 0.4, words: 'x', at: 5 } },
              removed: {},
            },
          },
        ],
      }),
    })
    prepareStorage(storage, EBOOK_SCHEMA)
    expect(storage.getItem(schemaKey(EBOOK_SCHEMA))).toBe(
      String(CURRENT_SCHEMA_VERSION),
    )
    expect(JSON.parse(storage.getItem(LIBRARY_KEY) ?? '')).toEqual({
      books: [{ ...book, bookmarks: { kept: {}, removed: {} } }],
    })
  })

  it('stamp each place and leave the chapters read with no time', () => {
    const storage = storageWith({
      [schemaKey(EBOOK_SCHEMA)]: '2',
      [LIBRARY_KEY]:
        '{"books":["x",{"id":"a","position":{"chapter":1,"progress":0.5},"read":[0]}]}',
    })
    prepareStorage(storage, EBOOK_SCHEMA)
    expect(JSON.parse(storage.getItem(LIBRARY_KEY) ?? '')).toEqual({
      books: [
        'x',
        {
          id: 'a',
          position: { chapter: 1, progress: 0.5, at: 0 },
          read: [0],
          marks: {},
          contentsScroll: { progress: 0, at: 0 },
          bookmarks: { kept: {}, removed: {} },
        },
      ],
    })
  })

  it('leave a library they cannot read as it is', () => {
    const storage = storageWith({
      [schemaKey(EBOOK_SCHEMA)]: '1',
      [LIBRARY_KEY]: '{"shelves":[]}',
    })
    prepareStorage(storage, EBOOK_SCHEMA)
    expect(storage.getItem(LIBRARY_KEY)).toBe('{"shelves":[]}')
  })
})

// What a release of format 1 stored: each later format must still bring
// it up with nothing lost
describe('the stored data of format 1', () => {
  const stored = format1 as Record<string, string>

  it('is brought to the current format and read whole', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage, EBOOK_SCHEMA)).toEqual({
      _tag: 'Migrated',
      from: 1,
      to: CURRENT_SCHEMA_VERSION,
    })
    // Formats 2 and 3 changed the library only, format 4 nothing kept,
    // format 5 the font of the reader
    for (const [key, value] of Object.entries(stored)) {
      if (
        key !== schemaKey(EBOOK_SCHEMA) &&
        key !== LIBRARY_KEY &&
        key !== READING_KEY
      ) {
        expect(storage.getItem(key)).toBe(value)
      }
    }
    expect(decodeTheme(storage.getItem('ebook-reader:theme:v1'))).toEqual({
      theme: 'cream',
      scheme: 'auto',
      fontSize: 16,
      // Kept before the darker text was a choice: off
      darkerText: false,
      addMissingChapters: true,
    })
    expect(
      decodeLayout(storage.getItem('ebook-reader:layout:v1'), LAYOUT)?.order,
    ).toEqual(['books', 'content', 'toc'])
    expect(
      decodeReading(
        storage.getItem('ebook-reader:reading:v1'),
        READING_DEFAULTS.computer,
      ),
    ).toMatchObject({ font: 'iowan', fontSize: 18 })
  })

  it('keeps every book with its place, no chapter read, and no count yet', () => {
    const storage = storageWith(stored)
    prepareStorage(storage, EBOOK_SCHEMA)
    expect(decodeLibrary(storage.getItem(LIBRARY_KEY))).toEqual([
      {
        id: '3f2a9c1d0b7e4a65',
        title: 'A Sample Book',
        author: 'Ann Author',
        addedAt: 1764460800000,
        position: { chapter: 3, progress: 0.42, at: 0 },
        read: [],
        marks: {},
        chapters: null,
        contentsScroll: { progress: 0, at: 0 },
        bookmarks: { kept: {}, removed: {} },
      },
      {
        id: '9b8c7d6e5f4a3b2c',
        title: 'Short Stories',
        author: null,
        addedAt: 1764547200000,
        position: { chapter: 0, progress: 0, at: 0 },
        read: [],
        marks: {},
        chapters: null,
        contentsScroll: { progress: 0, at: 0 },
        bookmarks: { kept: {}, removed: {} },
      },
    ])
  })
})

// What a release of format 2 stored: the chapters read and counted, which
// format 3 keeps, with places and marks made at no known time
describe('the stored data of format 2', () => {
  const stored = format2 as Record<string, string>

  it('is brought to the current format with its places and chapters read', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage, EBOOK_SCHEMA)).toEqual({
      _tag: 'Migrated',
      from: 2,
      to: CURRENT_SCHEMA_VERSION,
    })
    for (const [key, value] of Object.entries(stored)) {
      if (
        key !== schemaKey(EBOOK_SCHEMA) &&
        key !== LIBRARY_KEY &&
        key !== READING_KEY
      ) {
        expect(storage.getItem(key)).toBe(value)
      }
    }
    // The serif kept then is Iowan, the rest of the settings as they were
    expect(
      decodeReading(storage.getItem(READING_KEY), READING_DEFAULTS.computer),
    ).toEqual({
      fontSize: 18,
      lineHeight: 1.7,
      width: 'medium',
      font: 'iowan',
      sentenceLines: false,
      position: 0.5,
      focusPosition: 0.5,
      mode: 'swipe',
    })
    expect(decodeLibrary(storage.getItem(LIBRARY_KEY))).toEqual([
      {
        id: '3f2a9c1d0b7e4a65f0e1d2c3b4a59687',
        title: 'A Sample Book',
        author: 'Ann Author',
        addedAt: 1764460800000,
        position: { chapter: 3, progress: 0.42, at: 0 },
        read: [0, 1, 2],
        marks: {},
        chapters: [0, 1, 2, 3, 4],
        contentsScroll: { progress: 0, at: 0 },
        bookmarks: { kept: {}, removed: {} },
      },
      {
        id: '9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e',
        title: 'Short Stories',
        author: null,
        addedAt: 1764547200000,
        position: { chapter: 0, progress: 0, at: 0 },
        read: [],
        marks: {},
        chapters: null,
        contentsScroll: { progress: 0, at: 0 },
        bookmarks: { kept: {}, removed: {} },
      },
    ])
  })
})

// What a release of format 3 stored, before the profile: format 4 keeps it
// all, and the profile comes with the sync account
describe('the stored data of format 3', () => {
  const stored = format3 as Record<string, string>

  it('is brought to the current format with nothing changed', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage, EBOOK_SCHEMA)).toEqual({
      _tag: 'Migrated',
      from: 3,
      to: CURRENT_SCHEMA_VERSION,
    })
    // Format 5 changed the font of the reader only, format 8 the scroll of
    // the contents of each book
    for (const [key, value] of Object.entries(stored)) {
      if (
        key !== schemaKey(EBOOK_SCHEMA) &&
        key !== READING_KEY &&
        key !== LIBRARY_KEY
      ) {
        expect(storage.getItem(key)).toBe(value)
      }
    }
    expect(decodeLibrary(storage.getItem(LIBRARY_KEY))).toMatchObject([
      {
        id: 'drive:1AbC-dEf_2',
        position: { chapter: 3, progress: 0.42, at: 1764633600000 },
        read: [0, 1, 2],
        contentsScroll: { progress: 0, at: 0 },
        bookmarks: { kept: {}, removed: {} },
      },
      { id: '9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e' },
    ])
    expect(
      decodeReading(storage.getItem(READING_KEY), READING_DEFAULTS.computer),
    ).toEqual({
      fontSize: 18,
      lineHeight: 1.7,
      width: 'medium',
      font: 'iowan',
      sentenceLines: false,
      position: 0.5,
      focusPosition: 0.5,
      mode: 'swipe',
    })
    expect(storage.getItem(PROFILE_KEY)).toBeNull()
    // Sync stays on with its key
    expect(decodeSync(storage.getItem('ebook-reader:sync:v1'))).toMatchObject({
      _tag: 'KeyOn',
      key: 'acid-acorn-abacus-agent-alarm-album',
    })
  })

  it('has no profile kept with its key, so its first sync takes the one of the account', () => {
    const storage = storageWith(stored)
    prepareStorage(storage, EBOOK_SCHEMA)
    const env = { store: storeOf(EBOOK_SCHEMA, storage), appName: APP_NAME }
    expect(loadProfile(env, true)).toBeNull()
    expect(storage.getItem(PROFILE_KEY)).toBeNull()
  })
})

// What a release of format 4 stored, before the fonts were named: the
// serif chosen then is Iowan, and nothing else changes
describe('the stored data of format 4', () => {
  const stored = format4 as Record<string, string>

  it('keeps the serif chosen as Iowan, nothing else changed', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage, EBOOK_SCHEMA)).toEqual({
      _tag: 'Migrated',
      from: 4,
      to: CURRENT_SCHEMA_VERSION,
    })
    expect(
      decodeReading(storage.getItem(READING_KEY), READING_DEFAULTS.computer),
    ).toEqual({
      fontSize: 16,
      lineHeight: 1.7,
      width: 'narrow',
      font: 'iowan',
      sentenceLines: false,
      position: 0.5,
      focusPosition: 0.5,
      mode: 'swipe',
    })
    // Written renamed by the step of format 5, not only read as Iowan
    expect(JSON.parse(storage.getItem(READING_KEY) ?? '{}')).toMatchObject({
      font: 'iowan',
    })
    // With no sync key, the profile is set aside by the step of format 6
    expect(storage.getItem(ASIDE_KEY)).toBe(stored[PROFILE_KEY])
    for (const [key, value] of Object.entries(stored)) {
      if (
        key !== schemaKey(EBOOK_SCHEMA) &&
        key !== READING_KEY &&
        key !== PROFILE_KEY &&
        key !== LIBRARY_KEY
      ) {
        expect(storage.getItem(key)).toBe(value)
      }
    }
    expect(decodeLibrary(storage.getItem(LIBRARY_KEY))).toMatchObject([
      { id: 'sample', read: [2], position: { chapter: 2 } },
    ])
  })
})

// What a release of format 5 stored, before the profile belonged to the
// sync account: the random profile of a first start on a device with no
// sync key, set aside for the account created later, and shown nowhere
// meanwhile
describe('the stored data of format 5', () => {
  const stored = format5 as Record<string, string>

  it('sets the profile aside with no sync key, nothing else changed', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage, EBOOK_SCHEMA)).toEqual({
      _tag: 'Migrated',
      from: 5,
      to: CURRENT_SCHEMA_VERSION,
    })
    expect(storage.getItem(PROFILE_KEY)).toBeNull()
    expect(storage.getItem(ASIDE_KEY)).toBe(stored[PROFILE_KEY])
    const env = { store: storeOf(EBOOK_SCHEMA, storage), appName: APP_NAME }
    expect(loadProfile(env, false)).toBeNull()
    expect(decodeProfile(storage.getItem(ASIDE_KEY))).toEqual({
      name: 'Sunny Fern',
      seed: 880089721,
      changedAt: 0,
    })
    for (const [key, value] of Object.entries(stored)) {
      if (key !== schemaKey(EBOOK_SCHEMA) && key !== PROFILE_KEY) {
        expect(storage.getItem(key)).toBe(value)
      }
    }
  })

  it('sets the profile aside with a key joined whose first sync never went well', () => {
    const storage = storageWith({
      ...stored,
      'ebook-reader:sync:v1': JSON.stringify({
        key: 'acid-acorn-abacus-agent-alarm-album',
        joining: true,
      }),
    })
    expect(prepareStorage(storage, EBOOK_SCHEMA)._tag).toBe('Migrated')
    expect(storage.getItem(PROFILE_KEY)).toBeNull()
    expect(storage.getItem(ASIDE_KEY)).toBe(stored[PROFILE_KEY])
  })

  it('keeps the profile of a device with a sync key', () => {
    const storage = storageWith({
      ...stored,
      'ebook-reader:sync:v1': JSON.stringify({
        key: 'acid-acorn-abacus-agent-alarm-album',
      }),
    })
    expect(prepareStorage(storage, EBOOK_SCHEMA)._tag).toBe('Migrated')
    expect(storage.getItem(ASIDE_KEY)).toBeNull()
    const env = { store: storeOf(EBOOK_SCHEMA, storage), appName: APP_NAME }
    expect(loadProfile(env, true)).toMatchObject({ name: 'Sunny Fern' })
  })
})

// What a release of format 6 stored, before the settings synced: kept as it
// was, and a window of that release, left open, is refused from then on
describe('the stored data of format 6', () => {
  const stored = format6 as Record<string, string>

  it('is kept whole', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage, EBOOK_SCHEMA)).toEqual({
      _tag: 'Migrated',
      from: 6,
      to: CURRENT_SCHEMA_VERSION,
    })
    for (const [key, value] of Object.entries(stored)) {
      if (key !== schemaKey(EBOOK_SCHEMA)) {
        expect(storage.getItem(key)).toBe(value)
      }
    }
    // Read whole by the decoders of this release, with no settings of the
    // sync account yet
    expect(decodeTheme(storage.getItem('ebook-reader:theme:v1'))).toEqual({
      theme: 'gray',
      scheme: 'light',
      fontSize: 16,
      darkerText: false,
      addMissingChapters: true,
    })
    expect(
      decodeLayout(storage.getItem('ebook-reader:layout:v1'), LAYOUT)?.locked,
    ).toBe(true)
    expect(loadSettingsSync(storeOf(EBOOK_SCHEMA, storage))).toEqual(
      EMPTY_SETTINGS_SYNC,
    )
  })

  it('refuses the writes of a window of the release before', () => {
    const storage = storageWith(stored)
    prepareStorage(storage, EBOOK_SCHEMA)
    const before = storeOf(
      {
        ...EBOOK_SCHEMA,
        steps: MIGRATION_STEPS.filter((step) => step.to <= 6),
      },
      storage,
    )
    expect(() => before.write('theme:v1', { theme: 'plain' })).toThrow(
      OutdatedPageError,
    )
    expect(storage.getItem('ebook-reader:theme:v1')).toBe(
      stored['ebook-reader:theme:v1'],
    )
  })
})

// What a release of format 7 stored, before the scroll of the contents and
// the book left open were kept: each book keeps its place, with its
// contents at their top, and the window opens on the library
const SETTINGS_SYNC = 'ebook-reader:settings-sync:v1'

describe('the stored data of format 7', () => {
  const stored = format7 as Record<string, string>

  it('keeps every book with its place and its contents at their top', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage, EBOOK_SCHEMA)).toEqual({
      _tag: 'Migrated',
      from: 7,
      to: CURRENT_SCHEMA_VERSION,
    })
    for (const [key, value] of Object.entries(stored)) {
      if (
        key !== schemaKey(EBOOK_SCHEMA) &&
        key !== LIBRARY_KEY &&
        key !== SETTINGS_SYNC
      ) {
        expect(storage.getItem(key)).toBe(value)
      }
    }
    expect(decodeLibrary(storage.getItem(LIBRARY_KEY))).toEqual([
      {
        id: 'long-book-0000000000000000000000',
        title: 'The Long River',
        author: 'Ann Author',
        addedAt: 1796168158939,
        position: { chapter: 0, progress: 0.5, at: 1796168160678 },
        read: [],
        marks: {},
        chapters: Array.from({ length: 40 }, (_, index) => index),
        contentsScroll: { progress: 0, at: 0 },
        bookmarks: { kept: {}, removed: {} },
      },
      {
        id: 'short-book-000000000000000000000',
        title: 'Short Stories',
        author: 'Ben Writer',
        addedAt: 1796168158939,
        position: { chapter: 0, progress: 0, at: 0 },
        read: [],
        marks: {},
        chapters: [0, 1, 2, 3],
        contentsScroll: { progress: 0, at: 0 },
        bookmarks: { kept: {}, removed: {} },
      },
    ])
    expect(
      decodeLastOpen(storage.getItem('ebook-reader:last-open:v1')),
    ).toBeNull()
  })

  it('refuses the writes of a window of the release before', () => {
    const storage = storageWith(stored)
    prepareStorage(storage, EBOOK_SCHEMA)
    const before = storeOf(
      {
        ...EBOOK_SCHEMA,
        steps: MIGRATION_STEPS.filter((step) => step.to <= 7),
      },
      storage,
    )
    expect(() => before.write('library:v1', { books: [] })).toThrow(
      OutdatedPageError,
    )
  })
})

// What a release of format 8 stored, before the reading settings were kept
// per kind of device: kept as it was, its device given its kind (asked of
// the browser by its step), and a window of that release, left open, is
// refused
describe('the stored data of format 8', () => {
  const stored = format8 as Record<string, string>

  it('is kept whole, its device given its kind', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage, EBOOK_SCHEMA)).toEqual({
      _tag: 'Migrated',
      from: 8,
      to: CURRENT_SCHEMA_VERSION,
    })
    for (const [key, value] of Object.entries(stored)) {
      if (key !== schemaKey(EBOOK_SCHEMA) && key !== SETTINGS_SYNC) {
        expect(storage.getItem(key)).toBe(value)
      }
    }
    const settingsSync = loadSettingsSync(storeOf(EBOOK_SCHEMA, storage))
    expect(settingsSync.device).toEqual({
      id: '16b4e384-711b-41f8-a0eb-9b7a86bd1f46',
      name: 'Mac',
      kind: 'computer',
    })
    expect(settingsSync.devices).toEqual({})
    // The reading values it knew stay, to go with its kind
    expect(settingsSync.account['reading.fontSize']).toEqual([
      19, 1796500000000,
    ])
    expect(settingsSync.own).toEqual(['reading.sentenceLines'])
  })

  it('refuses the writes of a window of the release before', () => {
    const storage = storageWith(stored)
    prepareStorage(storage, EBOOK_SCHEMA)
    const before = storeOf(
      {
        ...EBOOK_SCHEMA,
        steps: MIGRATION_STEPS.filter((step) => step.to <= 8),
      },
      storage,
    )
    expect(() => before.write('reading:v1', { fontSize: 12 })).toThrow(
      OutdatedPageError,
    )
  })
})

// What the release of format 11 stored, with the bookmarks taken out again
// and no choice of Swipe or Scroll: each book comes with no bookmark, and
// the reader reads in pages, the default of every reader
describe('the stored data of format 11', () => {
  const stored = format11 as Record<string, string>

  it('gives every book no bookmark, and reads in pages, nothing else changed', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage, EBOOK_SCHEMA)).toEqual({
      _tag: 'Migrated',
      from: 11,
      to: CURRENT_SCHEMA_VERSION,
    })
    for (const [key, value] of Object.entries(stored)) {
      if (key !== schemaKey(EBOOK_SCHEMA) && key !== LIBRARY_KEY) {
        expect(storage.getItem(key)).toBe(value)
      }
    }
    expect(decodeLibrary(storage.getItem(LIBRARY_KEY))).toEqual([
      {
        id: 'drive:1AbC-dEf_2',
        title: 'A Sample Book',
        author: 'Ann Author',
        addedAt: 1796400000000,
        position: { chapter: 2, progress: 0.35, at: 1796600000000 },
        read: [0, 1],
        marks: { 0: 1796500000000, 1: 1796550000000 },
        chapters: [0, 1, 2, 3],
        contentsScroll: { progress: 0.2, at: 1796600000001 },
        bookmarks: { kept: {}, removed: {} },
      },
    ])
    expect(
      decodeReading(storage.getItem(READING_KEY), READING_DEFAULTS.computer),
    ).toEqual({
      fontSize: 19,
      lineHeight: 1.8,
      width: 'medium',
      font: 'iowan',
      sentenceLines: false,
      position: 0.1,
      focusPosition: 0.5,
      mode: 'swipe',
    })
  })

  it('refuses the writes of a window of the release before', () => {
    const storage = storageWith(stored)
    prepareStorage(storage, EBOOK_SCHEMA)
    const before = storeOf(
      {
        ...EBOOK_SCHEMA,
        steps: MIGRATION_STEPS.filter((step) => step.to <= 11),
      },
      storage,
    )
    expect(() => before.write('library:v1', { books: [] })).toThrow(
      OutdatedPageError,
    )
  })
})
