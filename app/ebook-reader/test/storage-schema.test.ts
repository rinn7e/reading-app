/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { decodeLayout } from 'reader-ui/layout/layout'
import { decodeProfile, loadProfile } from 'reader-ui/profile/profile'
import { decodeReading } from 'reader-ui/reading/reading'
import {
  type StorageLike,
  prepareStorage,
  schemaKey,
  storeOf,
} from 'reader-ui/storage/schema'
import { decodeSync } from 'reader-ui/sync/sync'
import { decodeTheme } from 'reader-ui/theme/theme'
import { describe, expect, it } from 'vitest'

import { APP_NAME, LAYOUT } from '../src/renderer/app'
import { decodeLibrary } from '../src/renderer/library'
import {
  CURRENT_SCHEMA_VERSION,
  EBOOK_SCHEMA,
  MIGRATION_STEPS,
} from '../src/renderer/storage/schema'
import format1 from './fixture/storage-format-1.json'
import format2 from './fixture/storage-format-2.json'
import format3 from './fixture/storage-format-3.json'
import format4 from './fixture/storage-format-4.json'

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
      books: [42, { id: 'a', read: [], marks: {}, chapters: null }],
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
    })
    expect(
      decodeLayout(storage.getItem('ebook-reader:layout:v1'), LAYOUT)?.order,
    ).toEqual(['books', 'content', 'toc'])
    expect(
      decodeReading(storage.getItem('ebook-reader:reading:v1')),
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
    expect(decodeReading(storage.getItem(READING_KEY))).toEqual({
      fontSize: 18,
      lineHeight: 1.7,
      width: 'medium',
      font: 'iowan',
      sentenceLines: false,
      position: 0.5,
      focusPosition: 0.5,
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
      },
    ])
  })
})

// What a release of format 3 stored, before the profile: format 4 keeps it
// all, and the profile is made at random on the first start
describe('the stored data of format 3', () => {
  const stored = format3 as Record<string, string>
  const PROFILE_KEY = 'ebook-reader:profile:v1'

  it('is brought to the current format with nothing changed', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage, EBOOK_SCHEMA)).toEqual({
      _tag: 'Migrated',
      from: 3,
      to: CURRENT_SCHEMA_VERSION,
    })
    // Format 5 changed the font of the reader only
    for (const [key, value] of Object.entries(stored)) {
      if (key !== schemaKey(EBOOK_SCHEMA) && key !== READING_KEY) {
        expect(storage.getItem(key)).toBe(value)
      }
    }
    expect(decodeReading(storage.getItem(READING_KEY))).toEqual({
      fontSize: 18,
      lineHeight: 1.7,
      width: 'medium',
      font: 'iowan',
      sentenceLines: false,
      position: 0.5,
      focusPosition: 0.5,
    })
    expect(storage.getItem(PROFILE_KEY)).toBeNull()
    // Sync stays on with its key
    expect(decodeSync(storage.getItem('ebook-reader:sync:v1'))).toMatchObject({
      _tag: 'KeyOn',
      key: 'acid-acorn-abacus-agent-alarm-album',
    })
  })

  it('starts with a random profile, kept for the next start', () => {
    const storage = storageWith(stored)
    prepareStorage(storage, EBOOK_SCHEMA)
    const env = { store: storeOf(EBOOK_SCHEMA, storage), appName: APP_NAME }
    const made = loadProfile(env)
    expect(made).toMatchObject({ introduced: false, changedAt: 0 })
    expect(made.name).not.toBe('')
    expect(decodeProfile(storage.getItem(PROFILE_KEY))).toEqual(made)
    // The next start reads the same one
    expect(loadProfile(env)).toEqual(made)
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
    expect(decodeReading(storage.getItem(READING_KEY))).toEqual({
      fontSize: 16,
      lineHeight: 1.7,
      width: 'narrow',
      font: 'iowan',
      sentenceLines: false,
      position: 0.5,
      focusPosition: 0.5,
    })
    // Written renamed by the step of format 5, not only read as Iowan
    expect(JSON.parse(storage.getItem(READING_KEY) ?? '{}')).toMatchObject({
      font: 'iowan',
    })
    for (const [key, value] of Object.entries(stored)) {
      if (key !== schemaKey(EBOOK_SCHEMA) && key !== READING_KEY) {
        expect(storage.getItem(key)).toBe(value)
      }
    }
    expect(decodeLibrary(storage.getItem(LIBRARY_KEY))).toMatchObject([
      { id: 'sample', read: [2], position: { chapter: 2 } },
    ])
  })
})
