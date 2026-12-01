/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it, vi } from 'vitest'

import { memoryStore } from '../src/store'
import {
  ACCOUNT_GONE_NOTICE,
  type SyncEnv,
  type SyncModel,
  type SyncMsg,
  readKey,
  syncUpdate,
} from '../src/sync/sync'

const KEY = readKey('acid acorn abacus agent alarm album')
if (typeof KEY !== 'string') {
  throw new Error('not a key')
}

const ON: SyncModel = {
  _tag: 'KeyOn',
  key: KEY,
  showKey: false,
  copied: false,
  status: { _tag: 'Synced', at: 1 },
  replacing: false,
  joining: false,
  leaving: { _tag: 'None' },
}

// The environment of a test: what was deleted and cleared, with which
// notice
const envOf = () => {
  const env = {
    store: memoryStore(),
    deleteBox: vi.fn(() => Promise.resolve()),
    clearDevice: vi.fn((_notice: string | null) => Promise.resolve()),
  } satisfies SyncEnv
  return env
}

// Runs the messages in order, each command to its end, and every message a
// command sends after it
const run = async (env: SyncEnv, model: SyncModel, msgs: SyncMsg[]) => {
  let current = model
  const queue = [...msgs]
  while (queue.length > 0) {
    const msg = queue.shift() as SyncMsg
    const [next, cmd] = syncUpdate(msg, current, env)
    current = next
    cmd.execute((sent) => queue.push(sent))
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  return current
}

describe('leaving the account, as the device clears', () => {
  it('logs a device out and clears it with a notice when its account is gone', async () => {
    const env = envOf()
    const model = await run(env, ON, [{ _tag: 'AccountDeleted' }])
    expect(model).toMatchObject({
      _tag: 'Off',
      leaving: { _tag: 'Clearing', leave: 'AccountGone' },
    })
    expect(env.clearDevice).toHaveBeenCalledExactlyOnceWith(ACCOUNT_GONE_NOTICE)
  })

  it('keeps the key when clearing after the account is gone fails, so it is tried again from the card or at the next start', async () => {
    const env = envOf()
    env.clearDevice.mockImplementation(() => Promise.reject(new Error('busy')))
    env.store.write('sync:v1', { key: KEY })
    const model = await run(env, ON, [{ _tag: 'AccountDeleted' }])
    expect(model).toMatchObject({
      leaving: { _tag: 'Failed', leave: 'AccountGone', error: 'busy' },
    })
    expect(env.store.read('sync:v1')).not.toBeNull()
  })

  it('deletes the box, then clears with no notice', async () => {
    const env = envOf()
    env.store.write('sync:v1', { key: KEY })
    await run(env, ON, [
      { _tag: 'LeaveAsked', leave: 'DeleteAccount' },
      { _tag: 'LeaveConfirmed', anyway: false },
    ])
    expect(env.deleteBox).toHaveBeenCalledExactlyOnceWith(KEY)
    expect(env.clearDevice).toHaveBeenCalledExactlyOnceWith(null)
    expect(env.store.read('sync:v1')).toBeNull()
  })

  it('logs out after its last sync with no notice', async () => {
    const env = envOf()
    await run(env, ON, [
      { _tag: 'LeaveAsked', leave: 'LogOut' },
      { _tag: 'LeaveConfirmed', anyway: false },
      { _tag: 'SyncStarted' },
      { _tag: 'SyncSucceeded', at: 2 },
    ])
    expect(env.deleteBox).not.toHaveBeenCalled()
    expect(env.clearDevice).toHaveBeenCalledExactlyOnceWith(null)
  })

  it('ends a delete of this device whose answer was lost as Delete account', async () => {
    const env = envOf()
    env.store.write('sync:v1', { key: KEY })
    const failed: SyncModel = {
      ...ON,
      leaving: { _tag: 'Failed', leave: 'DeleteAccount', error: 'offline' },
    } as SyncModel
    const model = await run(env, failed, [{ _tag: 'AccountDeleted' }])
    expect(model).toMatchObject({
      _tag: 'Off',
      leaving: { _tag: 'Clearing', leave: 'DeleteAccount' },
    })
    expect(env.clearDevice).toHaveBeenCalledExactlyOnceWith(null)
    expect(env.store.read('sync:v1')).toBeNull()
  })

  it('logs out a device whose own log out failed, keeping the key until cleared', async () => {
    const env = envOf()
    env.store.write('sync:v1', { key: KEY })
    const failed: SyncModel = {
      ...ON,
      leaving: { _tag: 'Failed', leave: 'LogOut', error: 'busy' },
    } as SyncModel
    const model = await run(env, failed, [{ _tag: 'AccountDeleted' }])
    expect(model).toMatchObject({
      leaving: { _tag: 'Clearing', leave: 'AccountGone' },
    })
    expect(env.clearDevice).toHaveBeenCalledExactlyOnceWith(ACCOUNT_GONE_NOTICE)
    expect(env.store.read('sync:v1')).not.toBeNull()
  })

  it('lets a delete confirmed on a key still joining go on', async () => {
    const env = envOf()
    const deleting: SyncModel = {
      ...ON,
      joining: true,
      leaving: { _tag: 'Deleting' },
    } as SyncModel
    const model = await run(env, deleting, [{ _tag: 'AccountDeleted' }])
    expect(model).toMatchObject({
      _tag: 'KeyOn',
      leaving: { _tag: 'Deleting' },
    })
  })

  it('asks again once a sync goes well after a failed last sync', async () => {
    const env = envOf()
    const failed: SyncModel = {
      ...ON,
      leaving: { _tag: 'LastSyncFailed', error: 'offline' },
    } as SyncModel
    const model = await run(env, failed, [
      { _tag: 'SyncStarted' },
      { _tag: 'SyncSucceeded', at: 3 },
    ])
    expect(model).toMatchObject({
      status: { _tag: 'Synced', at: 3 },
      leaving: { _tag: 'Asking', leave: 'LogOut' },
    })
    expect(env.clearDevice).not.toHaveBeenCalled()
  })

  it('clears as asked a Log out confirmed on a key just joined', async () => {
    const env = envOf()
    const lastSync: SyncModel = {
      ...ON,
      joining: true,
      leaving: { _tag: 'LastSync' },
    } as SyncModel
    const model = await run(env, lastSync, [{ _tag: 'AccountDeleted' }])
    expect(model).toMatchObject({
      _tag: 'Off',
      leaving: { _tag: 'Clearing', leave: 'LogOut' },
    })
    expect(env.clearDevice).toHaveBeenCalledExactlyOnceWith(null)
  })
})
