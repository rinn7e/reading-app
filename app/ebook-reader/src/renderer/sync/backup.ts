/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as t from 'io-ts'
import {
  type Backup,
  type BackupFormat,
  type BackupRead,
  readBackup,
} from 'reader-ui/sync/backup'
import { type BackupTexts } from 'reader-ui/sync/backup-view'

import { ON_PHONE, ON_WEB } from '../app'
import { bookmarkCount } from '../bookmark'
import { folderText } from '../folder'
import { ContentsScrollCodec } from '../library'
import { SNAPSHOT_FORMAT, type Snapshot } from './snapshot'

// The backup file of the ebook reader (`reader-ui/sync/backup`): the
// snapshot of its box with every book, the books of the library folders
// too (by their id, made from their path on this device), and no
// connection of Google Drive; the settings of this device; and the library
// folders with the place for new books (`local`), which the app reads back
// from the file itself (`restore_library` of `src-tauri/src/lib.rs`), and
// how far the table of contents of each book was scrolled, which the box
// leaves out too

export const BACKUP_APP = 'ebook-reader'

const LocalCodec = t.type({
  // None when the library was not looked at yet
  library: t.union([
    t.type({
      folders: t.array(t.string),
      addTo: t.string,
      addToDrive: t.boolean,
    }),
    t.null,
  ]),
  // By the id of the book, the ones scrolled at a known time
  contents: t.record(t.string, ContentsScrollCodec),
})
export type BackupLocal = t.TypeOf<typeof LocalCodec>

export type EbookBackup = Backup<Snapshot, BackupLocal>

export const BACKUP: BackupFormat<Snapshot, BackupLocal> = {
  app: BACKUP_APP,
  snapshot: SNAPSHOT_FORMAT,
  local: LocalCodec,
}

export const readEbookBackup = (
  text: string,
): BackupRead<Snapshot, BackupLocal> => readBackup(BACKUP, text)

// What the section of the settings says the file holds, matching
// `backupOf` of `update.ts`
export const BACKUP_TEXTS: BackupTexts = {
  includes: [
    'Where you are in every book, the chapters read and your bookmarks, the books of Google Drive and of your library folders',
    'The settings of the account: theme and font size, and the reader settings of this kind of device, phone or computer',
    'The settings of this device: its name, its layout, and the settings it keeps for itself',
    'How far the table of contents of each book was scrolled',
    'The books added from a URL, with their links',
    // The web release has neither
    ...(ON_WEB
      ? []
      : [
          'The library folders, and where new books go (a phone takes only where new books go)',
        ]),
    'Your profile, when you have a sync account',
  ],
  leavesOut: [
    'The books themselves, which stay where they are',
    'Your sync key, so a lost file never opens your account',
    'The connection of Google Drive, which stays as it is on each device',
    'The other devices of your sync account',
  ],
  // Not sealed with the key as a box is: whoever has the file reads it
  note: 'The file is not encrypted: keep it where you keep your own files. Only the library folders of the file that are on this computer are taken.',
}

const counted = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`

// What a file holds, in a few words for its dialog
export const backupSummary = (backup: EbookBackup): string[] => {
  const books = Object.values(backup.snapshot.books)
  const read = books.reduce(
    (sum, book) =>
      sum + Object.values(book.read).filter(([mark]) => mark === 1).length,
    0,
  )
  // Named, as a file may add any folder of this computer to the library:
  // the ones the app takes, absolute and each once (`backup_library`); a
  // phone takes none
  const folders = ON_PHONE
    ? []
    : [
        ...new Set(
          (backup.local.library?.folders ?? [])
            .filter((folder) => /^(\/|[A-Za-z]:\\)/.test(folder))
            .map((folder) => folder.replace(/(.)[\\/]+$/, '$1')),
        ),
      ]
  const bookmarks = books.reduce(
    (sum, book) => sum + bookmarkCount(book.bookmarks),
    0,
  )
  return [
    counted(books.length, 'book', 'books'),
    counted(read, 'chapter read', 'chapters read'),
    ...(bookmarks === 0 ? [] : [counted(bookmarks, 'bookmark', 'bookmarks')]),
    ...(folders.length === 0
      ? []
      : [
          `${counted(folders.length, 'library folder', 'library folders')} (${folders.map(folderText).join(', ')})`,
        ]),
    ...(Object.keys(backup.snapshot.settings.account).length > 0 ||
    backup.device !== null
      ? ['the settings']
      : []),
    ...(backup.snapshot.profile === null
      ? []
      : [`the profile ${backup.snapshot.profile.name}`]),
  ]
}
