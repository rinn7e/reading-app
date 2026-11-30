/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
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
import { CURRENT_SCHEMA_VERSION } from './schema'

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

// Fired on the window when a newer release, open in another tab, needs the
// database: this page closes it and asks to be reloaded
export const PAGE_OUTDATED_EVENT = 'rss-reader:page-outdated'

declare global {
  interface WindowEventMap {
    [PAGE_OUTDATED_EVENT]: Event
  }
}

let opened: Promise<IDBPDatabase<ReaderDb>> | null = null

const db = (): Promise<IDBPDatabase<ReaderDb>> => {
  // At the data format (`CURRENT_SCHEMA_VERSION`): one block per format that
  // changed the database, run in order; a format that changed only
  // localStorage has none
  opened ??= openDB<ReaderDb>(DB_NAME, CURRENT_SCHEMA_VERSION, {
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
    // A newer release opened it at a newer version: let it upgrade, and
    // stop using it here
    blocking() {
      void opened?.then((database) => database.close())
      opened = null
      window.dispatchEvent(new Event(PAGE_OUTDATED_EVENT))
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
// one transaction. With `clear`, everything kept is cleared first, in the
// same transaction (the requests of a transaction run in order), so a
// replace never leaves the device half cleared
export const saveChanges = async ({
  feeds = [],
  articles = [],
  removedArticleIds = [],
  readMarks = [],
  feedRemovals = [],
  clear = false,
}: {
  feeds?: Feed[]
  articles?: Article[]
  removedArticleIds?: string[]
  readMarks?: ReadMark[]
  feedRemovals?: FeedRemoval[]
  clear?: boolean
}): Promise<void> => {
  const database = await db()
  const tx = database.transaction(
    ['feeds', 'articles', 'readMarks', 'feedRemovals'],
    'readwrite',
  )
  const stores = ['feeds', 'articles', 'readMarks', 'feedRemovals'] as const
  await Promise.all([
    ...(clear ? stores.map((store) => tx.objectStore(store).clear()) : []),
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
