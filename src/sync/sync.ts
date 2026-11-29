/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'
import { Cmd, Task } from 'tea-cup-fp'

import { deleteSnapshot } from './remote'
import { WORDS } from './words'

// Syncing between devices, a child TEA component: the sync key (turned on,
// shown, copied, joined with, turned off) and how the last sync went. The
// sync itself (pull, merge, push) is run by the page, which holds what is
// synced (`SyncNow` in `src/update.ts`); it tells this component when a
// sync starts and how it ends

const WORD_SET = new Set(WORDS)

export const KEY_WORDS = 6

// How syncing goes
export type SyncStatus =
  | { _tag: 'Idle' }
  | { _tag: 'Syncing' }
  | { _tag: 'Synced'; at: number }
  | { _tag: 'Failed'; error: string }

export type SyncModel =
  | {
      _tag: 'Off'
      // A key typed to join another device, and why it was refused
      joinKey: string
      joinError: string | null
    }
  | {
      _tag: 'KeyOn'
      key: string
      // Whether the key shows in full, and whether it was just copied
      showKey: boolean
      copied: boolean
      status: SyncStatus
      // Something changed during a sync: another one follows it
      again: boolean
      // Deleting what the server keeps, before turning off
      deleting: boolean
    }

export type SyncMsg =
  | { _tag: 'TurnOnKey' }
  | { _tag: 'KeyCreated'; key: string }
  | { _tag: 'JoinKeyChanged'; key: string }
  | { _tag: 'JoinSubmitted' }
  | { _tag: 'ToggleShowKey' }
  | { _tag: 'CopyKey' }
  | { _tag: 'Copied' }
  | { _tag: 'TurnOff' }
  // Forgets what the sync server keeps for the key, then turns off
  | { _tag: 'TurnOffAndDelete' }
  | { _tag: 'DeleteFailed'; error: string }
  // From the page, which runs the sync
  | { _tag: 'SyncStarted' }
  | { _tag: 'SyncQueued' }
  | { _tag: 'SyncSucceeded'; at: number }
  | { _tag: 'SyncFailed'; error: string }
  | { _tag: 'Saved' }

const StoredSyncCodec = t.type({ key: t.string })
const STORAGE_KEY = 'rss-reader:sync:v1'

const off: SyncModel = { _tag: 'Off', joinKey: '', joinError: null }

// A key turned on: shown when it was just created, hidden when it came in
const keyOn = (key: string, showKey = true): SyncModel => ({
  _tag: 'KeyOn',
  key,
  showKey,
  copied: false,
  status: { _tag: 'Idle' },
  again: false,
  deleting: false,
})

// A key as typed, words on one line and lower case, or why it is not one
export const readKey = (typed: string): string | { error: string } => {
  const words = typed
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w !== '')
  if (words.length !== KEY_WORDS) {
    return { error: `A sync key has ${KEY_WORDS} words` }
  }
  const unknown = words.find((word) => !WORD_SET.has(word))
  return unknown === undefined
    ? words.join('-')
    : { error: `"${unknown}" is not a word of a sync key` }
}

// A new key of `KEY_WORDS` words, each picked by `randomIndex` (a whole
// number from 0 up to the number of words, not included)
export const createKey = (randomIndex: (count: number) => number): string =>
  Array.from(
    { length: KEY_WORDS },
    () => WORDS[randomIndex(WORDS.length)] ?? 'abacus',
  ).join('-')

// A random whole number below `count`, from the random numbers of the
// browser, with no bias: a number past the last whole round of `count` is
// drawn again
const secureIndex = (count: number): number => {
  const limit = Math.floor(0x1_0000_0000 / count) * count
  const value = new Uint32Array(1)
  do {
    crypto.getRandomValues(value)
  } while ((value[0] ?? 0) >= limit)
  return (value[0] ?? 0) % count
}

export const decodeSync = (raw: string | null): SyncModel => {
  if (raw === null) {
    return off
  }
  try {
    const decoded = StoredSyncCodec.decode(JSON.parse(raw))
    if (!isRight(decoded)) {
      return off
    }
    const key = readKey(decoded.right.key)
    return typeof key === 'string' ? keyOn(key, false) : off
  } catch {
    return off
  }
}

export const initSync = (): SyncModel =>
  decodeSync(localStorage.getItem(STORAGE_KEY))

