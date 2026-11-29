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
    const key = createKey(new Uint8Array([0, 1, 2, 3, 4, 5]))
    expect(key.split('-')).toHaveLength(KEY_WORDS)
    expect(readKey(key)).toBe(key)
  })

  it('turns on with a new key, shown, and turns off', () => {
    const on = step(off, {
      _tag: 'KeyCreated',
      key: 'acid-acorn-actor-agent-alarm-album',
    })
    expect(on).toMatchObject({ _tag: 'KeyOn', showKey: true })
    expect(step(on, { _tag: 'ToggleShowKey' })).toMatchObject({
      showKey: false,
    })
    expect(step(step(on, { _tag: 'Copied' }), { _tag: 'TurnOff' })).toEqual(off)
  })

  it('joins with the key of another device, read however it is typed', () => {
    const typed = step(off, {
      _tag: 'JoinKeyChanged',
      key: '  Acid acorn, ACTOR agent alarm album ',
    })
    expect(step(typed, { _tag: 'JoinSubmitted' })).toMatchObject({
      _tag: 'KeyOn',
      key: 'acid-acorn-actor-agent-alarm-album',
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
    expect(readKey('acid acorn actor agent alarm zzzz')).toEqual({
      error: '"zzzz" is not a word of a sync key',
    })
  })

  it('comes back as kept, hidden, and falls back to off', () => {
    expect(
      decodeSync(JSON.stringify({ key: 'acid-acorn-actor-agent-alarm-album' })),
    ).toMatchObject({ _tag: 'KeyOn', showKey: false })
    expect(decodeSync(JSON.stringify({ key: 'nope' }))).toEqual(off)
    expect(decodeSync(null)).toEqual(off)
  })
})
