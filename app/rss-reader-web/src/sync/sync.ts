/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { clearDevice } from 'reader-ui/storage/clear'
import * as shared from 'reader-ui/sync/sync'
import { type Cmd } from 'tea-cup-fp'

import { STORE } from '../app'
import { clearDatabase } from '../storage/db'
import { RSS_SCHEMA } from '../storage/schema'
import { deleteSnapshot } from './remote'

// The sync key of the RSS reader: the component is shared
// (`reader-ui/sync/sync`), kept as `rss-reader:sync:v1`, and its box is
// deleted from the sync server of `VITE_SYNC_URL`

export {
  KEY_WORDS,
  type Leave,
  type Leaving,
  type SyncKey,
  type SyncModel,
  type SyncMsg,
  type SyncStatus,
  createKey,
  decodeSync,
  isLastSyncDue,
  isLeaving,
  isSyncQueued,
  isSyncing,
  keyText,
  lastSyncedAt,
  readKey,
} from 'reader-ui/sync/sync'

// Log out and Delete account clear this device: the database, then every `rss-reader:`
// key, then the page starts again as new (`restart`, for the tests)
export const clearThisDevice = (
  notice: string | null,
  restart?: () => void,
): Promise<void> =>
  clearDevice({
    schema: RSS_SCHEMA,
    clearOthers: clearDatabase,
    notice,
    restart,
  })

export const SYNC_ENV: shared.SyncEnv = {
  store: STORE,
  deleteBox: (key) => deleteSnapshot(import.meta.env.VITE_SYNC_URL, key),
  clearDevice: (notice) => clearThisDevice(notice),
}

export const initSync = (): shared.SyncModel => shared.initSync(SYNC_ENV)

export const syncUpdate = (
  msg: shared.SyncMsg,
  model: shared.SyncModel,
): [shared.SyncModel, Cmd<shared.SyncMsg>] =>
  shared.syncUpdate(msg, model, SYNC_ENV)
