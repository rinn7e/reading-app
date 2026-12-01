/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { Cmd } from 'tea-cup-fp'
import { describe, expect, it } from 'vitest'

import { memoryStore } from '../src/store'
import {
  SYNC_FRESH_MS,
  finishRun,
  isTickDue,
  pushedRun,
  runErrorText,
  startRun,
} from '../src/sync/run'
import { type SyncEnv, type SyncModel, readKey } from '../src/sync/sync'

const KEY = readKey('acid acorn abacus agent alarm album')
if (typeof KEY !== 'string') {
  throw new Error('not a key')
}
const ENV: SyncEnv = {
  store: memoryStore(),
  deleteBox: () => Promise.resolve(),
  clearDevice: () => Promise.resolve(),
}
const OFF: SyncModel = {
  _tag: 'Off',
  joinKey: '',
  joinError: null,
  confirmReplace: false,
  leaving: { _tag: 'None' },
}
const on = (
  status: Extract<SyncModel, { _tag: 'KeyOn' }>['status'],
): SyncModel => ({
  _tag: 'KeyOn',
  key: KEY,
  showKey: false,
  copied: false,
  status,
  replacing: false,
  joining: false,
  leaving: { _tag: 'None' },
})

describe('the sync run', () => {
  it('pulls with the key when a sync starts, and nothing with sync off', () => {
    expect(startRun(OFF, ENV)).toMatchObject({ sync: OFF, pull: null })
    expect(startRun(on({ _tag: 'Idle' }), ENV)).toMatchObject({
      sync: on({ _tag: 'Syncing', again: false }),
      pull: KEY,
    })
  })

  it('queues a sync asked for while one runs, and runs it once that one ends', () => {
    const queued = startRun(on({ _tag: 'Syncing', again: false }), ENV)
    expect(queued).toMatchObject({
      sync: on({ _tag: 'Syncing', again: true }),
      pull: null,
    })
    expect(finishRun(queued.sync, 5, ENV)).toMatchObject({
      sync: on({ _tag: 'Syncing', again: false }),
      pull: KEY,
    })
    expect(
      finishRun(on({ _tag: 'Syncing', again: false }), 5, ENV),
    ).toMatchObject({
      sync: on({ _tag: 'Synced', at: 5 }),
      pull: null,
    })
  })

  it('pulls again when another device wrote first, and ends once stored', () => {
    const syncing = on({ _tag: 'Syncing', again: false })
    expect(pushedRun(syncing, { _tag: 'Conflict' }, 5, ENV)).toMatchObject({
      sync: syncing,
      pull: KEY,
    })
    expect(
      pushedRun(syncing, { _tag: 'Stored', version: 2 }, 5, ENV),
    ).toMatchObject({
      sync: on({ _tag: 'Synced', at: 5 }),
      pull: null,
    })
    // Turned off meanwhile: nothing more
    expect(pushedRun(OFF, { _tag: 'Conflict' }, 5, ENV)).toMatchObject({
      sync: OFF,
      pull: null,
    })
  })

  it('starts no sync while the box is deleted or this device cleared', () => {
    const leaving = (tag: 'Deleting' | 'Clearing'): SyncModel =>
      ({
        ...on({ _tag: 'Synced', at: 1 }),
        leaving:
          tag === 'Deleting'
            ? { _tag: 'Deleting' }
            : { _tag: 'Clearing', leave: 'DeleteAccount' },
      }) as SyncModel
    for (const sync of [leaving('Deleting'), leaving('Clearing')]) {
      expect(startRun(sync, ENV)).toMatchObject({ sync, pull: null })
    }
    // The last sync of a Log out runs
    const lastSync = {
      ...on({ _tag: 'Synced', at: 1 }),
      leaving: { _tag: 'LastSync' },
    } as SyncModel
    expect(startRun(lastSync, ENV).pull).toBe(KEY)
  })

  it('asks for the clearing once the last sync of a log out ends', () => {
    const lastSync: SyncModel = {
      ...on({ _tag: 'Syncing', again: false }),
      leaving: { _tag: 'LastSync' },
    } as SyncModel
    const done = finishRun(lastSync, 5, ENV)
    expect(done.sync).toMatchObject({
      leaving: { _tag: 'Clearing', leave: 'LogOut' },
    })
    expect(done.cmd).not.toEqual(Cmd.none())
    // Any other sync asks for nothing more
    expect(
      finishRun(on({ _tag: 'Syncing', again: false }), 5, ENV).cmd,
    ).toEqual(Cmd.none())
  })

  it('starts on a tick unless a sync runs or one ended a moment ago', () => {
    expect(isTickDue(OFF, 0)).toBe(false)
    expect(isTickDue(on({ _tag: 'Idle' }), 0)).toBe(true)
    expect(isTickDue(on({ _tag: 'Syncing', again: false }), 0)).toBe(false)
    const synced = on({ _tag: 'Synced', at: 1000 })
    expect(isTickDue(synced, 1000 + SYNC_FRESH_MS - 1)).toBe(false)
    expect(isTickDue(synced, 1000 + SYNC_FRESH_MS)).toBe(true)
    expect(isTickDue(on({ _tag: 'Failed', error: 'offline' }), 0)).toBe(true)
  })

  it('says when the server cannot be reached', () => {
    expect(runErrorText(new TypeError('Load failed'))).toBe(
      'Cannot reach the sync server',
    )
    expect(
      runErrorText(new Error('The sync server refused to store: 413')),
    ).toBe('The sync server refused to store: 413')
  })
})
