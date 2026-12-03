/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { decodeLayout } from 'reader-ui/layout/layout'
import { decodeProfile, loadProfile } from 'reader-ui/profile/profile'
import { READING_DEFAULTS, decodeReading } from 'reader-ui/reading/reading'
import { storeOf } from 'reader-ui/storage/schema'
import { EMPTY_SETTINGS_SYNC, loadSettingsSync } from 'reader-ui/sync/settings'
import { decodeTheme } from 'reader-ui/theme/theme'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LAYOUT } from '../src/app'
import {
  CURRENT_SCHEMA_VERSION,
  MIGRATION_STEPS,
  type MigrationStep,
  OutdatedPageError,
  RSS_SCHEMA,
  SCHEMA_KEY,
  type StorageLike,
  formatText,
  prepareStorage,
  removeStored,
  rssStore,
  storedAsJson,
  writeStored,
} from '../src/storage/schema'
import { decodeSync } from '../src/sync/sync'
import format1 from './fixture/storage-format-1.json'
import format2 from './fixture/storage-format-2.json'
import format3 from './fixture/storage-format-3.json'
import format4 from './fixture/storage-format-4.json'
import format5 from './fixture/storage-format-5.json'
import format6 from './fixture/storage-format-6.json'
import format7 from './fixture/storage-format-7.json'

// A storage in memory, with the same API as localStorage
const storageWith = (entries: Record<string, string> = {}) => {
  const items = new Map(Object.entries(entries))
  const storage: StorageLike & { items: Map<string, string> } = {
    items,
    get length() {
      return items.size
    },
    key: (index) => [...items.keys()][index] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value)
    },
    removeItem: (key) => {
      items.delete(key)
    },
  }
  return storage
}

// A made-up format 2 and 3, to run the runner: format 2 renames the theme
// key, format 3 drops the reading settings
const STEPS: MigrationStep[] = [
  {
    to: 2,
    migrate: ({ 'rss-reader:theme:v1': theme, ...rest }) => ({
      ...rest,
      'rss-reader:theme:v2': theme,
    }),
  },
  {
    to: 3,
    migrate: (stored) => {
      const next = { ...stored }
      delete next['rss-reader:reading:v1']
      return next
    },
  },
]

// The step of the kinds asks the browser what this device is: here a
// computer, as jsdom has no `matchMedia`
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
})

describe('the steps of the stored format', () => {
  it('show as f and the number', () => {
    expect(formatText(2)).toBe('f2')
  })

  it('go up one by one to the current version', () => {
    MIGRATION_STEPS.forEach((step, index) => expect(step.to).toBe(index + 2))
    expect(MIGRATION_STEPS.at(-1)?.to ?? 1).toBe(CURRENT_SCHEMA_VERSION)
  })
})

describe('preparing the stored data on boot', () => {
  it('writes the current version on a fresh visit', () => {
    const storage = storageWith()
    expect(prepareStorage(storage, STEPS)).toEqual({ _tag: 'Fresh' })
    expect(storage.getItem(SCHEMA_KEY)).toBe('3')
  })

  it('counts data kept with no version as format 1', () => {
    const storage = storageWith({ 'rss-reader:theme:v1': '{"theme":"gray"}' })
    expect(prepareStorage(storage, STEPS)).toEqual({
      _tag: 'Migrated',
      from: 1,
      to: 3,
    })
  })

  it('runs every step after the stored version, then writes it once', () => {
    const storage = storageWith({
      [SCHEMA_KEY]: '1',
      'rss-reader:theme:v1': '{"theme":"gray"}',
      'rss-reader:reading:v1': '{"font":"serif"}',
      'rss-reader:layout:v1': '{"locked":true}',
    })
    prepareStorage(storage, STEPS)
    expect(Object.fromEntries(storage.items)).toEqual({
      [SCHEMA_KEY]: '3',
      'rss-reader:theme:v2': '{"theme":"gray"}',
      'rss-reader:layout:v1': '{"locked":true}',
    })
  })

  it('leaves data of the current version alone', () => {
    const storage = storageWith({ [SCHEMA_KEY]: '3', 'rss-reader:x': '1' })
    expect(prepareStorage(storage, STEPS)).toEqual({ _tag: 'Current' })
    expect(storage.getItem('rss-reader:x')).toBe('1')
  })

  it('reads and writes nothing for data of a newer version', () => {
    const storage = storageWith({ [SCHEMA_KEY]: '4', 'rss-reader:x': '1' })
    expect(prepareStorage(storage, STEPS)).toEqual({
      _tag: 'Newer',
      stored: 4,
      expected: 3,
    })
    expect(Object.fromEntries(storage.items)).toEqual({
      [SCHEMA_KEY]: '4',
      'rss-reader:x': '1',
    })
  })

  it('writes nothing when a step fails', () => {
    const entries = { [SCHEMA_KEY]: '1', 'rss-reader:theme:v1': '{}' }
    const storage = storageWith(entries)
    const failing: MigrationStep[] = [
      ...STEPS.slice(0, 1),
      {
        to: 3,
        migrate: () => {
          throw new Error('cannot convert')
        },
      },
    ]
    const check = prepareStorage(storage, failing)
    expect(check._tag).toBe('Failed')
    expect(Object.fromEntries(storage.items)).toEqual(entries)
  })

  it('fails on a version that cannot be read', () => {
    const storage = storageWith({ [SCHEMA_KEY]: 'banana' })
    expect(prepareStorage(storage, STEPS)._tag).toBe('Failed')
  })

  it('keeps only the keys of the page in a download', () => {
    const storage = storageWith({
      [SCHEMA_KEY]: '1',
      'rss-reader:theme:v1': '{"theme":"gray"}',
      'other-app': 'x',
    })
    expect(JSON.parse(storedAsJson(storage))).toEqual({
      [SCHEMA_KEY]: '1',
      'rss-reader:theme:v1': { theme: 'gray' },
    })
  })
})

