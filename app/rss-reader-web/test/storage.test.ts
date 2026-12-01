/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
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
      folders: [],
      folderRemovals: [],
    })
  })
})

describe('removing every feed at once', () => {
  it('removes feeds with their articles and folders, keeps their removals and the read marks, in one save', async () => {
    const other: Feed = { ...feed, url: 'https://b.example/rss', title: 'B' }
    const kept: Feed = { ...feed, url: 'https://c.example/rss', title: 'C' }
    const keptArticle = { ...article('k'), feedUrl: kept.url }
    const news = { id: 'f-news', name: 'News', at: 1 }
    const mark = { id: 'x', read: true, at: 2 }
    await saveChanges({
      feeds: [feed, other, kept],
      articles: [
        article('x'),
        { ...article('z'), feedUrl: other.url },
        keptArticle,
      ],
      readMarks: [mark],
      folders: [news],
    })
    await saveChanges({
      removedFeedUrls: [feed.url, other.url],
      feedRemovals: [
        { url: feed.url, at: 3 },
        { url: other.url, at: 3 },
      ],
      removedFolderIds: [news.id],
      folderRemovals: [{ id: news.id, at: 3 }],
    })
    // Only the feeds named go, with their own articles
    expect(await loadAll()).toEqual({
      feeds: [kept],
      articles: [keptArticle],
      readMarks: [mark],
      feedRemovals: [
        { url: feed.url, at: 3 },
        { url: other.url, at: 3 },
      ],
      folders: [],
      folderRemovals: [{ id: news.id, at: 3 }],
    })
    await removeFeed(kept.url)
    expect((await loadAll()).articles).toEqual([])
  })
})

describe('the folders on this device', () => {
  it('keeps folders and their removals, and removes a folder', async () => {
    const news = { id: 'f-news', name: 'News', at: 1 }
    const filed: Feed = { ...feed, folder: { id: news.id, at: 2 } }
    await saveChanges({ feeds: [filed], folders: [news] })
    expect((await loadAll()).folders).toEqual([news])
    expect((await loadAll()).feeds).toEqual([filed])
    await saveChanges({
      removedFolderIds: [news.id],
      folderRemovals: [{ id: news.id, at: 3 }],
    })
    const stored = await loadAll()
    expect(stored.folders).toEqual([])
    expect(stored.folderRemovals).toEqual([{ id: news.id, at: 3 }])
  })
})
