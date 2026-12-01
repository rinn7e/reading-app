/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { memoryStore } from 'reader-ui/store'
import * as shared from 'reader-ui/sync/sync'
import { Cmd } from 'tea-cup-fp'
import { describe, expect, it } from 'vitest'

import {
  KEY_WORDS,
  SYNC_ENV,
  type SyncKey,
  type SyncModel,
  type SyncMsg,
  createKey,
  decodeSync,
  keyText,
  readKey,
  syncUpdate,
} from '../src/sync/sync'
import { keyOf } from './sync-key'

const off: SyncModel = {
  _tag: 'Off',
  joinKey: '',
  joinError: null,
  confirmReplace: false,
  leaving: { _tag: 'None' },
}

const KEY = keyOf('acid-acorn-abacus-agent-alarm-album')
const step = (model: SyncModel, msg: SyncMsg) => syncUpdate(msg, model)[0]

describe('the sync key', () => {
  it('is made of words picked by random numbers', () => {
    const picks = [0, 1, 2, 3, 4, 5]
    const key = createKey(() => picks.shift() ?? 0)
    expect(key).toBe('abacus-abdomen-abdominal-abide-abiding-ability')
    expect(key.split('-')).toHaveLength(KEY_WORDS)
    expect(readKey(key)).toBe(key)
  })

  it('turns on with a new key, shown, and turns off', () => {
    const on = step(off, { _tag: 'KeyCreated', key: KEY })
    expect(on).toMatchObject({ _tag: 'KeyOn', showKey: true })
    expect(step(on, { _tag: 'ToggleShowKey' })).toMatchObject({
      showKey: false,
    })
    expect(step(step(on, { _tag: 'Copied' }), { _tag: 'TurnOff' })).toEqual(off)
  })

  it('follows how the syncs of the page go', () => {
    const on = step(off, { _tag: 'KeyCreated', key: KEY })
    const syncing = step(on, { _tag: 'SyncStarted' })
    expect(syncing).toMatchObject({ status: { _tag: 'Syncing' } })
    const queued = step(syncing, { _tag: 'SyncQueued' })
    expect(queued).toMatchObject({ status: { _tag: 'Syncing', again: true } })
    // Only a sync running asks for another one after it
    expect(step(on, { _tag: 'SyncQueued' })).toEqual(on)
    expect(step(queued, { _tag: 'SyncSucceeded', at: 5 })).toMatchObject({
      status: { _tag: 'Synced', at: 5 },
    })
    expect(
      step(syncing, {
        _tag: 'SyncFailed',
        error: 'Cannot reach the sync server',
      }),
    ).toMatchObject({
      status: { _tag: 'Failed', error: 'Cannot reach the sync server' },
    })
  })

  it('keeps the sync running when a delete of the account fails', () => {
    const syncing = step(step(off, { _tag: 'KeyCreated', key: KEY }), {
      _tag: 'SyncStarted',
    })
    const asked = step(syncing, { _tag: 'LeaveAsked', leave: 'DeleteAccount' })
    const deleting = step(asked, { _tag: 'LeaveConfirmed', anyway: false })
    expect(deleting).toMatchObject({ leaving: { _tag: 'Deleting' } })
    const refused = step(deleting, { _tag: 'LeaveFailed', error: 'offline' })
    expect(refused).toMatchObject({
      status: { _tag: 'Syncing' },
      leaving: { _tag: 'Failed', leave: 'DeleteAccount', error: 'offline' },
    })
    // A delete under way outlasts the news of the sync
    expect(step(deleting, { _tag: 'SyncSucceeded', at: 4 })).toMatchObject({
      status: { _tag: 'Synced', at: 4 },
      leaving: { _tag: 'Deleting' },
    })
    // Tried again, it deletes again
    expect(
      step(refused, { _tag: 'LeaveConfirmed', anyway: false }),
    ).toMatchObject({ leaving: { _tag: 'Deleting' } })
  })

  it('joins with the key of another device, read however it is typed', () => {
    const typed = step(off, {
      _tag: 'JoinKeyChanged',
      key: '  Acid acorn, ABACUS agent alarm album ',
    })
    expect(
      step(typed, { _tag: 'JoinSubmitted', replace: false }),
    ).toMatchObject({
      _tag: 'KeyOn',
      key: 'acid-acorn-abacus-agent-alarm-album',
      showKey: false,
    })
  })

  it('asks before a join with Replace, after checking the key', () => {
    const bad = step(step(off, { _tag: 'JoinKeyChanged', key: 'acid acorn' }), {
      _tag: 'ReplaceAsked',
    })
    expect(bad).toMatchObject({ confirmReplace: false })
    const typed = step(off, {
      _tag: 'JoinKeyChanged',
      key: 'acid acorn abacus agent alarm album',
    })
    const asked = step(typed, { _tag: 'ReplaceAsked' })
    expect(asked).toMatchObject({ confirmReplace: true })
    expect(step(asked, { _tag: 'ReplaceCancelled' })).toMatchObject({
      confirmReplace: false,
    })
    // Typing again takes the question back
    expect(step(asked, { _tag: 'JoinKeyChanged', key: 'acid' })).toMatchObject({
      confirmReplace: false,
    })
    const joined = step(asked, { _tag: 'JoinSubmitted', replace: true })
    expect(joined).toMatchObject({ _tag: 'KeyOn', replacing: true })
    expect(step(joined, { _tag: 'Replaced' })).toMatchObject({
      replacing: false,
    })
  })

  it('asks before a log out, syncs once more, then clears', () => {
    const on = step(off, { _tag: 'KeyCreated', key: KEY })
    const asked = step(on, { _tag: 'LeaveAsked', leave: 'LogOut' })
    expect(asked).toMatchObject({
      _tag: 'KeyOn',
      leaving: { _tag: 'Asking', leave: 'LogOut' },
    })
    expect(step(asked, { _tag: 'LeaveCancelled' })).toMatchObject({
      leaving: { _tag: 'None' },
    })
    // The key can still be copied from the confirm
    expect(step(asked, { _tag: 'Copied' })).toMatchObject({
      copied: true,
      leaving: { _tag: 'Asking', leave: 'LogOut' },
    })
    // The page runs the last sync; nothing is cleared before it ends
    const [lastSync, none] = syncUpdate(
      { _tag: 'LeaveConfirmed', anyway: false },
      asked,
    )
    expect(lastSync).toMatchObject({ leaving: { _tag: 'LastSync' } })
    expect(none).toEqual(Cmd.none())
    const syncing = step(lastSync, { _tag: 'SyncStarted' })
    const [cleared, clearCmd] = syncUpdate(
      { _tag: 'SyncSucceeded', at: 3 },
      syncing,
    )
    expect(cleared).toMatchObject({
      leaving: { _tag: 'Clearing', leave: 'LogOut' },
    })
    expect(clearCmd).not.toEqual(Cmd.none())
    // Once clearing, nothing takes it back, turns off nor starts again
    expect(step(cleared, { _tag: 'LeaveCancelled' })).toEqual(cleared)
    expect(step(cleared, { _tag: 'TurnOff' })).toEqual(cleared)
    expect(
      step(cleared, { _tag: 'LeaveAsked', leave: 'DeleteAccount' }),
    ).toEqual(cleared)
    expect(step(cleared, { _tag: 'LeaveConfirmed', anyway: false })).toEqual(
      cleared,
    )
    // A failure says why, and can be confirmed again
    const failed = step(cleared, { _tag: 'LeaveFailed', error: 'blocked' })
    expect(failed).toMatchObject({
      leaving: { _tag: 'Failed', leave: 'LogOut', error: 'blocked' },
    })
  })

  it('waits for a sync queued during the last sync of a log out', () => {
    const asked = step(step(off, { _tag: 'KeyCreated', key: KEY }), {
      _tag: 'LeaveAsked',
      leave: 'LogOut',
    })
    const queued = step(
      step(step(asked, { _tag: 'LeaveConfirmed', anyway: false }), {
        _tag: 'SyncStarted',
      }),
      { _tag: 'SyncQueued' },
    )
    expect(step(queued, { _tag: 'SyncSucceeded', at: 3 })).toMatchObject({
      leaving: { _tag: 'LastSync' },
    })
    // A failed last sync clears nothing, and Log out anyway clears
    const failed = step(queued, { _tag: 'SyncFailed', error: 'offline' })
    expect(failed).toMatchObject({
      leaving: { _tag: 'LastSyncFailed', error: 'offline' },
    })
    expect(
      step(failed, { _tag: 'LeaveConfirmed', anyway: false }),
    ).toMatchObject({
      leaving: { _tag: 'LastSync' },
    })
    expect(
      step(failed, { _tag: 'LeaveConfirmed', anyway: true }),
    ).toMatchObject({
      leaving: { _tag: 'Clearing', leave: 'LogOut' },
    })
  })

  it('deletes the account, forgets the key, then clears this device', () => {
    const asked = step(step(off, { _tag: 'KeyCreated', key: KEY }), {
      _tag: 'LeaveAsked',
      leave: 'DeleteAccount',
    })
    const deleting = step(asked, { _tag: 'LeaveConfirmed', anyway: false })
    expect(deleting).toMatchObject({ leaving: { _tag: 'Deleting' } })
    const [deleted, cmd] = syncUpdate({ _tag: 'BoxDeleted' }, deleting)
    expect(deleted).toEqual({
      ...off,
      leaving: { _tag: 'Clearing', leave: 'DeleteAccount' },
    })
    expect(cmd).not.toEqual(Cmd.none())
    // Only the delete under way is answered
    expect(step(asked, { _tag: 'BoxDeleted' })).toEqual(asked)
  })

  it('deletes the account of a device with sync off by clearing it alone', () => {
    // Log out needs a key
    expect(step(off, { _tag: 'LeaveAsked', leave: 'LogOut' })).toEqual(off)
    const asked = step(off, { _tag: 'LeaveAsked', leave: 'DeleteAccount' })
    expect(asked).toMatchObject({
      _tag: 'Off',
      leaving: { _tag: 'Asking', leave: 'DeleteAccount' },
    })
    const clearing = step(asked, { _tag: 'LeaveConfirmed', anyway: false })
    expect(clearing).toMatchObject({
      leaving: { _tag: 'Clearing', leave: 'DeleteAccount' },
    })
    // Nothing else starts while it clears
    expect(step(clearing, { _tag: 'KeyCreated', key: KEY })).toEqual(clearing)
    const typed = step(clearing, {
      _tag: 'JoinKeyChanged',
      key: 'acid acorn abacus agent alarm album',
    })
    expect(step(typed, { _tag: 'JoinSubmitted', replace: false })).toEqual(
      typed,
    )
    expect(step(typed, { _tag: 'ReplaceAsked' })).toEqual(typed)
  })

  it('logs out and clears this device when another deleted the account', async () => {
    const on = step(off, { _tag: 'KeyCreated', key: KEY })
    const [gone, cmd] = syncUpdate({ _tag: 'AccountDeleted' }, on)
    expect(gone).toEqual({
      ...off,
      leaving: { _tag: 'Clearing', leave: 'AccountGone' },
    })
    expect(cmd).not.toEqual(Cmd.none())
    // With sync off, nothing more
    expect(step(off, { _tag: 'AccountDeleted' })).toEqual(off)
  })

  it('clears nothing when the key just joined belongs to a deleted account', () => {
    const typed = step(off, {
      _tag: 'JoinKeyChanged',
      key: 'acid acorn abacus agent alarm album',
    })
    for (const replace of [false, true]) {
      const joined = step(step(typed, { _tag: 'JoinSubmitted', replace }), {
        _tag: 'SyncStarted',
      })
      const [refused, cmd] = syncUpdate({ _tag: 'AccountDeleted' }, joined)
      // Back to the key as typed, with why: this device never was in that
      // account, so nothing of it is cleared
      expect(refused).toEqual({
        ...typed,
        joinError: 'The account of this sync key was deleted',
      })
      expect(cmd).not.toEqual(Cmd.none())
    }
    // Once a sync went well, the device is in the account
    const synced = step(
      step(step(typed, { _tag: 'JoinSubmitted', replace: false }), {
        _tag: 'SyncStarted',
      }),
      { _tag: 'SyncSucceeded', at: 2 },
    )
    expect(step(synced, { _tag: 'AccountDeleted' })).toMatchObject({
      leaving: { _tag: 'Clearing', leave: 'AccountGone' },
    })
  })

  it('remembers a key joined and not synced yet across a restart', () => {
    const typed = step(off, {
      _tag: 'JoinKeyChanged',
      key: 'acid acorn abacus agent alarm album',
    })
    const store = memoryStore()
    const env = { ...SYNC_ENV, store }
    const [, save] = shared.syncUpdate(
      { _tag: 'JoinSubmitted', replace: false },
      typed,
      env,
    )
    save.execute(() => undefined)
    const restarted = shared.initSync(env)
    expect(restarted).toMatchObject({ _tag: 'KeyOn', joining: true })
    // Still only refused after the restart
    expect(step(restarted, { _tag: 'AccountDeleted' })).toMatchObject({
      _tag: 'Off',
      joinError: 'The account of this sync key was deleted',
    })
    // A sync gone well saves it as a key of the account
    const [, saved] = shared.syncUpdate(
      { _tag: 'SyncSucceeded', at: 2 },
      restarted,
      env,
    )
    saved.execute(() => undefined)
    expect(shared.initSync(env)).toMatchObject({
      _tag: 'KeyOn',
      joining: false,
    })
  })

  it('lets a delete or clearing of this device go on when its account is gone', () => {
    const asked = step(step(off, { _tag: 'KeyCreated', key: KEY }), {
      _tag: 'LeaveAsked',
      leave: 'DeleteAccount',
    })
    const deleting = step(asked, { _tag: 'LeaveConfirmed', anyway: false })
    const syncing = step(deleting, { _tag: 'SyncStarted' })
    expect(step(syncing, { _tag: 'AccountDeleted' })).toEqual({
      ...deleting,
      status: { _tag: 'Idle' },
    })
    // A log out waiting for its last sync clears at once: nothing is left
    // to send
    const lastSync = step(
      step(step(off, { _tag: 'KeyCreated', key: KEY }), {
        _tag: 'LeaveAsked',
        leave: 'LogOut',
      }),
      { _tag: 'LeaveConfirmed', anyway: false },
    )
    expect(step(lastSync, { _tag: 'AccountDeleted' })).toEqual({
      ...off,
      leaving: { _tag: 'Clearing', leave: 'AccountGone' },
    })
  })

  it('asks one question at a time with sync off', () => {
    const typed = step(off, {
      _tag: 'JoinKeyChanged',
      key: 'acid acorn abacus agent alarm album',
    })
    const replace = step(typed, { _tag: 'ReplaceAsked' })
    expect(
      step(replace, { _tag: 'LeaveAsked', leave: 'DeleteAccount' }),
    ).toMatchObject({
      confirmReplace: false,
      leaving: { _tag: 'Asking', leave: 'DeleteAccount' },
    })
    expect(
      step(step(typed, { _tag: 'LeaveAsked', leave: 'DeleteAccount' }), {
        _tag: 'ReplaceAsked',
      }),
    ).toMatchObject({ confirmReplace: true, leaving: { _tag: 'None' } })
  })

  it('reads a key as words with spaces, the way it is copied', () => {
    expect(keyText(keyOf('acid-acorn-abacus-agent-alarm-album'))).toBe(
      'acid acorn abacus agent alarm album',
    )
  })

  it('is a key only when its owner made it', () => {
    // @ts-expect-error a string that skipped `readKey` is not a key
    const unchecked: SyncKey = 'acid-acorn'
    expect(readKey(unchecked)).toEqual({
      error: `A sync key has ${KEY_WORDS} words`,
    })
  })

  it('refuses a key of the wrong length or with unknown words', () => {
    const short = step(
      step(off, { _tag: 'JoinKeyChanged', key: 'acid acorn' }),
      {
        _tag: 'JoinSubmitted',
        replace: false,
      },
    )
    expect(short).toMatchObject({
      joinError: `A sync key has ${KEY_WORDS} words`,
    })
    expect(readKey('acid acorn abacus agent alarm zzzz')).toEqual({
      error: '"zzzz" is not a word of a sync key',
    })
  })

  it('comes back as kept, hidden, and falls back to off', () => {
    expect(
      decodeSync(
        JSON.stringify({ key: 'acid-acorn-abacus-agent-alarm-album' }),
      ),
    ).toMatchObject({ _tag: 'KeyOn', showKey: false })
    expect(decodeSync(JSON.stringify({ key: 'nope' }))).toEqual(off)
    expect(decodeSync(null)).toEqual(off)
  })
})
