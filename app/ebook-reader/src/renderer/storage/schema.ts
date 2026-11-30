/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
  type MigrationStep,
  type Schema,
  type StoredData,
  currentVersion,
} from 'reader-ui/storage/schema'

// The app data format of the ebook reader: one number for everything it
// keeps in localStorage (the layout, the reading settings, the theme, the
// library and the place reached in each book), as `ebook-reader:<key>`. The
// runner is shared (`reader-ui/storage/schema`); this module holds the
// steps of the ebook reader. The files of the books are kept by the main
// process, apart from it. See `doc/storage-migration.md` of the RSS reader

export const STORAGE_PREFIX = 'ebook-reader:'

const LIBRARY_KEY = `${STORAGE_PREFIX}library:v1`

// Format 2: each book keeps the chapters read and the ones it counts. No
// chapter starts read: the place reached says where the reader stopped,
// not what was read before it (a book of posts is read in any order). The
// count comes when the book is read again, on the next scan
const chaptersRead = (stored: StoredData): StoredData => {
  const library = stored[LIBRARY_KEY]
  if (
    typeof library !== 'object' ||
    library === null ||
    !('books' in library) ||
    !Array.isArray(library.books)
  ) {
    // Nothing kept, or nothing this step can read: left as it is, and the
    // decoder starts an empty library
    return stored
  }
  return {
    ...stored,
    [LIBRARY_KEY]: {
      ...library,
      books: library.books.map((book: unknown) =>
        typeof book === 'object' && book !== null
          ? { ...book, read: [], chapters: null }
          : book,
      ),
    },
  }
}

// Every step, in order; the last goes to the current version
export const MIGRATION_STEPS: MigrationStep[] = [
  { to: 2, migrate: chaptersRead },
]

export const EBOOK_SCHEMA: Schema = {
  prefix: STORAGE_PREFIX,
  steps: MIGRATION_STEPS,
}

export const CURRENT_SCHEMA_VERSION = currentVersion(EBOOK_SCHEMA)
