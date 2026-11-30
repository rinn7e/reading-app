/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// The data format: one number for everything the page keeps on the device,
// in localStorage (the layout, the reading settings, the theme, the sync
// key, the profile) and in IndexedDB (the feeds, whose database opens at
// this same version, `src/storage/db.ts`). On boot, before the first render, stored data of
// an older version goes through every migration step after it, in memory,
// and is written once (`prepareStorage`). Every save goes through
// `writeStored`, which refuses to write unless the stored version is the
// one of this build, so a tab left open from before an update never writes
// the old format over migrated data. See `doc/storage-migration.md`

export const SCHEMA_KEY = 'rss-reader:schema'
export const STORAGE_PREFIX = 'rss-reader:'

// The format this build reads and writes, shown as `f<version>` in the
// settings. Bump it with each step of `MIGRATION_STEPS`, also for a change
// of the database only (its `upgrade` block then does the work)
export const CURRENT_SCHEMA_VERSION = 3

// Every stored value by its key (without the schema version), as parsed
// JSON; a value that is not JSON stays its raw text
export type StoredData = Record<string, unknown>

// One step of the format, from version `to - 1` to `to`. It gets every
// stored value in the format before and returns them all in the new one (a
// key it leaves out is removed). Pure: no storage calls. A step that has
// shipped is never edited: users who ran it will not run it again
export interface MigrationStep {
  to: number
  migrate: (stored: StoredData) => StoredData
}

const READING_KEY = 'rss-reader:reading:v1'

const readingSizeInPixels = (stored: StoredData): StoredData => {
  const reading = stored[READING_KEY]
  if (
    typeof reading !== 'object' ||
    reading === null ||
    !('fontSize' in reading) ||
    typeof reading.fontSize !== 'number'
  ) {
    // Nothing kept, or nothing this step can read: left as it is, and the
    // decoder falls back to the default
    return stored
  }
  return {
    ...stored,
    [READING_KEY]: { ...reading, fontSize: Math.round(reading.fontSize * 16) },
  }
}

// Every step, in order; the last goes to `CURRENT_SCHEMA_VERSION`
export const MIGRATION_STEPS: MigrationStep[] = [
  // Format 2: the database joins the one number (it was already at version
  // 2, and a version of IndexedDB never goes down); localStorage is
  // unchanged
  { to: 2, migrate: (stored) => stored },
  // Format 3: the text size of the reader in pixels, not as a multiple of
  // its base of 16 pixels (`1.125` becomes `18`)
  { to: 3, migrate: readingSizeInPixels },
]

// `f2`: a format, as the settings show it, next to the `v` of a release
export const formatText = (version: number): string => `f${version}`

export type SchemaCheck =
  // Nothing stored yet: the current version is written, nothing to migrate
  | { _tag: 'Fresh' }
  | { _tag: 'Current' }
  | { _tag: 'Migrated'; from: number; to: number }
  // Saved by a newer build: nothing is read or written
  | { _tag: 'Newer'; stored: number; expected: number }
  // A step threw, or the version cannot be read: nothing was written
  | { _tag: 'Failed'; error: string }

// The part of `Storage` this module uses, so tests can pass a fake
export type StorageLike = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'
>

const parsed = (raw: string): unknown => {
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

const storedKeys = (storage: StorageLike): string[] =>
  Array.from({ length: storage.length }, (_, index) => storage.key(index))
    .filter((key): key is string => key !== null)
    .filter((key) => key.startsWith(STORAGE_PREFIX) && key !== SCHEMA_KEY)

// Every stored value of the page, by its key
export const readStored = (storage: StorageLike): StoredData =>
  Object.fromEntries(
    storedKeys(storage).map((key) => [key, parsed(storage.getItem(key) ?? '')]),
  )

// The version of what is stored: none when nothing is, 1 for data kept
// before the version was (the first format), NaN when it cannot be read
export const storedSchemaVersion = (storage: StorageLike): number | null => {
  const raw = storage.getItem(SCHEMA_KEY)
  if (raw === null) {
    return storedKeys(storage).length === 0 ? null : 1
  }
  const version = Number(raw)
  return Number.isInteger(version) && version >= 1 ? version : NaN
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

// The stored data brought to `steps`' last version, or why not. Writes only
// when something changes, and only once every step has run
export const prepareStorage = (
  storage: StorageLike,
  steps: MigrationStep[] = MIGRATION_STEPS,
): SchemaCheck => {
  const target = steps[steps.length - 1]?.to ?? 1
  const from = storedSchemaVersion(storage)
  if (from === null) {
    storage.setItem(SCHEMA_KEY, String(target))
    return { _tag: 'Fresh' }
  }
  if (Number.isNaN(from)) {
    return {
      _tag: 'Failed',
      error: `The stored format cannot be read (${storage.getItem(SCHEMA_KEY)})`,
    }
  }
  if (from === target) {
    // Data kept before the version was gets it written now
    if (storage.getItem(SCHEMA_KEY) === null) {
      storage.setItem(SCHEMA_KEY, String(target))
    }
    return { _tag: 'Current' }
  }
  if (from > target) {
    return { _tag: 'Newer', stored: from, expected: target }
  }
  const stored = readStored(storage)
  let migrated: StoredData
  try {
    migrated = steps
      .filter((step) => step.to > from)
      .reduce((data, step) => step.migrate(data), stored)
  } catch (error) {
    return {
      _tag: 'Failed',
      error: `Updating the stored data from format ${from} to ${target} failed: ${errorText(error)}`,
    }
  }
  // The values a step changed, then the keys a step dropped, then the
  // version last
  for (const [key, value] of Object.entries(migrated)) {
    if (value !== stored[key]) {
      storage.setItem(key, JSON.stringify(value))
    }
  }
  for (const key of Object.keys(stored).filter((key) => !(key in migrated))) {
    storage.removeItem(key)
  }
  storage.setItem(SCHEMA_KEY, String(target))
  return { _tag: 'Migrated', from, to: target }
}

// Thrown by a save from a page whose format is no longer the stored one
export class OutdatedPageError extends Error {
  constructor(stored: number | null) {
    super(
      `This page is out of date (it writes format ${CURRENT_SCHEMA_VERSION}, the stored data is format ${stored ?? 'none'}): reload it`,
    )
  }
}

const checkCurrent = (storage: StorageLike) => {
  const stored = storedSchemaVersion(storage)
  if (stored === null) {
    // Nothing stored yet: this write starts the current format
    storage.setItem(SCHEMA_KEY, String(CURRENT_SCHEMA_VERSION))
  } else if (stored !== CURRENT_SCHEMA_VERSION) {
    throw new OutdatedPageError(stored)
  }
}

// Every save of the page goes through these two: they write only while the
// stored format is the one of this build (or nothing is stored yet)
export const writeStored = (
  key: string,
  value: unknown,
  storage: StorageLike = localStorage,
): void => {
  checkCurrent(storage)
  storage.setItem(key, JSON.stringify(value))
}

export const removeStored = (
  key: string,
  storage: StorageLike = localStorage,
): void => {
  checkCurrent(storage)
  storage.removeItem(key)
}

// What is stored, as a file to keep, for when a migration fails
export const storedAsJson = (storage: StorageLike): string =>
  JSON.stringify(
    {
      [SCHEMA_KEY]: storage.getItem(SCHEMA_KEY),
      ...readStored(storage),
    },
    null,
    2,
  )
