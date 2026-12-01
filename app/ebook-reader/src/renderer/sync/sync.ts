/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { clearDevice } from 'reader-ui/storage/clear'
import { type SyncServer, deleteSnapshot } from 'reader-ui/sync/remote'
import { type SyncEnv } from 'reader-ui/sync/sync'
import { type SyncTexts } from 'reader-ui/sync/view'

import { STORE } from '../app'
import { EBOOK_SCHEMA } from '../storage/schema'
import { SALT } from './salt'
import { SNAPSHOT_FORMAT, type Snapshot } from './snapshot'

// Sync in the ebook reader: the sync key, its sealing and the client of the
// sync server are the ones of the RSS reader (`reader-ui/sync`), with a
// salt of its own, so a key opens the box of the ebook reader and never the
// one of the RSS reader, even with the same words

export const SYNC_SERVER: SyncServer<Snapshot> = {
  url: import.meta.env.VITE_SYNC_URL,
  salt: SALT,
  format: SNAPSHOT_FORMAT,
  newer: 'update the app to read it',
}

// Log out and Delete account clear this device: what the app keeps here first
// (`resetDevice`: the connection of Google Drive kept here, never revoked,
// its list and copies of books, and `library.json` back to its default),
// then every `ebook-reader:` key, then the window starts again as new
// (`restart`, for the tests)
export const clearThisDevice = (
  notice: string | null,
  restart?: () => void,
): Promise<void> =>
  clearDevice({
    schema: EBOOK_SCHEMA,
    clearOthers: () => window.books.resetDevice(),
    notice,
    restart,
  })

// The key is kept as `ebook-reader:sync:v1`
export const SYNC_ENV: SyncEnv = {
  store: STORE,
  deleteBox: (key) => deleteSnapshot(SYNC_SERVER, key),
  clearDevice: (notice) => clearThisDevice(notice),
}

export const SYNC_TEXTS: SyncTexts = {
  carried:
    'your name and picture, and the places you reached and the chapters you read in your books of Google Drive',
  joinHelp:
    'Merge combines the places and chapters read of this device with the synced ones, on all your devices. Replace drops the ones of this device and takes only the synced ones.',
  replaceQuestion:
    'Replace the name and picture of this device, the places and chapters read of its books of Google Drive, and its connection of Google Drive, with the synced ones?',
  cleared:
    'your name and picture, the places and chapters read (the ones of books outside Google Drive are not synced, so they are lost), the connection of Google Drive and the copies of its books, the library settings, the theme, the layout and the reading settings. Your book files and your files in Google Drive stay',
}
