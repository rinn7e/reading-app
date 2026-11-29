/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { isRight } from 'fp-ts/Either'
import { type DBSchema, type IDBPDatabase, openDB } from 'idb'
import type * as t from 'io-ts'

import {
  type Article,
  ArticleCodec,
  type Feed,
  FeedCodec,
} from '../common/type/feed'

// The feeds and their articles, kept on this device in IndexedDB. Records
// read back are decoded: one that cannot be read (from an older build, or
// broken) is skipped instead of breaking the page

interface ReaderDb extends DBSchema {
  feeds: { key: string; value: Feed }
  articles: { key: string; value: Article; indexes: { feedUrl: string } }
}

const DB_NAME = 'rss-reader'

let opened: Promise<IDBPDatabase<ReaderDb>> | null = null

const db = (): Promise<IDBPDatabase<ReaderDb>> => {
  opened ??= openDB<ReaderDb>(DB_NAME, 1, {
    upgrade(database) {
      database.createObjectStore('feeds', { keyPath: 'url' })
      database
        .createObjectStore('articles', { keyPath: 'id' })
        .createIndex('feedUrl', 'feedUrl')
    },
  })
  return opened
}

const decodeAll = <A>(codec: t.Type<A>, values: unknown[]): A[] =>
  values.flatMap((value) => {
    const decoded = codec.decode(value)
    return isRight(decoded) ? [decoded.right] : []
  })

export interface Stored {
  feeds: Feed[]
  articles: Article[]
}

export const loadAll = async (): Promise<Stored> => {
  const database = await db()
  const [feeds, articles] = await Promise.all([
    database.getAll('feeds'),
    database.getAll('articles'),
  ])
  return {
    feeds: decodeAll(FeedCodec, feeds),
    articles: decodeAll(ArticleCodec, articles),
  }
}

// Writes feeds and articles, and removes articles, in one transaction
export const saveChanges = async ({
  feeds = [],
  articles = [],
  removedArticleIds = [],
}: {
  feeds?: Feed[]
  articles?: Article[]
  removedArticleIds?: string[]
}): Promise<void> => {
  const database = await db()
  const tx = database.transaction(['feeds', 'articles'], 'readwrite')
  await Promise.all([
    ...feeds.map((feed) => tx.objectStore('feeds').put(feed)),
    ...articles.map((article) => tx.objectStore('articles').put(article)),
    ...removedArticleIds.map((id) => tx.objectStore('articles').delete(id)),
    tx.done,
  ])
}

// Removes a feed and all of its articles
export const removeFeed = async (url: string): Promise<void> => {
  const database = await db()
  const tx = database.transaction(['feeds', 'articles'], 'readwrite')
  const ids = await tx.objectStore('articles').index('feedUrl').getAllKeys(url)
  await Promise.all([
    tx.objectStore('feeds').delete(url),
    ...ids.map((id) => tx.objectStore('articles').delete(id)),
    tx.done,
  ])
}
