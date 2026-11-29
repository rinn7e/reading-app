/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import * as t from 'io-ts'

// A feed the user follows
export const FeedCodec = t.type({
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
export type Feed = t.TypeOf<typeof FeedCodec>

// One item of a feed
export const ArticleCodec = t.type({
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
export type Article = t.TypeOf<typeof ArticleCodec>

export const articleIdOf = (feedUrl: string, guid: string): string =>
  `${feedUrl}\n${guid}`

// When an article was published, else when it was first seen
export const articleTime = (article: Article): number =>
  article.published ?? article.fetchedAt
