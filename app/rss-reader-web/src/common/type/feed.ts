/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as t from 'io-ts'

// The folder a feed is in, none (`id` null) once taken out, and when it was
// put there: the later placement wins in sync (`src/sync/snapshot.ts`)
export const FeedFolderCodec = t.type({
  id: t.union([t.string, t.null]),
  at: t.number,
})
export type FeedFolder = t.TypeOf<typeof FeedFolderCodec>

// A feed the user follows
const FeedFieldsCodec = t.type({
  // The address of the feed itself, its key
  url: t.string,
  title: t.string,
  siteUrl: t.union([t.string, t.null]),
  addedAt: t.number,
  // When it was last read from the web, none before the first time
  lastFetchedAt: t.union([t.number, t.null]),
  // Why the last read failed, none when it worked
  error: t.union([t.string, t.null]),
})
export const FeedCodec = t.intersection([
  FeedFieldsCodec,
  // Folders came later: a feed stored before is in none
  t.partial({ folder: FeedFolderCodec }),
])
export type Feed = t.TypeOf<typeof FeedCodec>

// The folder of a feed, if any. A folder removed on another device may still
// be named here until the placement of the feed syncs: the views take a
// feed whose folder is not there as in none (`folderOfFeed`)
export const folderIdOf = (feed: Feed): string | null => feed.folder?.id ?? null

// A folder of feeds, one level as in NetNewsWire: a feed is in one folder or
// in none
export const FolderCodec = t.type({
  // Made at random when the folder is made, never changed
  id: t.string,
  name: t.string,
  // When it was made or last renamed: the later name wins in sync
  at: t.number,
})
export type Folder = t.TypeOf<typeof FolderCodec>

// One item of a feed. Its content came later: an article stored before has
// none (`articleContent`)
const ArticleFieldsCodec = t.type({
  // The feed and the item within it (`articleIdOf`)
  id: t.string,
  feedUrl: t.string,
  title: t.string,
  link: t.union([t.string, t.null]),
  summary: t.string,
  published: t.union([t.number, t.null]),
  // When it was first seen: the order of an item with no date
  fetchedAt: t.number,
  read: t.boolean,
})
export const ArticleCodec = t.intersection([
  ArticleFieldsCodec,
  // The whole text the feed gives, as untrusted HTML (`sanitizeHtml`)
  t.partial({ content: t.string }),
])
export type Article = t.TypeOf<typeof ArticleCodec>

// The content of an article, empty when the feed gave none
export const articleContent = (article: Article): string =>
  article.content ?? ''

export const articleIdOf = (feedUrl: string, guid: string): string =>
  `${feedUrl}\n${guid}`

// When an article was published, else when it was first seen
export const articleTime = (article: Article): number =>
  article.published ?? article.fetchedAt
