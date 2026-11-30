/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'

import { type Feed } from '../common/type/feed'

// What devices share when they sync: the feeds followed (and the ones
// removed, so a removal reaches the other devices instead of coming back
// from them) and which articles were read. Articles themselves are not
// shared: each device reads the feeds from the web. Two snapshots merge
// with no conflict to settle: for a feed the later of its adding and its
// removal wins, for an article the later of its marks

// When an article was marked read or unread, and which
export interface ReadMark {
  id: string
  read: boolean
  at: number
}

// When a feed was removed on this device
export interface FeedRemoval {
  url: string
  at: number
}

const FeedEntryCodec = t.type({
  title: t.string,
  siteUrl: t.union([t.string, t.null]),
  addedAt: t.number,
  removedAt: t.union([t.number, t.null]),
})
type FeedEntry = t.TypeOf<typeof FeedEntryCodec>

export const SnapshotCodec = t.type({
  v: t.literal(1),
  feeds: t.record(t.string, FeedEntryCodec),
  // An article by its id: read (1) or unread (0), and when
  read: t.record(
    t.string,
    t.tuple([t.union([t.literal(0), t.literal(1)]), t.number]),
  ),
})
export type Snapshot = t.TypeOf<typeof SnapshotCodec>

export const EMPTY_SNAPSHOT: Snapshot = { v: 1, feeds: {}, read: {} }

export const decodeSnapshot = (text: string): Snapshot | null => {
  try {
    const decoded = SnapshotCodec.decode(JSON.parse(text))
    return isRight(decoded) ? decoded.right : null
  } catch {
    return null
  }
}

// Marks and removals are forgotten after a while, so the snapshot does not
// grow for ever: a device away longer than this may bring back a feed
// removed meanwhile, or show an article as unread
export const KEEP_MARKS_MS = 180 * 24 * 60 * 60 * 1000
export const KEEP_REMOVALS_MS = 365 * 24 * 60 * 60 * 1000

// Whether a feed is followed: added after it was last removed
export const isFollowed = (entry: FeedEntry): boolean =>
  entry.removedAt === null || entry.addedAt > entry.removedAt

// The snapshot of this device
export const snapshotOf = (
  feeds: Feed[],
  removals: FeedRemoval[],
  marks: ReadMark[],
): Snapshot => {
  const entries: Record<string, FeedEntry> = {}
  for (const removal of removals) {
    entries[removal.url] = {
      title: '',
      siteUrl: null,
      addedAt: 0,
      removedAt: removal.at,
    }
  }
  for (const feed of feeds) {
    entries[feed.url] = {
      title: feed.title,
      siteUrl: feed.siteUrl,
      addedAt: feed.addedAt,
      removedAt: entries[feed.url]?.removedAt ?? null,
    }
  }
  const read: Snapshot['read'] = {}
  for (const mark of marks) {
    read[mark.id] = [mark.read ? 1 : 0, mark.at]
  }
  return { v: 1, feeds: entries, read }
}

const later = (a: number | null, b: number | null): number | null =>
  a === null ? b : b === null ? a : Math.max(a, b)

// Two snapshots as one, without what is too old to keep. The first wins a
// tie, so merging is the same whichever device does it once both agree
export const mergeSnapshots = (
  a: Snapshot,
  b: Snapshot,
  now: number,
): Snapshot => {
  const feeds: Record<string, FeedEntry> = {}
  for (const url of new Set([
    ...Object.keys(a.feeds),
    ...Object.keys(b.feeds),
  ])) {
    const x = a.feeds[url]
    const y = b.feeds[url]
    const newer =
      x === undefined ? y : y === undefined ? x : y.addedAt > x.addedAt ? y : x
    if (newer === undefined) {
      continue
    }
    const entry: FeedEntry = {
      ...newer,
      addedAt: Math.max(x?.addedAt ?? 0, y?.addedAt ?? 0),
      removedAt: later(x?.removedAt ?? null, y?.removedAt ?? null),
    }
    const forgotten =
      !isFollowed(entry) &&
      entry.removedAt !== null &&
      entry.removedAt < now - KEEP_REMOVALS_MS
    if (!forgotten) {
      feeds[url] = entry
    }
  }
  const read: Snapshot['read'] = {}
  for (const id of new Set([...Object.keys(a.read), ...Object.keys(b.read)])) {
    const x = a.read[id]
    const y = b.read[id]
    const newer =
      x === undefined ? y : y === undefined ? x : y[1] > x[1] ? y : x
    if (newer !== undefined && newer[1] >= now - KEEP_MARKS_MS) {
      read[id] = newer
    }
  }
  return { v: 1, feeds, read }
}

// The same snapshot, whatever the order of its keys: whether a merge
// changed anything worth sending
export const sameSnapshot = (a: Snapshot, b: Snapshot): boolean =>
  canonical(a) === canonical(b)

const sortedObject = <A>(record: Record<string, A>): [string, A][] =>
  Object.entries(record).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))

const canonical = (snapshot: Snapshot): string =>
  JSON.stringify([sortedObject(snapshot.feeds), sortedObject(snapshot.read)])

// What a merged snapshot means for this device
export interface SnapshotChanges {
  // Feeds to follow here, not read from the web yet
  added: Feed[]
  // Feeds followed here that were removed elsewhere, with when
  removed: FeedRemoval[]
  // Every removal to keep, and every mark
  removals: FeedRemoval[]
  marks: ReadMark[]
}

export const changesOf = (
  snapshot: Snapshot,
  feeds: Feed[],
): SnapshotChanges => {
  const followed = new Set(feeds.map((feed) => feed.url))
  const added: Feed[] = []
  const removed: FeedRemoval[] = []
  const removals: FeedRemoval[] = []
  for (const [url, entry] of Object.entries(snapshot.feeds)) {
    if (isFollowed(entry)) {
      if (!followed.has(url)) {
        added.push({
          url,
          title: entry.title === '' ? url : entry.title,
          siteUrl: entry.siteUrl,
          addedAt: entry.addedAt,
          lastFetchedAt: null,
          error: null,
        })
      }
    } else if (entry.removedAt !== null) {
      removals.push({ url, at: entry.removedAt })
      if (followed.has(url)) {
        removed.push({ url, at: entry.removedAt })
      }
    }
  }
  const marks = Object.entries(snapshot.read).map(
    ([id, [read, at]]): ReadMark => ({ id, read: read === 1, at }),
  )
  return { added, removed, removals, marks }
}
