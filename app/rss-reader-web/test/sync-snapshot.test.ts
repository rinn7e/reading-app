/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as t from 'io-ts'
import { READING_DEFAULTS } from 'reader-ui/reading/reading'
import {
  EMPTY_SETTINGS_BOX,
  EMPTY_SETTINGS_SYNC,
  type SettingsBox,
  applySettingsBox,
  newSettingsOf,
  settingsBoxOf,
} from 'reader-ui/sync/settings'
import { readSnapshotOf } from 'reader-ui/sync/snapshot'
import { describe, expect, it } from 'vitest'

import { type Feed, type Folder } from '../src/common/type/feed'
import {
  EMPTY_SNAPSHOT,
  KEEP_MARKS_MS,
  SNAPSHOT_STEPS,
  changesOf,
  isFollowed,
  mergeSnapshots,
  readSnapshot,
  sameSnapshot,
  snapshotOf,
} from '../src/sync/snapshot'
import format3 from './fixture/sync-snapshot-format-3.json'
import format4 from './fixture/sync-snapshot-format-4.json'

const COMPUTER_SETTINGS = newSettingsOf('computer', READING_DEFAULTS)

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
    expect(readSnapshot(JSON.stringify(a))).toEqual({
      _tag: 'Read',
      snapshot: a,
    })
  })
})

describe('the format of a synced snapshot', () => {
  const v1 = { v: 1, feeds: {}, read: { x: [1, 5] } }

  it('reads a box of a newer format as newer, so it is never overwritten', () => {
    expect(readSnapshot('{"v":6,"feeds":{}}')).toEqual({
      _tag: 'Newer',
      version: 6,
    })
  })

  it('reads a box with no format, or not JSON, as broken', () => {
    expect(readSnapshot('{"feeds":{}}')).toEqual({ _tag: 'Broken' })
    expect(readSnapshot('not json')).toEqual({ _tag: 'Broken' })
    expect(readSnapshot('{"v":1,"feeds":3}')).toEqual({ _tag: 'Broken' })
  })

  it('brings an older box through every step after its format', () => {
    // A made-up format 2 and 3: format 2 adds a list, format 3 renames it
    const steps = [
      { to: 2, migrate: (s: Record<string, unknown>) => ({ ...s, tags: [] }) },
      {
        to: 3,
        migrate: ({ tags, ...rest }: Record<string, unknown>) => ({
          ...rest,
          labels: tags,
        }),
      },
    ]
    const seen: unknown[] = []
    const spy = steps.map((step) => ({
      to: step.to,
      migrate: (s: Record<string, unknown>) => {
        seen.push(s['v'])
        return step.migrate(s)
      },
    }))
    // The codec reads format 1 only, so the result is broken here; what
    // matters is that both steps ran in order, from the stored format
    readSnapshot(JSON.stringify(v1), spy)
    expect(seen).toEqual([1, 2])
    expect(readSnapshot(JSON.stringify({ ...v1, v: 3 }), spy)).not.toEqual({
      _tag: 'Newer',
      version: 3,
    })
    expect(readSnapshot(JSON.stringify({ ...v1, v: 4 }), spy)).toEqual({
      _tag: 'Newer',
      version: 4,
    })
  })
})

describe('the profile in a synced snapshot', () => {
  const work = { name: 'Work', seed: 9, at: 50 }
  const random = { name: 'Quiet Owl', seed: 3, at: 0 }
  const withProfile = (profile: typeof work | null) =>
    snapshotOf([], [], [], profile)

  it('is the one chosen last, whichever device merges', () => {
    const later = { name: 'Personal', seed: 1, at: 60 }
    expect(
      mergeSnapshots(withProfile(work), withProfile(later), NOW).profile,
    ).toEqual(later)
    expect(
      mergeSnapshots(withProfile(later), withProfile(work), NOW).profile,
    ).toEqual(later)
  })

  it('never takes a random name over a chosen one', () => {
    expect(
      mergeSnapshots(withProfile(random), withProfile(work), NOW).profile,
    ).toEqual(work)
  })

  it('settles two random names on the same one on every device', () => {
    const other = { name: 'Swift Raven', seed: 7, at: 0 }
    expect(
      mergeSnapshots(withProfile(random), withProfile(other), NOW).profile,
    ).toEqual(
      mergeSnapshots(withProfile(other), withProfile(random), NOW).profile,
    )
  })

  it('comes as none from a box of format 1, until a device of format 2 syncs', () => {
    const read = readSnapshot('{"v":1,"feeds":{},"read":{}}')
    expect(read).toEqual({
      _tag: 'Read',
      snapshot: {
        v: 5,
        feeds: {},
        read: {},
        profile: null,
        folders: {},
        settings: EMPTY_SETTINGS_BOX,
      },
    })
    expect(
      mergeSnapshots(withProfile(work), EMPTY_SNAPSHOT, NOW).profile,
    ).toEqual(work)
  })
})