const saveCmd = (key: string | null): Cmd<SyncMsg> =>
  Task.attempt(
    Task.fromLambda(() =>
      key === null
        ? localStorage.removeItem(STORAGE_KEY)
        : localStorage.setItem(STORAGE_KEY, JSON.stringify({ key })),
    ),
    (): SyncMsg => ({ _tag: 'Saved' }),
  )

const createKeyCmd = (): Cmd<SyncMsg> =>
  Task.perform(
    Task.succeed(null).map((): SyncMsg => ({
      _tag: 'KeyCreated',
      key: createKey(secureIndex),
    })),
    (msg) => msg,
  )

const copyCmd = (key: string): Cmd<SyncMsg> =>
  Task.attempt(
    Task.fromPromise(() => navigator.clipboard.writeText(key)),
    (result) =>
      result.match<SyncMsg>(
        () => ({ _tag: 'Copied' }),
        // The key still shows, to copy by hand
        () => ({ _tag: 'Saved' }),
      ),
  )

const deleteCmd = (key: string): Cmd<SyncMsg> =>
  Task.attempt(
    Task.fromPromise(() => deleteSnapshot(import.meta.env.VITE_SYNC_URL, key)),
    (result) =>
      result.match<SyncMsg>(
        () => ({ _tag: 'TurnOff' }),
        (error: unknown) => ({
          _tag: 'DeleteFailed',
          error: error instanceof Error ? error.message : String(error),
        }),
      ),
  )

// A change of the status of a key turned on
const withStatus = (
  model: SyncModel,
  change: (on: Extract<SyncModel, { _tag: 'KeyOn' }>) => SyncModel,
): [SyncModel, Cmd<SyncMsg>] =>
  model._tag === 'KeyOn' ? [change(model), Cmd.none()] : [model, Cmd.none()]

export const syncUpdate = (
  msg: SyncMsg,
  model: SyncModel,
): [SyncModel, Cmd<SyncMsg>] => {
  switch (msg._tag) {
    case 'TurnOnKey':
      return [model, createKeyCmd()]
    case 'KeyCreated':
      return [keyOn(msg.key), saveCmd(msg.key)]
    case 'JoinKeyChanged':
      return model._tag === 'Off'
        ? [{ ...model, joinKey: msg.key, joinError: null }, Cmd.none()]
        : [model, Cmd.none()]
    case 'JoinSubmitted': {
      if (model._tag !== 'Off') {
        return [model, Cmd.none()]
      }
      const key = readKey(model.joinKey)
      return typeof key === 'string'
        ? [keyOn(key, false), saveCmd(key)]
        : [{ ...model, joinError: key.error }, Cmd.none()]
    }
    case 'ToggleShowKey':
      return model._tag === 'KeyOn'
        ? [{ ...model, showKey: !model.showKey }, Cmd.none()]
        : [model, Cmd.none()]
    case 'CopyKey':
      return model._tag === 'KeyOn'
        ? [model, copyCmd(model.key)]
        : [model, Cmd.none()]
    case 'Copied':
      return model._tag === 'KeyOn'
        ? [{ ...model, copied: true }, Cmd.none()]
        : [model, Cmd.none()]
    case 'TurnOff':
      return [off, saveCmd(null)]
    case 'TurnOffAndDelete':
      return model._tag === 'KeyOn'
        ? [{ ...model, deleting: true }, deleteCmd(model.key)]
        : [model, Cmd.none()]
    case 'DeleteFailed':
      return withStatus(model, (on) => ({
        ...on,
        deleting: false,
        status: { _tag: 'Failed', error: msg.error },
      }))
    case 'SyncStarted':
      return withStatus(model, (on) => ({
        ...on,
        status: { _tag: 'Syncing' },
        again: false,
      }))
    case 'SyncQueued':
      return withStatus(model, (on) => ({ ...on, again: true }))
    case 'SyncSucceeded':
      return withStatus(model, (on) => ({
        ...on,
        status: { _tag: 'Synced', at: msg.at },
      }))
    case 'SyncFailed':
      return withStatus(model, (on) => ({
        ...on,
        status: { _tag: 'Failed', error: msg.error },
        again: false,
      }))
    case 'Saved':
      return [model, Cmd.none()]
  }
}
