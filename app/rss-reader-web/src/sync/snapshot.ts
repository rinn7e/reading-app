/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'

import { type Feed, type FeedFolder, type Folder } from '../common/type/feed'

// What devices share when they sync: the feeds followed (and the ones
// removed, so a removal reaches the other devices instead of coming back
// from them) and which articles were read. Articles themselves are not
// shared: each device reads the feeds from the web. Two snapshots merge
// with no conflict to settle: for a feed the later of its adding and its
// removal wins, for an article the later of its marks, for a folder the
// later of its naming and its removal, and for the folder of a feed the
// later placement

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

// When a folder was removed on this device
export interface FolderRemoval {
  id: string
  at: number
}

const FeedEntryCodec = t.type({
  title: t.string,
  siteUrl: t.union([t.string, t.null]),
  addedAt: t.number,
  removedAt: t.union([t.number, t.null]),
  // The folder it is in (none: `null`), and when it was put there (0: never
  // placed, a box from before format 3)
  folder: t.union([t.string, t.null]),
  folderAt: t.number,
})
type FeedEntry = t.TypeOf<typeof FeedEntryCodec>

// The name and picture of the reader, and when they were chosen (0: the
// random ones of a first visit, never chosen)
const ProfileEntryCodec = t.type({
  name: t.string,
  seed: t.number,
  at: t.number,
})
export type ProfileEntry = t.TypeOf<typeof ProfileEntryCodec>

// A folder by its id: its name, when it was made or last renamed, and when it
// was removed
const FolderEntryCodec = t.type({
  name: t.string,
  at: t.number,
  removedAt: t.union([t.number, t.null]),
})
type FolderEntry = t.TypeOf<typeof FolderEntryCodec>

export const SnapshotCodec = t.type({
  v: t.literal(3),
  feeds: t.record(t.string, FeedEntryCodec),
  // An article by its id: read (1) or unread (0), and when
  read: t.record(
    t.string,
    t.tuple([t.union([t.literal(0), t.literal(1)]), t.number]),
  ),
  // None in a box from before format 2, until a device of format 2 syncs
  profile: t.union([ProfileEntryCodec, t.null]),
  // None in a box from before format 3
  folders: t.record(t.string, FolderEntryCodec),
})
export type Snapshot = t.TypeOf<typeof SnapshotCodec>

export const EMPTY_SNAPSHOT: Snapshot = {
  v: 3,
  feeds: {},
  read: {},
  profile: null,
  folders: {},
}

// The format of the snapshot, its `v`. Devices on different releases share
// one box, so a box says its format: a device reads an older one through
// `SNAPSHOT_STEPS`, and stops syncing on a newer one rather than write its
// older format over it. Bump it with each step, and `v` of `SnapshotCodec`
// with it; never edit a step that has shipped (`doc/storage-migration.md`)
export const SNAPSHOT_VERSION = 3

// One step of the format of the snapshot, from `to - 1` to `to`, on the
// parsed JSON
export interface SnapshotStep {
  to: number
  migrate: (snapshot: Record<string, unknown>) => Record<string, unknown>
}

// A box of format 2 as format 3: no folders, every feed in none, never
// placed. A feed entry it cannot read is left for the decoder to refuse
const withNoFolders = (
  snapshot: Record<string, unknown>,
): Record<string, unknown> => {
  const feeds = snapshot.feeds
  return {
    ...snapshot,
    folders: {},
    feeds:
      typeof feeds === 'object' && feeds !== null
        ? Object.fromEntries(
            Object.entries(feeds).map(([url, entry]) => [
              url,
              typeof entry === 'object' && entry !== null
                ? { ...entry, folder: null, folderAt: 0 }
                : entry,
            ]),
          )
        : feeds,
  }
}

// Every step, in order; the last goes to `SNAPSHOT_VERSION`
export const SNAPSHOT_STEPS: SnapshotStep[] = [
  // Format 2: the name and picture of the reader sync too
  { to: 2, migrate: (snapshot) => ({ ...snapshot, profile: null }) },
  // Format 3: the folders, and the folder of each feed (none yet)
  { to: 3, migrate: withNoFolders },
]

