/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as remote from 'reader-ui/sync/remote'

import { SALT } from './crypto'
import {
  SNAPSHOT_STEPS,
  SNAPSHOT_VERSION,
  type Snapshot,
  SnapshotCodec,
} from './snapshot'

// The sync server as the RSS reader talks to it: the client is shared
// (`reader-ui/sync/remote`), with the salt and the snapshot of this app

export { type Pushed } from 'reader-ui/sync/remote'
export type Pulled = remote.Pulled<Snapshot>

const serverOf = (base: string): remote.SyncServer<Snapshot> => ({
  url: base,
  salt: SALT,
  format: {
    codec: SnapshotCodec,
    version: SNAPSHOT_VERSION,
    steps: SNAPSHOT_STEPS,
  },
  newer: 'reload the page to update it',
})

export const pullSnapshot = (base: string, key: string): Promise<Pulled> =>
  remote.pullSnapshot(serverOf(base), key)

export const pushSnapshot = (
  base: string,
  key: string,
  snapshot: Snapshot,
  version: number | null,
): Promise<remote.Pushed> =>
  remote.pushSnapshot(serverOf(base), key, snapshot, version)

// Forgets what the server keeps for a key
export const deleteSnapshot = (base: string, key: string): Promise<void> =>
  remote.deleteSnapshot(serverOf(base), key)