describe('saving', () => {
  it('writes while the stored format is the one of this build', () => {
    const storage = storageWith({
      [SCHEMA_KEY]: String(CURRENT_SCHEMA_VERSION),
    })
    writeStored('rss-reader:theme:v1', { theme: 'gray' }, storage)
    expect(storage.getItem('rss-reader:theme:v1')).toBe('{"theme":"gray"}')
    removeStored('rss-reader:theme:v1', storage)
    expect(storage.getItem('rss-reader:theme:v1')).toBeNull()
  })

  it('refuses to write over data a newer release migrated', () => {
    const storage = storageWith({
      [SCHEMA_KEY]: String(CURRENT_SCHEMA_VERSION + 1),
    })
    expect(() => writeStored('rss-reader:theme:v1', {}, storage)).toThrow(
      OutdatedPageError,
    )
    expect(() => removeStored('rss-reader:sync:v1', storage)).toThrow(
      OutdatedPageError,
    )
    expect(storage.getItem('rss-reader:theme:v1')).toBeNull()
  })
})

// What a real release stored (`test/fixture/`, written by the reader
// itself): each later format must still bring it up with nothing lost
describe('the stored data of format 1', () => {
  const stored = format1 as Record<string, string>

  it('is brought to the current format and read whole', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage)).toEqual({
      _tag: 'Migrated',
      from: 1,
      to: CURRENT_SCHEMA_VERSION,
    })
    // Format 2 changed the database only, format 3 the text size of the
    // reader, format 5 its font: every other value is as it was
    for (const [key, value] of Object.entries(stored)) {
      if (key !== SCHEMA_KEY && key !== 'rss-reader:reading:v1') {
        expect(storage.getItem(key)).toBe(value)
      }
    }
    expect(decodeTheme(storage.getItem('rss-reader:theme:v1'))).toEqual({
      theme: 'cream',
      scheme: 'dark',
      fontSize: 16,
      // Kept before the darker text was a choice: off
      darkerText: false,
      addMissingChapters: true,
    })
    expect(
      decodeLayout(storage.getItem('rss-reader:layout:v1'), LAYOUT)?.locked,
    ).toBe(true)
    expect(
      decodeReading(
        storage.getItem('rss-reader:reading:v1'),
        READING_DEFAULTS.computer,
      ),
    ).toMatchObject({ font: 'iowan', width: 'wide', fontSize: 16 })
    expect(decodeProfile(storage.getItem('rss-reader:profile:v1'))).toEqual({
      name: 'Tidy Finch',
      seed: 1394592504,
      changedAt: 0,
    })
    expect(decodeSync(storage.getItem('rss-reader:sync:v1'))._tag).toBe('KeyOn')
  })
})

describe('the stored data of format 2', () => {
  const stored = format2 as Record<string, string>

  it('gets the text size of the reader in pixels, nothing else changed', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage)).toEqual({
      _tag: 'Migrated',
      from: 2,
      to: CURRENT_SCHEMA_VERSION,
    })
    // 1.125 of the base of 16 pixels
    expect(
      decodeReading(
        storage.getItem('rss-reader:reading:v1'),
        READING_DEFAULTS.computer,
      ),
    ).toMatchObject({ fontSize: 18, font: 'iowan', width: 'wide' })
    for (const [key, value] of Object.entries(stored)) {
      if (key !== SCHEMA_KEY && key !== 'rss-reader:reading:v1') {
        expect(storage.getItem(key)).toBe(value)
      }
    }
    expect(decodeTheme(storage.getItem('rss-reader:theme:v1')).fontSize).toBe(
      17,
    )
  })

  it('leaves reading settings it cannot read for the decoder', () => {
    const storage = storageWith({
      [SCHEMA_KEY]: '2',
      'rss-reader:reading:v1': '{"fontSize":"big"}',
    })
    expect(prepareStorage(storage)._tag).toBe('Migrated')
    expect(storage.getItem('rss-reader:reading:v1')).toBe('{"fontSize":"big"}')
  })
})