export type SnapshotRead =
  | { _tag: 'Read'; snapshot: Snapshot }
  // Written by a newer release, which this one cannot read
  | { _tag: 'Newer'; version: number }
  | { _tag: 'Broken' }

export const readSnapshot = (
  text: string,
  steps: SnapshotStep[] = SNAPSHOT_STEPS,
): SnapshotRead => {
  const target = steps[steps.length - 1]?.to ?? SNAPSHOT_VERSION
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { _tag: 'Broken' }
  }
  if (typeof raw !== 'object' || raw === null || !('v' in raw)) {
    return { _tag: 'Broken' }
  }
  const version = (raw as { v: unknown }).v
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    return { _tag: 'Broken' }
  }
  if (version > target) {
    return { _tag: 'Newer', version }
  }
  try {
    const migrated = steps
      .filter((step) => step.to > version)
      .reduce(
        (snapshot, step) => ({ ...step.migrate(snapshot), v: step.to }),
        raw as Record<string, unknown>,
      )
    const decoded = SnapshotCodec.decode(migrated)
    return isRight(decoded)
      ? { _tag: 'Read', snapshot: decoded.right }
      : { _tag: 'Broken' }
  } catch {
    return { _tag: 'Broken' }
  }
}

// Marks and removals are forgotten after a while, so the snapshot does not
// grow for ever: a device away longer than this may bring back a feed
// removed meanwhile, or show an article as unread
export const KEEP_MARKS_MS = 180 * 24 * 60 * 60 * 1000
export const KEEP_REMOVALS_MS = 365 * 24 * 60 * 60 * 1000

// Whether a feed is followed: added after it was last removed
export const isFollowed = (
  entry: Pick<FeedEntry, 'addedAt' | 'removedAt'>,
): boolean => entry.removedAt === null || entry.addedAt > entry.removedAt

// Whether a folder is there: named after it was last removed
const isKept = (entry: FolderEntry): boolean =>
  entry.removedAt === null || entry.at > entry.removedAt

// The folders of this device, and the ones removed here
export interface FolderState {
  folders: Folder[]
  removals: FolderRemoval[]
}

const NO_FOLDERS: FolderState = { folders: [], removals: [] }

// The snapshot of this device
export const snapshotOf = (
  feeds: Feed[],
  removals: FeedRemoval[],
  marks: ReadMark[],
  profile: ProfileEntry | null = null,
  folderState: FolderState = NO_FOLDERS,
): Snapshot => {
  const entries: Record<string, FeedEntry> = {}
  for (const removal of removals) {
    entries[removal.url] = {
      title: '',
      siteUrl: null,
      addedAt: 0,
      removedAt: removal.at,
      folder: null,
      folderAt: 0,
    }
  }
  for (const feed of feeds) {
    entries[feed.url] = {
      title: feed.title,
      siteUrl: feed.siteUrl,
      addedAt: feed.addedAt,
      removedAt: entries[feed.url]?.removedAt ?? null,
      folder: feed.folder?.id ?? null,
      folderAt: feed.folder?.at ?? 0,
    }
  }
  const read: Snapshot['read'] = {}
  for (const mark of marks) {
    read[mark.id] = [mark.read ? 1 : 0, mark.at]
  }
  const folders: Snapshot['folders'] = {}
  for (const removal of folderState.removals) {
    folders[removal.id] = { name: '', at: 0, removedAt: removal.at }
  }
  for (const folder of folderState.folders) {
    folders[folder.id] = {
      name: folder.name,
      at: folder.at,
      removedAt: folders[folder.id]?.removedAt ?? null,
    }
  }
  return { v: 3, feeds: entries, read, profile, folders }
}

