/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type Pushed } from './remote'
import {
  type SyncEnv,
  type SyncKey,
  type SyncModel,
  isSyncQueued,
  isSyncing,
  lastSyncedAt,
  syncUpdate,
} from './sync'

// When and how a sync runs, the same in every app: the app holds what is
// synced (it merges, applies and sends its own snapshot); these steps
// decide, on the sync model alone, whether to pull now, queue a sync
// after the one running, run the queued one, or pull again after a push
// refused by another device. Pure: the app runs the pull its step asks
// for

// A sync starts this long after the last change, so a burst of changes
// (reading one article or chapter after another) makes one sync
export const SYNC_DELAY_MS = 15 * 1000
// Now and then, and when the page comes back, a sync brings the changes of
// the other devices, unless one ran this recently
export const SYNC_EVERY_MS = 5 * 60 * 1000
export const SYNC_FRESH_MS = 60 * 1000

// The sync model after a step, and the key to pull with now, if any
export interface RunStep {
  sync: SyncModel
  pull: SyncKey | null
}

const told = (
  sync: SyncModel,
  env: SyncEnv,
  msg: Parameters<typeof syncUpdate>[0],
) => syncUpdate(msg, sync, env)[0]

// A sync asked for: pulled now, or queued after the one running; nothing
// with sync off
export const startRun = (sync: SyncModel, env: SyncEnv): RunStep => {
  if (sync._tag !== 'KeyOn') {
    return { sync, pull: null }
  }
  return isSyncing(sync)
    ? { sync: told(sync, env, { _tag: 'SyncQueued' }), pull: null }
    : { sync: told(sync, env, { _tag: 'SyncStarted' }), pull: sync.key }
}

// A sync over at `at`: the one queued meanwhile starts
export const finishRun = (
  sync: SyncModel,
  at: number,
  env: SyncEnv,
): RunStep => {
  const queued = isSyncQueued(sync)
  const done = told(sync, env, { _tag: 'SyncSucceeded', at })
  return queued ? startRun(done, env) : { sync: done, pull: null }
}

// A push answered: stored ends the sync, refused (another device wrote
// first) pulls again to merge with what it wrote
export const pushedRun = (
  sync: SyncModel,
  pushed: Pushed,
  at: number,
  env: SyncEnv,
): RunStep => {
  if (sync._tag !== 'KeyOn') {
    return { sync, pull: null }
  }
  return pushed._tag === 'Conflict'
    ? { sync, pull: sync.key }
    : finishRun(sync, at, env)
}

// Whether a tick at `at` (the timer, or the page coming back) starts a
// sync: not while one runs, nor soon after one ended well
export const isTickDue = (sync: SyncModel, at: number): boolean => {
  const syncedAt = lastSyncedAt(sync)
  const fresh = syncedAt !== null && at - syncedAt < SYNC_FRESH_MS
  return sync._tag === 'KeyOn' && !fresh && !isSyncing(sync)
}

// A failed sync in words: a fetch that could not reach the server says so
export const runErrorText = (error: unknown): string =>
  error instanceof TypeError
    ? 'Cannot reach the sync server'
    : error instanceof Error
      ? error.message
      : String(error)
