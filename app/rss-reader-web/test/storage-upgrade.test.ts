/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { describe, expect, it } from 'vitest'

import { type Feed } from '../src/common/type/feed'
import { loadAll } from '../src/storage/db'

const feed: Feed = {
  url: 'https://a.example/rss',
  title: 'A',
  siteUrl: null,
  addedAt: 1,
  lastFetchedAt: null,
  error: null,
}

describe('a database of the format before', () => {
  it('opens at the current format with its feeds kept and no folders', async () => {
    // The database as format 3 left it
    const before = await openDB('rss-reader', 3, {
      upgrade(database) {
        database.createObjectStore('feeds', { keyPath: 'url' })
        database
          .createObjectStore('articles', { keyPath: 'id' })
          .createIndex('feedUrl', 'feedUrl')
        database.createObjectStore('readMarks', { keyPath: 'id' })
        database.createObjectStore('feedRemovals', { keyPath: 'url' })
      },
    })
    await before.put('feeds', feed)
    before.close()
    expect(await loadAll()).toEqual({
      feeds: [feed],
      articles: [],
      readMarks: [],
      feedRemovals: [],
      folders: [],
      folderRemovals: [],
    })
  })
})
