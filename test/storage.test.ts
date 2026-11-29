/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'

import { type Article, type Feed } from '../src/common/type/feed'
import { loadAll, removeFeed, saveChanges } from '../src/storage/db'

const feed: Feed = {
  url: 'https://a.example/rss',
  title: 'A',
  siteUrl: null,
  addedAt: 1,
  lastFetchedAt: null,
  error: null,
}

const article = (id: string): Article => ({
  id,
  feedUrl: feed.url,
  title: id,
  link: null,
  summary: '',
  published: null,
  fetchedAt: 1,
  read: false,
})

describe('the storage on this device', () => {
  it('keeps feeds and articles, and removes a feed with its articles', async () => {
    await saveChanges({ feeds: [feed], articles: [article('x'), article('y')] })
    await saveChanges({ removedArticleIds: ['y'] })
    const stored = await loadAll()
    expect(stored.feeds).toEqual([feed])
    expect(stored.articles.map((a) => a.id)).toEqual(['x'])
    await removeFeed(feed.url)
    expect(await loadAll()).toEqual({
      feeds: [],
      articles: [],
      readMarks: [],
      feedRemovals: [],
    })
  })
})