describe('the stored data of format 3', () => {
  const stored = format3 as Record<string, string>

  it('is brought to the current format with nothing changed', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage)).toEqual({
      _tag: 'Migrated',
      from: 3,
      to: CURRENT_SCHEMA_VERSION,
    })
    // Format 4 changed the database only (the stores of the folders),
    // format 5 the font of the reader
    for (const [key, value] of Object.entries(stored)) {
      if (key !== SCHEMA_KEY && key !== 'rss-reader:reading:v1') {
        expect(storage.getItem(key)).toBe(value)
      }
    }
    expect(
      decodeReading(
        storage.getItem('rss-reader:reading:v1'),
        READING_DEFAULTS.computer,
      ),
    ).toMatchObject({ fontSize: 17, font: 'iowan', sentenceLines: true })
    expect(decodeTheme(storage.getItem('rss-reader:theme:v1'))).toMatchObject({
      theme: 'cream',
      scheme: 'dark',
    })
    expect(decodeSync(storage.getItem('rss-reader:sync:v1'))._tag).toBe('KeyOn')
  })
})

// What a release of format 4 stored, before the fonts were named: the
// serif chosen then is Iowan, and nothing else changes
describe('the stored data of format 4', () => {
  const stored = format4 as Record<string, string>

  it('keeps the serif chosen as Iowan, nothing else changed', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage)).toEqual({
      _tag: 'Migrated',
      from: 4,
      to: CURRENT_SCHEMA_VERSION,
    })
    expect(
      decodeReading(
        storage.getItem('rss-reader:reading:v1'),
        READING_DEFAULTS.computer,
      ),
    ).toEqual({
      fontSize: 16,
      lineHeight: 1.7,
      width: 'wide',
      font: 'iowan',
      sentenceLines: false,
      position: 0.5,
      focusPosition: 0.5,
      mode: 'swipe',
    })
    // Written renamed by the step of format 5, not only read as Iowan
    expect(
      JSON.parse(storage.getItem('rss-reader:reading:v1') ?? '{}'),
    ).toMatchObject({
      font: 'iowan',
    })
    for (const [key, value] of Object.entries(stored)) {
      if (key !== SCHEMA_KEY && key !== 'rss-reader:reading:v1') {
        expect(storage.getItem(key)).toBe(value)
      }
    }
  })

  it('leaves the sans as it is', () => {
    const reading =
      '{"fontSize":16,"lineHeight":1.7,"width":"medium","font":"sans"}'
    const storage = storageWith({
      [SCHEMA_KEY]: '4',
      'rss-reader:reading:v1': reading,
    })
    expect(prepareStorage(storage)._tag).toBe('Migrated')
    expect(
      decodeReading(
        storage.getItem('rss-reader:reading:v1'),
        READING_DEFAULTS.computer,
      ).font,
    ).toBe('sans')
  })
})

// What a release of format 5 stored, before the profile belonged to the
// sync account: a profile chosen on a device with no sync key, set aside
// for the account created later, and shown nowhere meanwhile
describe('the stored data of format 5', () => {
  const stored = format5 as Record<string, string>
  const PROFILE = 'rss-reader:profile:v1'
  const ASIDE = 'rss-reader:profile-aside:v1'

  it('sets the profile aside with no sync key, nothing else changed', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage)).toEqual({
      _tag: 'Migrated',
      from: 5,
      to: CURRENT_SCHEMA_VERSION,
    })
    expect(storage.getItem(PROFILE)).toBeNull()
    expect(storage.getItem(ASIDE)).toBe(stored[PROFILE])
    const env = { store: rssStore(storage), appName: 'App' }
    expect(loadProfile(env, false)).toBeNull()
    for (const [key, value] of Object.entries(stored)) {
      if (key !== SCHEMA_KEY && key !== PROFILE) {
        expect(storage.getItem(key)).toBe(value)
      }
    }
  })

  it('sets the profile aside with a key joined whose first sync never went well', () => {
    const storage = storageWith({
      ...stored,
      'rss-reader:sync:v1': JSON.stringify({
        key: 'acid-acorn-abacus-agent-alarm-album',
        joining: true,
      }),
    })
    expect(prepareStorage(storage)._tag).toBe('Migrated')
    expect(storage.getItem(PROFILE)).toBeNull()
    expect(storage.getItem(ASIDE)).toBe(stored[PROFILE])
  })

  it('keeps the profile of a device with a sync key', () => {
    const storage = storageWith({
      ...stored,
      'rss-reader:sync:v1': JSON.stringify({
        key: 'acid-acorn-abacus-agent-alarm-album',
      }),
    })
    expect(prepareStorage(storage)._tag).toBe('Migrated')
    expect(storage.getItem(ASIDE)).toBeNull()
    expect(
      loadProfile({ store: rssStore(storage), appName: 'App' }, true),
    ).toEqual({
      name: 'Reading Corner',
      seed: 4226209797,
      changedAt: 1796123217248,
    })
  })
})

