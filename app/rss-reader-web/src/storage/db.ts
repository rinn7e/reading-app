/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import { type DBSchema, type IDBPDatabase, deleteDB, openDB } from 'idb'
import * as t from 'io-ts'

import {
  type Article,
  ArticleCodec,
  type Feed,
  FeedCodec,
  type Folder,
  FolderCodec,
} from '../common/type/feed'
import {
  type FeedRemoval,
  type FolderRemoval,
  type ReadMark,
} from '../sync/snapshot'
import { CURRENT_SCHEMA_VERSION } from './schema'

// The feeds and their articles, kept on this device in IndexedDB. Records
// read back are decoded: one that cannot be read (from an older build, or
// broken) is skipped instead of breaking the page. For sync it also keeps
// when each article was marked read or unread, and when each feed was
// removed, and the folders of feeds and when each was removed
// (`src/sync/snapshot.ts`)

interface ReaderDb extends DBSchema {
  feeds: { key: string; value: Feed }
  articles: { key: string; value: Article; indexes: { feedUrl: string } }
  readMarks: { key: string; value: ReadMark }
  feedRemovals: { key: string; value: FeedRemoval }
  folders: { key: string; value: Folder }
  folderRemovals: { key: string; value: FolderRemoval }
}

const ReadMarkCodec = t.type({ id: t.string, read: t.boolean, at: t.number })
const FeedRemovalCodec = t.type({ url: t.string, at: t.number })
const FolderRemovalCodec = t.type({ id: t.string, at: t.number })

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

// The database was deleted (`clearDatabase`, here or in another tab), or a
// newer release needs it: this page opens it no more, so a save or sync on
// its way does not make it again before the page reloads
let closed = false

const db = (): Promise<IDBPDatabase<ReaderDb>> => {
  if (closed) {
    return Promise.reject(
      new Error(
        'This page no longer reaches the data of this device: reload it',
      ),
    )
  }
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
      // Format 4: the folders of feeds, and when each was removed, for sync
      if (oldVersion < 4) {
        database.createObjectStore('folders', { keyPath: 'id' })
        database.createObjectStore('folderRemovals', { keyPath: 'id' })
      }
    },
    // A newer release opened it at a newer version, or another tab deletes
    // it (Log out, Delete account): let it, and stop using it here
    blocking() {
      void opened?.then((database) => database.close())
      opened = null
      closed = true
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
  folders: Folder[]
  folderRemovals: FolderRemoval[]
}

export const loadAll = async (): Promise<Stored> => {
  const database = await db()
  const [feeds, articles, readMarks, feedRemovals, folders, folderRemovals] =
    await Promise.all([
      database.getAll('feeds'),
      database.getAll('articles'),
      database.getAll('readMarks'),
      database.getAll('feedRemovals'),
      database.getAll('folders'),
      database.getAll('folderRemovals'),
    ])
  return {
    feeds: decodeAll(FeedCodec, feeds),
    articles: decodeAll(ArticleCodec, articles),
    readMarks: decodeAll(ReadMarkCodec, readMarks),
    feedRemovals: decodeAll(FeedRemovalCodec, feedRemovals),
    folders: decodeAll(FolderCodec, folders),
    folderRemovals: decodeAll(FolderRemovalCodec, folderRemovals),
  }
}

// Writes feeds, articles, read marks, folders and removals, and removes
// feeds with their articles, articles and folders, in one transaction. With
// `clear`, everything kept is cleared first, in the same transaction (the
// requests of a transaction run in order), so a replace never leaves the
// device half cleared
export const saveChanges = async ({
  feeds = [],
  articles = [],
  removedArticleIds = [],
  removedFeedUrls = [],
  readMarks = [],
  feedRemovals = [],
  folders = [],
  removedFolderIds = [],
  folderRemovals = [],
  clear = false,
}: {
  feeds?: Feed[]
  articles?: Article[]
  removedArticleIds?: string[]
  removedFeedUrls?: string[]
  readMarks?: ReadMark[]
  feedRemovals?: FeedRemoval[]
  folders?: Folder[]
  removedFolderIds?: string[]
  folderRemovals?: FolderRemoval[]
  clear?: boolean
}): Promise<void> => {
  const database = await db()
  const stores = [
    'feeds',
    'articles',
    'readMarks',
    'feedRemovals',
    'folders',
    'folderRemovals',
  ] as const
  const tx = database.transaction(stores, 'readwrite')
  await Promise.all([
    ...(clear ? stores.map((store) => tx.objectStore(store).clear()) : []),
    ...feeds.map((feed) => tx.objectStore('feeds').put(feed)),
    ...articles.map((article) => tx.objectStore('articles').put(article)),
    ...removedArticleIds.map((id) => tx.objectStore('articles').delete(id)),
    ...removedFeedUrls.map(async (url) => {
      const ids = await tx
        .objectStore('articles')
        .index('feedUrl')
        .getAllKeys(url)
      await Promise.all([
        tx.objectStore('feeds').delete(url),
        ...ids.map((id) => tx.objectStore('articles').delete(id)),
      ])
    }),
    ...readMarks.map((mark) => tx.objectStore('readMarks').put(mark)),
    ...feedRemovals.map((removal) =>
      tx.objectStore('feedRemovals').put(removal),
    ),
    ...folders.map((folder) => tx.objectStore('folders').put(folder)),
    ...removedFolderIds.map((id) => tx.objectStore('folders').delete(id)),
    ...folderRemovals.map((removal) =>
      tx.objectStore('folderRemovals').put(removal),
    ),
    tx.done,
  ])
}

// Removes a feed and all of its articles
export const removeFeed = (url: string): Promise<void> =>
  saveChanges({ removedFeedUrls: [url] })

// Deletes the database, for Log out and Delete account: closed here first,
// and in the other tabs, which are told by `blocking`, stop using it and ask
// to be reloaded
export const clearDatabase = async (): Promise<void> => {
  closed = true
  const open = opened
  opened = null
  const database = open === null ? null : await open.catch(() => null)
  database?.close()
  try {
    await deleteDB(DB_NAME)
  } catch (error) {
    // Not deleted: the page keeps using it, and the clearing can be tried
    // again
    closed = false
    throw error
  }
}
