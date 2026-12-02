/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as shared from 'reader-ui/storage/schema'
import {
  type MigrationStep,
  type Schema,
  type SchemaCheck,
  type StorageLike,
  type StoredData,
} from 'reader-ui/storage/schema'
import {
  deviceKind,
  profileOfAccount,
  readingFontByName,
} from 'reader-ui/storage/steps'
import { type Store } from 'reader-ui/store'
import { thisDeviceKind } from 'reader-ui/sync/settings'

// The app data format of the RSS reader: one number for everything it keeps
// on the device, in localStorage (the layout, the reading settings, the
// theme, the sync key, the profile, the folders closed in the Feeds panel)
// and in IndexedDB (the feeds and their folders, whose
// database opens at this same version, `src/storage/db.ts`). The runner is
// shared (`reader-ui/storage/schema`); this module holds the steps of the
// RSS reader and binds the runner to them. See
// `doc/storage-migration.md`

export {
  OutdatedPageError,
  formatText,
  type MigrationStep,
  type SchemaCheck,
  type StorageLike,
  type StoredData,
} from 'reader-ui/storage/schema'

export const STORAGE_PREFIX = 'rss-reader:'
export const SCHEMA_KEY = `${STORAGE_PREFIX}schema`

const READING_KEY = `${STORAGE_PREFIX}reading:v1`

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

// Every step, in order; the last goes to `CURRENT_SCHEMA_VERSION`. Bump it
// with a step, also for a change of the database only (its `upgrade` block
// then does the work)
export const MIGRATION_STEPS: MigrationStep[] = [
  // Format 2: the database joins the one number (it was already at version
  // 2, and a version of IndexedDB never goes down); localStorage is
  // unchanged
  { to: 2, migrate: (stored) => stored },
  // Format 3: the text size of the reader in pixels, not as a multiple of
  // its base of 16 pixels (`1.125` becomes `18`)
  { to: 3, migrate: readingSizeInPixels },
  // Format 4: the folders of feeds, in two new stores of the database (its
  // `upgrade` block); localStorage is unchanged
  { to: 4, migrate: (stored) => stored },
  // Format 5: the fonts of the reader by name, the serif of before being
  // Iowan (`readingFontByName`)
  { to: 5, migrate: readingFontByName(READING_KEY) },
  // Format 6: the profile belongs to the sync account, so one kept with no
  // sync key is set aside for the account created later
  // (`profileOfAccount`)
  { to: 6, migrate: profileOfAccount(STORAGE_PREFIX) },
  // Format 7: the settings of the sync account (`settings-sync:v1`, read as
  // none when missing); nothing kept before changes, but a tab of the
  // release before is asked to reload, so its settings, which it changes
  // with no stamp, never go back over the ones the sync account knows
  { to: 7, migrate: (stored) => stored },
  // Format 8: the reading settings are shared by the devices of one kind,
  // phones or computers: the device of the settings of the sync account
  // gets its kind (`deviceKind`)
  { to: 8, migrate: deviceKind(STORAGE_PREFIX, thisDeviceKind) },
]

const schemaOf = (steps: MigrationStep[]): Schema => ({
  prefix: STORAGE_PREFIX,
  steps,
})

export const RSS_SCHEMA = schemaOf(MIGRATION_STEPS)

// The format this build reads and writes, shown as `f<version>` in the
// settings
export const CURRENT_SCHEMA_VERSION = shared.currentVersion(RSS_SCHEMA)

export const readStored = (storage: StorageLike): StoredData =>
  shared.readStored(storage, RSS_SCHEMA)

export const storedSchemaVersion = (storage: StorageLike): number | null =>
  shared.storedSchemaVersion(storage, RSS_SCHEMA)

export const prepareStorage = (
  storage: StorageLike,
  steps: MigrationStep[] = MIGRATION_STEPS,
): SchemaCheck => shared.prepareStorage(storage, schemaOf(steps))

export const writeStored = (
  key: string,
  value: unknown,
  storage: StorageLike = localStorage,
): void => shared.writeStored(RSS_SCHEMA, key, value, storage)

export const removeStored = (
  key: string,
  storage: StorageLike = localStorage,
): void => shared.removeStored(RSS_SCHEMA, key, storage)

export const storedAsJson = (storage: StorageLike): string =>
  shared.storedAsJson(storage, RSS_SCHEMA)

// The store of the shared components of this app (`rss-reader:<key>`)
export const rssStore = (storage: StorageLike = localStorage): Store =>
  shared.storeOf(RSS_SCHEMA, storage)
