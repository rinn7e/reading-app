/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import 'fake-indexeddb/auto'
import { takeStartNotice } from 'reader-ui/storage/clear'
import { ACCOUNT_GONE_NOTICE } from 'reader-ui/sync/sync'
import { describe, expect, it, vi } from 'vitest'

import { type Feed } from '../src/common/type/feed'
import { loadAll, saveChanges } from '../src/storage/db'
import { RSS_SCHEMA, SCHEMA_KEY } from '../src/storage/schema'
import { clearThisDevice } from '../src/sync/sync'

const feed: Feed = {
  url: 'https://a.example/rss',
  title: 'A',
  siteUrl: null,
  addedAt: 1,
  lastFetchedAt: null,
  error: null,
}

describe('Log out and Delete account', () => {
  it('delete the database and every key of the RSS reader, then restart', async () => {
    await saveChanges({ feeds: [feed] })
    localStorage.setItem(SCHEMA_KEY, '5')
    localStorage.setItem('rss-reader:profile:v1', '{"name":"Tidy Fox"}')
    localStorage.setItem('rss-reader:sync:v1', '{"key":"acid"}')
    localStorage.setItem('ebook-reader:profile:v1', '{"name":"Calm Owl"}')
    const restart = vi.fn()
    await clearThisDevice(null, restart)
    expect(restart).toHaveBeenCalledOnce()
    expect(Object.keys(localStorage)).toEqual(['ebook-reader:profile:v1'])
    const names = (await indexedDB.databases()).map((db) => db.name)
    expect(names).not.toContain('rss-reader')
    // A save on its way neither makes the database again nor writes
    await expect(saveChanges({ feeds: [feed] })).rejects.toThrow('reload it')
    await expect(loadAll()).rejects.toThrow('reload it')
    expect((await indexedDB.databases()).map((db) => db.name)).not.toContain(
      'rss-reader',
    )
  })
})

describe('a device whose account was deleted on another one', () => {
  it('is cleared, then says so once when it starts again', async () => {
    localStorage.clear()
    localStorage.setItem('ebook-reader:profile:v1', '{"name":"Calm Owl"}')
    localStorage.setItem(SCHEMA_KEY, '5')
    localStorage.setItem('rss-reader:sync:v1', '{"key":"acid"}')
    const restart = vi.fn()
    await clearThisDevice(ACCOUNT_GONE_NOTICE, restart)
    expect(restart).toHaveBeenCalledOnce()
    expect(Object.keys(localStorage)).toEqual(['ebook-reader:profile:v1'])
    // Left for the fresh start (`start-notice.test.ts`), once
    expect(takeStartNotice(RSS_SCHEMA)).toBe(ACCOUNT_GONE_NOTICE)
    expect(takeStartNotice(RSS_SCHEMA)).toBeNull()
  })
})