describe('the folders in a synced snapshot', () => {
  const news: Folder = { id: 'f-news', name: 'News', at: at(10) }
  const withFolders = (
    feeds: Feed[],
    folders: Folder[],
    removals: { id: string; at: number }[] = [],
  ) => snapshotOf(feeds, [], [], null, { folders, removals })
  const placed = (f: Feed, id: string | null, when: number): Feed => ({
    ...f,
    folder: { id, at: when },
  })

  it('come as none from a box of format 2, each feed in none', () => {
    // A box as a device of format 2 pushed it
    const v2 = {
      v: 2,
      feeds: {
        a: { title: 'A', siteUrl: null, addedAt: 5, removedAt: null },
      },
      read: { x: [1, 6] },
      profile: { name: 'Work', seed: 9, at: 7 },
    }
    const read = readSnapshot(JSON.stringify(v2))
    expect(read).toEqual({
      _tag: 'Read',
      snapshot: {
        v: 5,
        feeds: {
          a: {
            title: 'A',
            siteUrl: null,
            addedAt: 5,
            removedAt: null,
            folder: null,
            folderAt: 0,
          },
        },
        read: { x: [1, 6] },
        profile: { name: 'Work', seed: 9, at: 7 },
        folders: {},
        settings: EMPTY_SETTINGS_BOX,
      },
    })
    // A feed new here from that box is in no folder
    const snapshot = read._tag === 'Read' ? read.snapshot : EMPTY_SNAPSHOT
    expect(changesOf(snapshot, []).added).toEqual([
      {
        url: 'a',
        title: 'A',
        siteUrl: null,
        addedAt: 5,
        lastFetchedAt: null,
        error: null,
      },
    ])
  })

  it('take the later name of a folder, whichever device merges', () => {
    const renamed = { ...news, name: 'World news', at: at(20) }
    const a = withFolders([], [news])
    const b = withFolders([], [renamed])
    expect(changesOf(mergeSnapshots(a, b, NOW), []).folders.folders).toEqual([
      renamed,
    ])
    expect(
      sameSnapshot(mergeSnapshots(a, b, NOW), mergeSnapshots(b, a, NOW)),
    ).toBe(true)
  })

  it('keep a removal over an earlier name, and forget old removals', () => {
    const removed = withFolders([], [], [{ id: news.id, at: at(30) }])
    const merged = mergeSnapshots(withFolders([], [news]), removed, NOW)
    expect(changesOf(merged, []).folders).toEqual({
      folders: [],
      removals: [{ id: news.id, at: at(30) }],
    })
    // Renamed after the removal: there again
    const back = mergeSnapshots(
      merged,
      withFolders([], [{ ...news, at: at(40) }]),
      NOW,
    )
    expect(changesOf(back, []).folders.folders).toEqual([
      { ...news, at: at(40) },
    ])
    const old = withFolders([], [], [{ id: 'old', at: 1 }])
    expect(mergeSnapshots(old, EMPTY_SNAPSHOT, NOW).folders).toEqual({})
  })

  it('put each feed in the folder it was placed in last', () => {
    const phone = withFolders(
      [placed(feed('a', at(1)), news.id, at(10))],
      [news],
    )
    const laptop = withFolders([placed(feed('a', at(1)), null, at(20))], [news])
    for (const merged of [
      mergeSnapshots(phone, laptop, NOW),
      mergeSnapshots(laptop, phone, NOW),
    ]) {
      expect(changesOf(merged, [feed('a', at(1))]).placements).toEqual({
        a: { id: null, at: at(20) },
      })
    }
    // A feed new here comes in its folder
    expect(changesOf(phone, []).added[0]?.folder).toEqual({
      id: news.id,
      at: at(10),
    })
  })

  it('read back as written', () => {
    const snapshot = withFolders(
      [placed(feed('a', at(1)), news.id, at(10))],
      [news],
      [{ id: 'gone', at: at(5) }],
    )
    expect(readSnapshot(JSON.stringify(snapshot))).toEqual({
      _tag: 'Read',
      snapshot,
    })
  })
})

