/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { describe, expect, it } from 'vitest'

import {
  KEY_WORDS,
  type SyncModel,
  type SyncMsg,
  createKey,
  decodeSync,
  readKey,
  syncUpdate,
} from '../src/sync/sync'

const off: SyncModel = { _tag: 'Off', joinKey: '', joinError: null }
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
    const on = step(off, {
      _tag: 'KeyCreated',
      key: 'acid-acorn-abacus-agent-alarm-album',
    })
    expect(on).toMatchObject({ _tag: 'KeyOn', showKey: true })
    expect(step(on, { _tag: 'ToggleShowKey' })).toMatchObject({
      showKey: false,
    })
    expect(step(step(on, { _tag: 'Copied' }), { _tag: 'TurnOff' })).toEqual(off)
  })

  it('follows how the syncs of the page go', () => {
    const on = step(off, {
      _tag: 'KeyCreated',
      key: 'acid-acorn-abacus-agent-alarm-album',
    })
    const syncing = step(on, { _tag: 'SyncStarted' })
    expect(syncing).toMatchObject({ status: { _tag: 'Syncing' } })
    const queued = step(syncing, { _tag: 'SyncQueued' })
    expect(queued).toMatchObject({ again: true })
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

  it('joins with the key of another device, read however it is typed', () => {
    const typed = step(off, {
      _tag: 'JoinKeyChanged',
      key: '  Acid acorn, ABACUS agent alarm album ',
    })
    expect(step(typed, { _tag: 'JoinSubmitted' })).toMatchObject({
      _tag: 'KeyOn',
      key: 'acid-acorn-abacus-agent-alarm-album',
      showKey: false,
    })
  })

  it('refuses a key of the wrong length or with unknown words', () => {
    const short = step(
      step(off, { _tag: 'JoinKeyChanged', key: 'acid acorn' }),
      {
        _tag: 'JoinSubmitted',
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