// The profile chosen last; on a tie (two random ones, never chosen) the
// same one whichever device merges, so every device ends with one name
const laterProfile = (
  a: ProfileEntry | null,
  b: ProfileEntry | null,
): ProfileEntry | null => {
  if (a === null || b === null) {
    return a ?? b
  }
  if (a.at !== b.at) {
    return a.at > b.at ? a : b
  }
  return `${a.name}\n${a.seed}` >= `${b.name}\n${b.seed}` ? a : b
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
    // The later placement; on a tie the same one whichever device merges
    const placed =
      x === undefined
        ? y
        : y === undefined
          ? x
          : y.folderAt !== x.folderAt
            ? y.folderAt > x.folderAt
              ? y
              : x
            : (y.folder ?? '') > (x.folder ?? '')
              ? y
              : x
    const removedAt = later(x?.removedAt ?? null, y?.removedAt ?? null)
    const addedAt = Math.max(x?.addedAt ?? 0, y?.addedAt ?? 0)
    // A placement counts while the feed is followed and was made after it
    // was last removed. A removed feed forgets it, so followed again it
    // starts in no folder; a later adding on another device keeps it
    const current =
      placed !== undefined &&
      isFollowed({ addedAt, removedAt }) &&
      (removedAt === null || placed.folderAt > removedAt)
    const entry: FeedEntry = {
      ...newer,
      addedAt,
      removedAt,
      folder: current ? placed.folder : null,
      folderAt: current ? placed.folderAt : 0,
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
  const folders: Snapshot['folders'] = {}
  for (const id of new Set([
    ...Object.keys(a.folders),
    ...Object.keys(b.folders),
  ])) {
    const x = a.folders[id]
    const y = b.folders[id]
    // The later name; on a tie the same one whichever device merges
    const named =
      x === undefined
        ? y
        : y === undefined
          ? x
          : y.at !== x.at
            ? y.at > x.at
              ? y
              : x
            : y.name > x.name
              ? y
              : x
    if (named === undefined) {
      continue
    }
    const entry: FolderEntry = {
      name: named.name,
      at: Math.max(x?.at ?? 0, y?.at ?? 0),
      removedAt: later(x?.removedAt ?? null, y?.removedAt ?? null),
    }
    const forgotten =
      !isKept(entry) &&
      entry.removedAt !== null &&
      entry.removedAt < now - KEEP_REMOVALS_MS
    if (!forgotten) {
      folders[id] = entry
    }
  }
  return {
    v: 3,
    feeds,
    read,
    profile: laterProfile(a.profile, b.profile),
    folders,
  }
}

// The same snapshot, whatever the order of its keys: whether a merge
// changed anything worth sending
export const sameSnapshot = (a: Snapshot, b: Snapshot): boolean =>
  canonical(a) === canonical(b)

const sortedObject = <A>(record: Record<string, A>): [string, A][] =>
  Object.entries(record).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))

const canonical = (snapshot: Snapshot): string =>
  JSON.stringify([
    sortedObject(snapshot.feeds),
    sortedObject(snapshot.read),
    snapshot.profile,
    sortedObject(snapshot.folders),
  ])

// What a merged snapshot means for this device
export interface SnapshotChanges {
  // Feeds to follow here, not read from the web yet
  added: Feed[]
  // Feeds followed here that were removed elsewhere, with when
  removed: FeedRemoval[]
  // Every removal to keep, and every mark
  removals: FeedRemoval[]
  marks: ReadMark[]
  // The folder of each feed followed here, by its address
  placements: Record<string, FeedFolder>
  // Every folder there is, and every removal of one to keep
  folders: FolderState
}

export const changesOf = (
  snapshot: Snapshot,
  feeds: Feed[],
): SnapshotChanges => {
  const followed = new Set(feeds.map((feed) => feed.url))
  const added: Feed[] = []
  const removed: FeedRemoval[] = []
  const removals: FeedRemoval[] = []
  const placements: Record<string, FeedFolder> = {}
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
          ...placementOf(entry),
        })
      } else {
        placements[url] = { id: entry.folder, at: entry.folderAt }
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
  const folders: FolderState = { folders: [], removals: [] }
  for (const [id, entry] of Object.entries(snapshot.folders)) {
    if (isKept(entry)) {
      folders.folders.push({ id, name: entry.name, at: entry.at })
    } else if (entry.removedAt !== null) {
      folders.removals.push({ id, at: entry.removedAt })
    }
  }
  return { added, removed, removals, marks, placements, folders }
}

// The folder of a feed new here, left out when it was never placed (a feed
// stored before folders has none either)
const placementOf = (entry: FeedEntry): Pick<Feed, 'folder'> =>
  entry.folderAt === 0 && entry.folder === null
    ? {}
    : { folder: { id: entry.folder, at: entry.folderAt } }
