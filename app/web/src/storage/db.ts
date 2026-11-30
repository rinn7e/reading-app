/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { isRight } from 'fp-ts/Either'
import { type DBSchema, type IDBPDatabase, openDB } from 'idb'
import * as t from 'io-ts'

import {
  type Article,
  ArticleCodec,
  type Feed,
  FeedCodec,
} from '../common/type/feed'
import { type FeedRemoval, type ReadMark } from '../sync/snapshot'

// The feeds and their articles, kept on this device in IndexedDB. Records
// read back are decoded: one that cannot be read (from an older build, or
// broken) is skipped instead of breaking the page. For sync it also keeps
// when each article was marked read or unread, and when each feed was
// removed (`src/sync/snapshot.ts`)

interface ReaderDb extends DBSchema {
  feeds: { key: string; value: Feed }
  articles: { key: string; value: Article; indexes: { feedUrl: string } }
  readMarks: { key: string; value: ReadMark }
  feedRemovals: { key: string; value: FeedRemoval }
}

const ReadMarkCodec = t.type({ id: t.string, read: t.boolean, at: t.number })
const FeedRemovalCodec = t.type({ url: t.string, at: t.number })

const DB_NAME = 'rss-reader'

let opened: Promise<IDBPDatabase<ReaderDb>> | null = null

const db = (): Promise<IDBPDatabase<ReaderDb>> => {
  opened ??= openDB<ReaderDb>(DB_NAME, 2, {
    upgrade(database, oldVersion) {
      if (oldVersion < 1) {
        database.createObjectStore('feeds', { keyPath: 'url' })
        database
          .createObjectStore('articles', { keyPath: 'id' })
          .createIndex('feedUrl', 'feedUrl')
      }
      if (oldVersion < 2) {
        database.createObjectStore('readMarks', { keyPath: 'id' })
        database.createObjectStore('feedRemovals', { keyPath: 'url' })
      }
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
  readMarks: ReadMark[]
  feedRemovals: FeedRemoval[]
}

export const loadAll = async (): Promise<Stored> => {
  const database = await db()
  const [feeds, articles, readMarks, feedRemovals] = await Promise.all([
    database.getAll('feeds'),
    database.getAll('articles'),
    database.getAll('readMarks'),
    database.getAll('feedRemovals'),
  ])
  return {
    feeds: decodeAll(FeedCodec, feeds),
    articles: decodeAll(ArticleCodec, articles),
    readMarks: decodeAll(ReadMarkCodec, readMarks),
    feedRemovals: decodeAll(FeedRemovalCodec, feedRemovals),
  }
}

// Writes feeds, articles, read marks and removals, and removes articles, in
// one transaction
export const saveChanges = async ({
  feeds = [],
  articles = [],
  removedArticleIds = [],
  readMarks = [],
  feedRemovals = [],
}: {
  feeds?: Feed[]
  articles?: Article[]
  removedArticleIds?: string[]
  readMarks?: ReadMark[]
  feedRemovals?: FeedRemoval[]
}): Promise<void> => {
  const database = await db()
  const tx = database.transaction(
    ['feeds', 'articles', 'readMarks', 'feedRemovals'],
    'readwrite',
  )
  await Promise.all([
    ...feeds.map((feed) => tx.objectStore('feeds').put(feed)),
    ...articles.map((article) => tx.objectStore('articles').put(article)),
    ...removedArticleIds.map((id) => tx.objectStore('articles').delete(id)),
    ...readMarks.map((mark) => tx.objectStore('readMarks').put(mark)),
    ...feedRemovals.map((removal) =>
      tx.objectStore('feedRemovals').put(removal),
    ),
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
