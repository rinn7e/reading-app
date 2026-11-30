/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
  type SyncKeys,
  deriveSyncKeys as deriveWithSalt,
} from 'reader-ui/sync/crypto'

// The keys of a sync key of the RSS reader: the derivation and the sealing
// are shared (`reader-ui/sync/crypto`), the salt is the own of this app, so
// its keys open only its boxes

export { open, seal, sha256Hex, type SyncKeys } from 'reader-ui/sync/crypto'

// Fixed for every user, and never changed: a new salt would move every box
export const SALT = 'rss-reader-sync-v1'

export const deriveSyncKeys = (key: string): Promise<SyncKeys> =>
  deriveWithSalt(key, SALT)
