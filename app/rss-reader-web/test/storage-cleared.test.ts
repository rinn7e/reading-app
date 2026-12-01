/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import {
  CURRENT_SCHEMA_VERSION,
  OutdatedPageError,
  SCHEMA_KEY,
  type StorageLike,
  removeStored,
  writeStored,
} from '../src/storage/schema'

// A file of its own: a page that saw the format gone refuses every write of
// the app until it reloads, a state of the module the other tests must not
// share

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

describe('a page whose device another tab cleared', () => {
  it('writes nothing once another tab cleared the format', () => {
    // A page always boots through `prepareStorage`, which writes the format:
    // none stored means this device was cleared since
    const storage = storageWith({ 'rss-reader:theme:v1': '{}' })
    expect(() => writeStored('rss-reader:layout:v1', {}, storage)).toThrow(
      OutdatedPageError,
    )
    expect(() => removeStored('rss-reader:theme:v1', storage)).toThrow(
      OutdatedPageError,
    )
    const empty = storageWith()
    expect(() => writeStored('rss-reader:layout:v1', {}, empty)).toThrow(
      OutdatedPageError,
    )
    expect(empty.getItem(SCHEMA_KEY)).toBeNull()
    expect(storage.getItem('rss-reader:theme:v1')).toBe('{}')
  })

  it('still writes nothing once a fresh start writes the format again', () => {
    const storage = storageWith()
    // The format gone: refused, and remembered
    expect(() => writeStored('rss-reader:layout:v1', {}, storage)).toThrow(
      OutdatedPageError,
    )
    // Another tab starts fresh and writes it again: still refused here
    storage.setItem(SCHEMA_KEY, String(CURRENT_SCHEMA_VERSION))
    expect(() => writeStored('rss-reader:layout:v1', {}, storage)).toThrow(
      OutdatedPageError,
    )
    expect(storage.getItem('rss-reader:layout:v1')).toBeNull()
  })
})
