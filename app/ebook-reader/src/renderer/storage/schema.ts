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
import {
  deviceKind,
  profileOfAccount,
  readingFontByName,
} from 'reader-ui/storage/steps'
import { thisDeviceKind } from 'reader-ui/sync/settings'

// The app data format of the ebook reader: one number for everything it
// keeps in localStorage (the layout, the reading settings, the theme, the
// library, the place reached in each book and its bookmarks, the book and
// the page left open, the sync key, the connection of Google Drive, the
// profile and the groups of the Books panel closed), as
// `ebook-reader:<key>`. The runner is shared
// (`reader-ui/storage/schema`); this module holds the steps of the ebook
// reader. The files of the books are kept by the main process, apart from
// it. See `doc/storage-migration.md` of the RSS reader

export const STORAGE_PREFIX = 'ebook-reader:'

const LIBRARY_KEY = `${STORAGE_PREFIX}library:v1`
const READING_KEY = `${STORAGE_PREFIX}reading:v1`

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

// Format 3: each place and each mark of a chapter says when it was made,
// so the later one wins when devices sync. What was kept before was made
// at no known time (0), and loses to any place or mark made since
const stampedPlaces = (stored: StoredData): StoredData => {
  const library = stored[LIBRARY_KEY]
  if (
    typeof library !== 'object' ||
    library === null ||
    !('books' in library) ||
    !Array.isArray(library.books)
  ) {
    return stored
  }
  return {
    ...stored,
    [LIBRARY_KEY]: {
      ...library,
      books: library.books.map((book: unknown) =>
        typeof book === 'object' && book !== null
          ? {
              ...book,
              ...('position' in book &&
              typeof book.position === 'object' &&
              book.position !== null
                ? { position: { ...book.position, at: 0 } }
                : {}),
              marks: {},
            }
          : book,
      ),
    },
  }
}

// Format 8: each book keeps how far down its table of contents was
// scrolled, at its top for what was kept before. The book and the page left
// open (`last-open:v1`) read as none when missing
const contentsScrolls = (stored: StoredData): StoredData => {
  const library = stored[LIBRARY_KEY]
  if (
    typeof library !== 'object' ||
    library === null ||
    !('books' in library) ||
    !Array.isArray(library.books)
  ) {
    return stored
  }
  return {
    ...stored,
    [LIBRARY_KEY]: {
      ...library,
      books: library.books.map((book: unknown) =>
        typeof book === 'object' && book !== null
          ? { ...book, contentsScroll: { progress: 0, at: 0 } }
          : book,
      ),
    },
  }
}

// The library with each book kept changed by `change`; what is not a
// library or a book is left as it is
const withBooks =
  (change: (book: Record<string, unknown>) => Record<string, unknown>) =>
  (stored: StoredData): StoredData => {
    const library = stored[LIBRARY_KEY]
    if (
      typeof library !== 'object' ||
      library === null ||
      !('books' in library) ||
      !Array.isArray(library.books)
    ) {
      return stored
    }
    return {
      ...stored,
      [LIBRARY_KEY]: {
        ...library,
        books: library.books.map((book: unknown) =>
          typeof book === 'object' && book !== null
            ? change(book as Record<string, unknown>)
            : book,
        ),
      },
    }
  }

// Every step, in order; the last goes to the current version
export const MIGRATION_STEPS: MigrationStep[] = [
  { to: 2, migrate: chaptersRead },
  { to: 3, migrate: stampedPlaces },
  // Format 4: the profile of the reader (`profile:v1`), made at random on
  // the first start of this format; what was kept before is unchanged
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
  { to: 8, migrate: contentsScrolls },
  // Format 9: the reading settings are shared by the devices of one kind,
  // phones or computers: the device of the settings of the sync account
  // gets its kind (`deviceKind`)
  { to: 9, migrate: deviceKind(STORAGE_PREFIX, thisDeviceKind) },
  // Format 10: each book keeps its bookmarks, as it shipped
  {
    to: 10,
    migrate: withBooks((book) => ({
      ...book,
      bookmarks: { kept: {}, removed: {} },
    })),
  },
  // Format 11: the bookmarks of format 10 taken out again (they come back
  // with the pages of a book), so every device moves on and none goes back
  { to: 11, migrate: withBooks(({ bookmarks: _bookmarks, ...book }) => book) },
  // Format 12: each book keeps the bookmarks of its pages, none for what was
  // kept before
  {
    to: 12,
    migrate: withBooks((book) => ({
      ...book,
      bookmarks: { kept: {}, removed: {} },
    })),
  },
]

export const EBOOK_SCHEMA: Schema = {
  prefix: STORAGE_PREFIX,
  steps: MIGRATION_STEPS,
}

export const CURRENT_SCHEMA_VERSION = currentVersion(EBOOK_SCHEMA)