describe('the folder of a feed removed and followed again', () => {
  it('is none after a move made elsewhere before the removal was seen', () => {
    // Removed on the laptop, moved into News on the phone after that
    const removed = snapshotOf([], [{ url: 'a', at: at(10) }], [])
    const moved = snapshotOf(
      [{ ...feed('a', at(1)), folder: { id: 'f-news', at: at(20) } }],
      [],
      [],
    )
    const box = mergeSnapshots(removed, moved, NOW)
    expect(changesOf(box, []).removals).toEqual([{ url: 'a', at: at(10) }])
    // Followed again on the laptop, in no folder
    const again = snapshotOf(
      [feed('a', at(30))],
      [{ url: 'a', at: at(10) }],
      [],
    )
    for (const merged of [
      mergeSnapshots(again, box, NOW),
      mergeSnapshots(box, again, NOW),
    ]) {
      expect(changesOf(merged, [feed('a', at(30))]).placements['a']).toEqual({
        id: null,
        at: 0,
      })
    }
  })

  it('stays when another device follows the same feed later', () => {
    const laptop = snapshotOf(
      [{ ...feed('x', at(1)), folder: { id: 'f-news', at: at(2) } }],
      [],
      [],
    )
    // Added on the phone after the laptop placed it, never removed
    const phone = snapshotOf([feed('x', at(5))], [], [])
    for (const merged of [
      mergeSnapshots(laptop, phone, NOW),
      mergeSnapshots(phone, laptop, NOW),
    ]) {
      expect(changesOf(merged, [feed('x', at(1))]).placements['x']).toEqual({
        id: 'f-news',
        at: at(2),
      })
    }
  })

  it('is none, not the folder it was in before the removal', () => {
    const news: Folder = { id: 'f-news', name: 'News', at: at(1) }
    const filed: Feed = {
      ...feed('a', at(1)),
      folder: { id: news.id, at: at(2) },
    }
    // Synced in News, then removed: the box keeps the old placement
    const box = mergeSnapshots(
      snapshotOf([filed], [], [], null, { folders: [news], removals: [] }),
      snapshotOf([], [{ url: 'a', at: at(3) }], [], null, {
        folders: [news],
        removals: [],
      }),
      NOW,
    )
    // Followed again here, in no folder
    const again = snapshotOf(
      [feed('a', at(4))],
      [{ url: 'a', at: at(3) }],
      [],
      null,
      {
        folders: [news],
        removals: [],
      },
    )
    for (const merged of [
      mergeSnapshots(again, box, NOW),
      mergeSnapshots(box, again, NOW),
    ]) {
      expect(
        changesOf(merged, [feed('a', at(4))]).placements['a']?.id ?? null,
      ).toBeNull()
    }
  })
})

describe('the folder of a feed, over every order of changes on two devices', () => {
  type Change = { device: 0 | 1; kind: 'add' | 'remove' | 'move' }
  const KINDS = ['add', 'remove', 'move'] as const
  const sequences = (length: number): Change[][] =>
    length === 0
      ? [[]]
      : sequences(length - 1).flatMap((rest) =>
          ([0, 1] as const).flatMap((device) =>
            KINDS.map((kind) => [...rest, { device, kind }]),
          ),
        )

  // What a device keeps after its own changes, none synced yet: both follow
  // the feed from time 0, in no folder. A change a device cannot make (a move
  // of a feed it does not follow) is left out
  interface Device {
    feed: Feed | null
    removal: number | null
  }
  interface Played {
    devices: [Device, Device]
    made: { kind: Change['kind']; t: number }[]
  }
  const apply = (device: Device, kind: Change['kind'], t: number): Device => {
    switch (kind) {
      case 'add':
        return device.feed !== null ? device : { ...device, feed: feed('a', t) }
      case 'remove':
        return device.feed === null ? device : { feed: null, removal: t }
      case 'move':
        return device.feed === null
          ? device
          : {
              ...device,
              feed: { ...device.feed, folder: { id: `f${t}`, at: t } },
            }
    }
  }

  it('is the last move after the last removal, while the feed is followed', () => {
    for (const changes of [1, 2, 3, 4].flatMap(sequences)) {
      const start: Device = { feed: feed('a', at(0)), removal: null }
      // The devices after their changes, and the changes they really made
      const { devices, made } = changes.reduce<Played>(
        (state, change, index) => {
          const t = at(index + 1)
          const [a, b] = state.devices
          const before = change.device === 0 ? a : b
          const after = apply(before, change.kind, t)
          return after === before
            ? state
            : {
                devices: change.device === 0 ? [after, b] : [a, after],
                made: [...state.made, { kind: change.kind, t }],
              }
        },
        { devices: [start, start], made: [] },
      )
      const [one, two] = devices.map(({ feed: kept, removal }) =>
        snapshotOf(
          kept === null ? [] : [kept],
          removal === null ? [] : [{ url: 'a', at: removal }],
          [],
        ),
      )
      // The rule, from the changes the devices made
      const lastOf = (kind: Change['kind']) =>
        Math.max(0, ...made.filter((c) => c.kind === kind).map((c) => c.t))
      const removed = made.some((c) => c.kind === 'remove')
      const followed = !removed || lastOf('add') > lastOf('remove')
      const move = made
        .filter(
          (c) => c.kind === 'move' && (!removed || c.t > lastOf('remove')),
        )
        .at(-1)
      const expected =
        followed && move !== undefined
          ? { id: `f${move.t}`, at: move.t }
          : { id: null, at: 0 }
      for (const merged of [
        mergeSnapshots(one ?? EMPTY_SNAPSHOT, two ?? EMPTY_SNAPSHOT, NOW),
        mergeSnapshots(two ?? EMPTY_SNAPSHOT, one ?? EMPTY_SNAPSHOT, NOW),
      ]) {
        const entry = merged.feeds['a']
        // Inside the keep window, so a removal is never forgotten here
        expect(entry !== undefined && isFollowed(entry)).toBe(followed)
        expect(
          { id: entry?.folder ?? null, at: entry?.folderAt ?? 0 },
          JSON.stringify(changes),
        ).toEqual(expected)
      }
    }
  })
})

