/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
  type MigrationStep,
  type Schema,
  currentVersion,
} from 'reader-ui/storage/schema'

// The app data format of the ebook reader: one number for everything it
// keeps in localStorage (the layout, the reading settings, the theme, the
// library and the place reached in each book), as `ebook-reader:<key>`. The
// runner is shared (`reader-ui/storage/schema`); this module holds the
// steps of the ebook reader. The files of the books are kept by the main
// process, apart from it. See `doc/storage-migration.md` of the RSS reader

export const STORAGE_PREFIX = 'ebook-reader:'

// Every step, in order; the last goes to the current version. Version 1 is
// the first format, so there is none yet
export const MIGRATION_STEPS: MigrationStep[] = []

export const EBOOK_SCHEMA: Schema = {
  prefix: STORAGE_PREFIX,
  steps: MIGRATION_STEPS,
}

export const CURRENT_SCHEMA_VERSION = currentVersion(EBOOK_SCHEMA)
