/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { decodeLayout } from 'reader-ui/layout/layout'
import { decodeReading } from 'reader-ui/reading/reading'
import {
  type StorageLike,
  prepareStorage,
  schemaKey,
} from 'reader-ui/storage/schema'
import { decodeTheme } from 'reader-ui/theme/theme'
import { describe, expect, it } from 'vitest'

import { LAYOUT } from '../src/renderer/app'
import { decodeLibrary } from '../src/renderer/library'
import {
  CURRENT_SCHEMA_VERSION,
  EBOOK_SCHEMA,
  MIGRATION_STEPS,
} from '../src/renderer/storage/schema'
import format1 from './fixture/storage-format-1.json'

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
      books: [42, { id: 'a', read: [], chapters: null }],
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
    // Format 2 changed the library only
    for (const [key, value] of Object.entries(stored)) {
      if (key !== schemaKey(EBOOK_SCHEMA) && key !== LIBRARY_KEY) {
        expect(storage.getItem(key)).toBe(value)
      }
    }
    expect(decodeTheme(storage.getItem('ebook-reader:theme:v1'))).toEqual({
      theme: 'cream',
      scheme: 'auto',
      fontSize: 16,
    })
    expect(
      decodeLayout(storage.getItem('ebook-reader:layout:v1'), LAYOUT)?.order,
    ).toEqual(['books', 'content', 'toc'])
    expect(
      decodeReading(storage.getItem('ebook-reader:reading:v1')),
    ).toMatchObject({ font: 'serif', fontSize: 18 })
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
        position: { chapter: 3, progress: 0.42 },
        read: [],
        chapters: null,
      },
      {
        id: '9b8c7d6e5f4a3b2c',
        title: 'Short Stories',
        author: null,
        addedAt: 1764547200000,
        position: { chapter: 0, progress: 0 },
        read: [],
        chapters: null,
      },
    ])
  })
})