describe('the settings in a synced snapshot', () => {
  const laptop = { id: 'laptop-id', name: 'MacBook', kind: 'computer' as const }
  const phone = { id: 'phone-id', name: 'Phone', kind: 'phone' as const }
  const LAYOUT_HERE = {
    order: ['feeds', 'articles', 'content'],
    hidden: [],
    widths: { feeds: 16, articles: 22, content: 30 },
    locked: false,
  }
  const withSettings = (settings: SettingsBox) =>
    snapshotOf([], [], [], null, undefined, settings)

  it('come as none from a box of format 3, as a real release wrote it', () => {
    const read = readSnapshot(JSON.stringify(format3))
    expect(read._tag).toBe('Read')
    const snapshot = read._tag === 'Read' ? read.snapshot : EMPTY_SNAPSHOT
    // The rest of the box as it was
    expect(snapshot).toEqual({
      ...format3,
      v: 5,
      settings: EMPTY_SETTINGS_BOX,
    })
    // Merged with a device of format 4, its settings go in
    const merged = mergeSnapshots(
      snapshot,
      withSettings({
        account: { theme: ['cream', at(1)] },
        kinds: {},
        devices: {},
      }),
      NOW,
    )
    expect(merged.settings.account).toEqual({ theme: ['cream', at(1)] })
  })

  it('give the one reading value of a box of format 4, as a real release wrote it, to both kinds', () => {
    const read = readSnapshot(JSON.stringify(format4))
    expect(read._tag).toBe('Read')
    const snapshot = read._tag === 'Read' ? read.snapshot : EMPTY_SNAPSHOT
    const { account } = format4.settings
    expect(snapshot.settings).toEqual({
      account: { theme: account.theme, scheme: account.scheme },
      kinds: {
        computer: {
          'reading.fontSize': account['reading.fontSize'],
          'reading.lineHeight': account['reading.lineHeight'],
          'reading.font': account['reading.font'],
        },
        phone: {
          'reading.fontSize': account['reading.fontSize'],
          'reading.lineHeight': account['reading.lineHeight'],
          'reading.font': account['reading.font'],
        },
      },
      // Its devices had no kind: each sends its entry again once updated
      devices: {},
    })
    // A phone and a computer of the key keep the reading values they had
    for (const device of [laptop, phone]) {
      const applied = applySettingsBox(
        { ...EMPTY_SETTINGS_SYNC, device },
        COMPUTER_SETTINGS,
        snapshot.settings,
        READING_DEFAULTS,
      )
      expect(applied.settings.reading.fontSize).toBe(17)
      expect(applied.settings.reading.font).toBe('iowan')
      expect(applied.settings.theme.scheme).toBe('dark')
    }
  })

  it('stop a device of format 4 from pushing over the values of each kind', () => {
    // The release before reads format 4 at most, with its first three steps
    const before = {
      codec: t.unknown,
      version: 4,
      steps: SNAPSHOT_STEPS.slice(0, 3),
    }
    expect(readSnapshotOf(before, JSON.stringify(EMPTY_SNAPSHOT))).toEqual({
      _tag: 'Newer',
      version: 5,
    })
  })

  it('take the later change of each account setting and of each setting of a kind, whichever device merges', () => {
    const a = withSettings({
      account: { theme: ['cream', at(10)] },
      kinds: { computer: { 'reading.fontSize': [20, at(40)] } },
      devices: {},
    })
    const b = withSettings({
      account: { theme: ['gray', at(20)] },
      kinds: {
        computer: { 'reading.fontSize': [14, at(30)] },
        phone: { 'reading.fontSize': [17, at(50)] },
      },
      devices: {},
    })
    const merged = mergeSnapshots(a, b, NOW)
    expect(merged.settings.account).toEqual({ theme: ['gray', at(20)] })
    expect(merged.settings.kinds).toEqual({
      computer: { 'reading.fontSize': [20, at(40)] },
      phone: { 'reading.fontSize': [17, at(50)] },
    })
    expect(sameSnapshot(merged, mergeSnapshots(b, a, NOW))).toBe(true)
    expect(sameSnapshot(merged, a)).toBe(false)
  })

  it('keep the layout of each device, and what it keeps for itself', () => {
    const here = settingsBoxOf(
      { ...EMPTY_SETTINGS_SYNC, device: laptop, own: ['scheme'], at: at(5) },
      {
        ...COMPUTER_SETTINGS,
        theme: { ...COMPUTER_SETTINGS.theme, scheme: 'dark' },
      },
      LAYOUT_HERE,
      READING_DEFAULTS,
    )
    const there = settingsBoxOf(
      { ...EMPTY_SETTINGS_SYNC, device: phone, at: at(6) },
      COMPUTER_SETTINGS,
      null,
      READING_DEFAULTS,
    )
    const merged = mergeSnapshots(withSettings(here), withSettings(there), NOW)
    expect(merged.settings.devices[laptop.id]).toEqual({
      name: 'MacBook',
      kind: 'computer',
      at: at(5),
      layout: LAYOUT_HERE,
      own: { scheme: 'dark' },
    })
    // The phone sees the scheme of the account, not the one of the laptop
    const onPhone = applySettingsBox(
      { ...EMPTY_SETTINGS_SYNC, device: phone },
      COMPUTER_SETTINGS,
      merged.settings,
      READING_DEFAULTS,
    )
    expect(onPhone.settings.theme.scheme).toBe('auto')
    expect(Object.keys(onPhone.model.devices).sort()).toEqual([
      laptop.id,
      phone.id,
    ])
  })

  it('keep a setting a device keeps for itself, and give the account back', () => {
    const kept = {
      ...EMPTY_SETTINGS_SYNC,
      device: phone,
      own: ['scheme' as const],
    }
    const box = mergeSnapshots(
      withSettings({
        account: { scheme: ['dark', at(9)] },
        kinds: {},
        devices: {},
      }),
      EMPTY_SNAPSHOT,
      NOW,
    ).settings
    const shownLight = {
      ...COMPUTER_SETTINGS,
      theme: { ...COMPUTER_SETTINGS.theme, scheme: 'light' as const },
    }
    // Kept here: the account changes nothing
    expect(
      applySettingsBox(kept, shownLight, box, READING_DEFAULTS).settings.theme
        .scheme,
    ).toBe('light')
    // Not kept: the account value
    expect(
      applySettingsBox({ ...kept, own: [] }, shownLight, box, READING_DEFAULTS)
        .settings.theme.scheme,
    ).toBe('dark')
    // What it keeps goes in its entry, never in the account
    const sent = settingsBoxOf(
      { ...kept, account: box.account },
      shownLight,
      null,
      READING_DEFAULTS,
    )
    expect(sent.account).toEqual({ scheme: ['dark', at(9)] })
    expect(sent.devices[phone.id]?.own).toEqual({ scheme: 'light' })
  })

  it('read back as written', () => {
    const snapshot = withSettings({
      account: { darkerText: [true, at(1)] },
      kinds: { phone: { 'reading.font': ['sans', at(1)] } },
      devices: {
        [laptop.id]: {
          name: 'MacBook',
          kind: 'computer',
          at: at(2),
          layout: null,
          own: {},
        },
      },
    })
    expect(readSnapshot(JSON.stringify(snapshot))).toEqual({
      _tag: 'Read',
      snapshot,
    })
  })
})
