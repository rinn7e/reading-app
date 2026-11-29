/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { describe, expect, it } from 'vitest'

import { type Feed } from '../src/common/type/feed'
import {
  EMPTY_SNAPSHOT,
  KEEP_MARKS_MS,
  changesOf,
  decodeSnapshot,
  mergeSnapshots,
  sameSnapshot,
  snapshotOf,
} from '../src/sync/snapshot'

const feed = (url: string, addedAt: number): Feed => ({
  url,
  title: url.toUpperCase(),
  siteUrl: null,
  addedAt,
  lastFetchedAt: 0,
  error: null,
})

const NOW = 1_000_000_000_000
// A time just before now
const at = (n: number) => NOW - 1000 + n

describe('merging the snapshots of two devices', () => {
  it('follows the feeds of both, and the later of an adding and a removal', () => {
    const phone = snapshotOf([feed('a', at(10)), feed('b', at(10))], [], [])
    const laptop = snapshotOf(
      [feed('c', at(20))],
      [{ url: 'b', at: at(30) }],
      [],
    )
    const merged = mergeSnapshots(phone, laptop, NOW)
    const changes = changesOf(merged, [feed('a', at(10)), feed('b', at(10))])
    expect(changes.added.map((f) => f.url)).toEqual(['c'])
    expect(changes.removed).toEqual([{ url: 'b', at: at(30) }])
    // Added again after the removal: followed again
    const back = mergeSnapshots(
      merged,
      snapshotOf([feed('b', at(40))], [], []),
      NOW,
    )
    expect(
      changesOf(back, [])
        .added.map((f) => f.url)
        .sort(),
    ).toEqual(['a', 'b', 'c'])
  })

  it('keeps the later mark of an article, and forgets old ones', () => {
    const a = snapshotOf(
      [],
      [],
      [
        { id: 'x', read: true, at: NOW - 10 },
        { id: 'old', read: true, at: NOW - KEEP_MARKS_MS - 1 },
      ],
    )
    const b = snapshotOf([], [], [{ id: 'x', read: false, at: NOW - 5 }])
    const merged = mergeSnapshots(a, b, NOW)
    expect(merged.read).toEqual({ x: [0, NOW - 5] })
    expect(changesOf(merged, []).marks).toEqual([
      { id: 'x', read: false, at: NOW - 5 },
    ])
  })

  it('is the same whichever device merges, and reads back as written', () => {
    const a = snapshotOf(
      [feed('a', at(1))],
      [],
      [{ id: 'x', read: true, at: NOW }],
    )
    const b = snapshotOf([feed('b', at(2))], [{ url: 'a', at: at(3) }], [])
    expect(
      sameSnapshot(mergeSnapshots(a, b, NOW), mergeSnapshots(b, a, NOW)),
    ).toBe(true)
    expect(sameSnapshot(mergeSnapshots(a, EMPTY_SNAPSHOT, NOW), a)).toBe(true)
    expect(decodeSnapshot(JSON.stringify(a))).toEqual(a)
    expect(decodeSnapshot('{"v":2}')).toBeNull()
  })
})