// What a release of format 6 stored, before the settings synced: kept as it
// was, and a tab of that release, left open, is refused from then on
describe('the stored data of format 6', () => {
  const stored = format6 as Record<string, string>

  it('is kept whole', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage)).toEqual({
      _tag: 'Migrated',
      from: 6,
      to: CURRENT_SCHEMA_VERSION,
    })
    for (const [key, value] of Object.entries(stored)) {
      if (key !== SCHEMA_KEY) {
        expect(storage.getItem(key)).toBe(value)
      }
    }
    // Read whole by the decoders of this release, with no settings of the
    // sync account yet
    expect(decodeTheme(storage.getItem('rss-reader:theme:v1'))).toEqual({
      theme: 'cream',
      scheme: 'dark',
      fontSize: 16,
      darkerText: true,
      addMissingChapters: true,
    })
    expect(
      decodeReading(
        storage.getItem('rss-reader:reading:v1'),
        READING_DEFAULTS.computer,
      ),
    ).toMatchObject({ font: 'palatino', fontSize: 17 })
    expect(
      decodeLayout(storage.getItem('rss-reader:layout:v1'), LAYOUT)?.locked,
    ).toBe(true)
    expect(loadSettingsSync(rssStore(storage))).toEqual(EMPTY_SETTINGS_SYNC)
  })

  it('refuses the writes of a tab of the release before', () => {
    const storage = storageWith(stored)
    prepareStorage(storage)
    const before = storeOf(
      { ...RSS_SCHEMA, steps: MIGRATION_STEPS.filter((step) => step.to <= 6) },
      storage,
    )
    expect(() => before.write('theme:v1', { theme: 'plain' })).toThrow(
      OutdatedPageError,
    )
    expect(storage.getItem('rss-reader:theme:v1')).toBe(
      stored['rss-reader:theme:v1'],
    )
    // This release writes
    rssStore(storage).write('theme:v1', { theme: 'gray' })
    expect(storage.getItem('rss-reader:theme:v1')).toBe('{"theme":"gray"}')
  })
})

const SETTINGS_SYNC = 'rss-reader:settings-sync:v1'

// What a release of format 7 stored, before the reading settings were kept
// per kind of device: kept as it was, its device given its kind (asked of
// the browser by its step), and a tab of that release, left open, is
// refused
describe('the stored data of format 7', () => {
  const stored = format7 as Record<string, string>

  it('is kept whole, its device given its kind', () => {
    const storage = storageWith(stored)
    expect(prepareStorage(storage)).toEqual({
      _tag: 'Migrated',
      from: 7,
      to: CURRENT_SCHEMA_VERSION,
    })
    for (const [key, value] of Object.entries(stored)) {
      if (key !== SCHEMA_KEY && key !== SETTINGS_SYNC) {
        expect(storage.getItem(key)).toBe(value)
      }
    }
    const settingsSync = loadSettingsSync(rssStore(storage))
    expect(settingsSync.device).toEqual({
      id: '0b6f3c1e-5d2a-4f8e-9a71-2c4d6e8f0a13',
      name: 'Mac',
      kind: 'computer',
    })
    expect(settingsSync.devices).toEqual({})
    // The reading values it knew stay, to go with its kind
    expect(settingsSync.account['reading.font']).toEqual([
      'iowan',
      1796500000000,
    ])
    expect(settingsSync.own).toEqual(['reading.width'])
  })

  it('refuses the writes of a tab of the release before', () => {
    const storage = storageWith(stored)
    prepareStorage(storage)
    const before = storeOf(
      { ...RSS_SCHEMA, steps: MIGRATION_STEPS.filter((step) => step.to <= 7) },
      storage,
    )
    expect(() => before.write('reading:v1', { fontSize: 12 })).toThrow(
      OutdatedPageError,
    )
  })
})
