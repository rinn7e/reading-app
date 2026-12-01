/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type Store } from '../store'

// The data format of an app: one number for everything it keeps on the
// device. On boot, before the first render, stored data of an older version
// goes through every migration step after it, in memory, and is written
// once (`prepareStorage`). Every save goes through `writeStored`, which
// refuses to write unless the stored version is the one of this build, so a
// tab left open from before an update never writes the old format over
// migrated data. Each app gives its own `Schema`: the prefix of its keys and
// its steps. See `doc/storage-migration.md` of the RSS reader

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

// The data format of an app: the prefix of its keys (`rss-reader:`) and
// every step, in order; the last goes to the current version
export interface Schema {
  prefix: string
  steps: MigrationStep[]
}

// The format the build reads and writes: the last step, 1 with none
export const currentVersion = (schema: Schema): number =>
  schema.steps[schema.steps.length - 1]?.to ?? 1

// Where the version itself is kept
export const schemaKey = (schema: Schema): string => `${schema.prefix}schema`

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

const storedKeys = (storage: StorageLike, schema: Schema): string[] =>
  Array.from({ length: storage.length }, (_, index) => storage.key(index))
    .filter((key): key is string => key !== null)
    .filter((key) => key.startsWith(schema.prefix) && key !== schemaKey(schema))

// Every stored value of the app, by its key
export const readStored = (storage: StorageLike, schema: Schema): StoredData =>
  Object.fromEntries(
    storedKeys(storage, schema).map((key) => [
      key,
      parsed(storage.getItem(key) ?? ''),
    ]),
  )

// The version of what is stored: none when nothing is, 1 for data kept
// before the version was (the first format), NaN when it cannot be read
export const storedSchemaVersion = (
  storage: StorageLike,
  schema: Schema,
): number | null => {
  const raw = storage.getItem(schemaKey(schema))
  if (raw === null) {
    return storedKeys(storage, schema).length === 0 ? null : 1
  }
  const version = Number(raw)
  return Number.isInteger(version) && version >= 1 ? version : NaN
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

// The stored data brought to the last version of the schema, or why not.
// Writes only when something changes, and only once every step has run
export const prepareStorage = (
  storage: StorageLike,
  schema: Schema,
): SchemaCheck => {
  const key = schemaKey(schema)
  const target = currentVersion(schema)
  const from = storedSchemaVersion(storage, schema)
  if (from === null) {
    storage.setItem(key, String(target))
    return { _tag: 'Fresh' }
  }
  if (Number.isNaN(from)) {
    return {
      _tag: 'Failed',
      error: `The stored format cannot be read (${storage.getItem(key)})`,
    }
  }
  if (from === target) {
    // Data kept before the version was gets it written now
    if (storage.getItem(key) === null) {
      storage.setItem(key, String(target))
    }
    return { _tag: 'Current' }
  }
  if (from > target) {
    return { _tag: 'Newer', stored: from, expected: target }
  }
  const stored = readStored(storage, schema)
  let migrated: StoredData
  try {
    migrated = schema.steps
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
  for (const [name, value] of Object.entries(migrated)) {
    if (value !== stored[name]) {
      storage.setItem(name, JSON.stringify(value))
    }
  }
  for (const name of Object.keys(stored).filter(
    (name) => !(name in migrated),
  )) {
    storage.removeItem(name)
  }
  storage.setItem(key, String(target))
  return { _tag: 'Migrated', from, to: target }
}

// Thrown by a save from a page whose format is no longer the stored one
export class OutdatedPageError extends Error {
  constructor(writes: number, stored: number | null) {
    super(
      `This page is out of date (it writes format ${writes}, the stored data is format ${stored ?? 'none'}): reload it`,
    )
  }
}

// The prefixes this page cleared (`clearStored`), or saw cleared by another
// tab (the format gone, `checkCurrent`): it writes none of their keys
// again before it reloads, also once a fresh start in another tab writes
// the format again, so a save or sync on its way never brings back what
// was cleared
const cleared = new Set<string>()

const checkCurrent = (storage: StorageLike, schema: Schema) => {
  const current = currentVersion(schema)
  if (cleared.has(schema.prefix)) {
    throw new OutdatedPageError(current, null)
  }
  // The page wrote the format on boot (`prepareStorage`), so none stored
  // means another tab cleared this device (Log out, Delete account): this
  // page writes none of it back, also once a fresh start of that tab
  // writes the format again
  const stored = storage.getItem(schemaKey(schema))
  if (stored === null) {
    cleared.add(schema.prefix)
  }
  if (stored !== String(current)) {
    throw new OutdatedPageError(current, storedSchemaVersion(storage, schema))
  }
}

// Every save goes through these two: they write only while the stored
// format is the one of this build
export const writeStored = (
  schema: Schema,
  key: string,
  value: unknown,
  storage: StorageLike = localStorage,
): void => {
  checkCurrent(storage, schema)
  storage.setItem(key, JSON.stringify(value))
}

export const removeStored = (
  schema: Schema,
  key: string,
  storage: StorageLike = localStorage,
): void => {
  checkCurrent(storage, schema)
  storage.removeItem(key)
}

// Forgets every key of the app, its version too, as Log out and Delete account
// do; the page then reloads, and starts as on a first visit. From
// then on this page writes none of them (`checkCurrent`)
export const clearStored = (
  schema: Schema,
  storage: StorageLike = localStorage,
): void => {
  cleared.add(schema.prefix)
  // The format first: another tab refuses every write from then on
  storage.removeItem(schemaKey(schema))
  for (const key of storedKeys(storage, schema)) {
    storage.removeItem(key)
  }
}

// What is stored, as a file to keep, for when a migration fails
export const storedAsJson = (storage: StorageLike, schema: Schema): string =>
  JSON.stringify(
    {
      [schemaKey(schema)]: storage.getItem(schemaKey(schema)),
      ...readStored(storage, schema),
    },
    null,
    2,
  )

// The store the shared components save through: the keys of the schema,
// and the guard of `writeStored`
export const storeOf = (
  schema: Schema,
  storage: StorageLike = localStorage,
): Store => ({
  read: (key) => storage.getItem(`${schema.prefix}${key}`),
  write: (key, value) =>
    writeStored(schema, `${schema.prefix}${key}`, value, storage),
  remove: (key) => removeStored(schema, `${schema.prefix}${key}`, storage),
})
