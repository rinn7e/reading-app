/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import { isRight } from 'fp-ts/Either'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as S from 'fp-ts/string'
import * as t from 'io-ts'
import { Cmd, Task } from 'tea-cup-fp'

import { type Store } from '../store'
import { WORDS } from './words'

// Syncing between devices, a child TEA component the apps share: the sync
// key (turned on, shown, copied, joined with, turned off) and how the last
// sync went. The sync itself (pull, merge, push) is run by the page of each
// app, which holds what is synced (`SyncNow` in its `update.ts`); it tells
// this component when a sync starts and how it ends

// Where an app keeps the key, and how it forgets its box on the server
export interface SyncEnv {
  // The key is kept as `sync:v1` of the store of the app
  store: Store
  // Forgets what the sync server keeps for a key (turn off and delete)
  deleteBox: (key: SyncKey) => Promise<void>
}

const WORD_SET = new Set(WORDS)

export const KEY_WORDS = 6

// A sync key that is one: made only here, by `readKey` from what was typed
// or kept, and by `createKey`, so a string that skipped them (and would
// sync to an address of its own) does not type check as a key. Reading it
// as a string stays free
declare class _SyncKeyBrand {
  private _syncKeyBrand(): void
}
export type SyncKey = string & _SyncKeyBrand

// How syncing goes
export type SyncStatus =
  | { _tag: 'Idle' }
  // `again`: something changed during the sync, another one follows it
  | { _tag: 'Syncing'; again: boolean }
  | { _tag: 'Synced'; at: number }
  | { _tag: 'Failed'; error: string }

// Deleting what the server keeps, before turning off. Apart from `status`,
// not one of its cases: a sync that started before the delete still runs,
// and its status still counts (a sync queued after it included)
export type Deletion =
  { _tag: 'None' } | { _tag: 'Deleting' } | { _tag: 'Failed'; error: string }

export type SyncModel =
  | {
      _tag: 'Off'
      // A key typed to join another device, and why it was refused
      joinKey: string
      joinError: string | null
      // Replace was pressed: it asks before it clears this device
      confirmReplace: boolean
    }
  | {
      _tag: 'KeyOn'
      key: SyncKey
      // Whether the key shows in full, and whether it was just copied
      showKey: boolean
      copied: boolean
      status: SyncStatus
      deletion: Deletion
      // Joined with Replace: the first pull replaces what this device keeps
      // with the synced data, instead of merging. Only then is anything
      // cleared, so a key that fails to pull loses nothing
      replacing: boolean
    }

export const SyncStatusEq: EqClass.Eq<SyncStatus> = EqClass.fromEquals(
  (x, y) => {
    switch (x._tag) {
      case 'Idle':
        return y._tag === 'Idle'
      case 'Syncing':
        return y._tag === 'Syncing' && x.again === y.again
      case 'Synced':
        return y._tag === 'Synced' && x.at === y.at
      case 'Failed':
        return y._tag === 'Failed' && x.error === y.error
    }
  },
)

export const DeletionEq: EqClass.Eq<Deletion> = EqClass.fromEquals((x, y) => {
  switch (x._tag) {
    case 'None':
    case 'Deleting':
      return y._tag === x._tag
    case 'Failed':
      return y._tag === 'Failed' && x.error === y.error
  }
})

type SyncOff = Extract<SyncModel, { _tag: 'Off' }>
type SyncKeyOn = Extract<SyncModel, { _tag: 'KeyOn' }>

const SyncOffEq: EqClass.Eq<SyncOff> = EqClass.struct<SyncOff>({
  _tag: S.Eq,
  joinKey: S.Eq,
  joinError: NullableEq(S.Eq),
  confirmReplace: B.Eq,
})

const SyncKeyOnEq: EqClass.Eq<SyncKeyOn> = EqClass.struct<SyncKeyOn>({
  _tag: S.Eq,
  key: S.Eq,
  showKey: B.Eq,
  copied: B.Eq,
  status: SyncStatusEq,
  deletion: DeletionEq,
  replacing: B.Eq,
})

export const SyncModelEq: EqClass.Eq<SyncModel> = EqClass.fromEquals((x, y) => {
  switch (x._tag) {
    case 'Off':
      return y._tag === 'Off' && SyncOffEq.equals(x, y)
    case 'KeyOn':
      return y._tag === 'KeyOn' && SyncKeyOnEq.equals(x, y)
  }
})

export type SyncMsg =
  | { _tag: 'TurnOnKey' }
  | { _tag: 'KeyCreated'; key: SyncKey }
  | { _tag: 'JoinKeyChanged'; key: string }
  // Merge keeps the data of this device, Replace clears it first
  | { _tag: 'JoinSubmitted'; replace: boolean }
  | { _tag: 'ReplaceAsked' }
  | { _tag: 'ReplaceCancelled' }
  // From the page, once the first pull replaced this device
  | { _tag: 'Replaced' }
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
const STORAGE_KEY = 'sync:v1'

const off: SyncModel = {
  _tag: 'Off',
  joinKey: '',
  joinError: null,
  confirmReplace: false,
}

// A key turned on: shown when it was just created, hidden when it came in
const keyOn = (key: SyncKey, showKey = true, replacing = false): SyncModel => ({
  _tag: 'KeyOn',
  key,
  showKey,
  copied: false,
  status: { _tag: 'Idle' },
  deletion: { _tag: 'None' },
  replacing,
})

// A key as people read and type it: its words, with spaces (it is kept with
// dashes, the spelling its keys are derived from)
export const keyText = (key: SyncKey): string => key.split('-').join(' ')

// A key as typed, words on one line and lower case, or why it is not one
export const readKey = (typed: string): SyncKey | { error: string } => {
  const words = typed
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w !== '')
  if (words.length !== KEY_WORDS) {
    return { error: `A sync key has ${KEY_WORDS} words` }
  }
  const unknown = words.find((word) => !WORD_SET.has(word))
  return unknown === undefined
    ? // The one place a typed key becomes a key: every word checked above
      (words.join('-') as SyncKey)
    : { error: `"${unknown}" is not a word of a sync key` }
}

// A new key of `KEY_WORDS` words, each picked by `randomIndex` (a whole
// number from 0 up to the number of words, not included)
export const createKey = (randomIndex: (count: number) => number): SyncKey =>
  // Made of the words of the list only, so it is a key
  Array.from(
    { length: KEY_WORDS },
    () => WORDS[randomIndex(WORDS.length)] ?? 'abacus',
  ).join('-') as SyncKey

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

export const initSync = (env: SyncEnv): SyncModel =>
  decodeSync(env.store.read(STORAGE_KEY))

const saveCmd = (env: SyncEnv, key: string | null): Cmd<SyncMsg> =>
  Task.attempt(
    Task.fromLambda(() =>
      key === null
        ? env.store.remove(STORAGE_KEY)
        : env.store.write(STORAGE_KEY, { key }),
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

const deleteCmd = (env: SyncEnv, key: SyncKey): Cmd<SyncMsg> =>
  Task.attempt(
    Task.fromPromise(() => env.deleteBox(key)),
    (result) =>
      result.match<SyncMsg>(
        () => ({ _tag: 'TurnOff' }),
        (error: unknown) => ({
          _tag: 'DeleteFailed',
          error: error instanceof Error ? error.message : String(error),
        }),
      ),
  )

type KeyOn = Extract<SyncModel, { _tag: 'KeyOn' }>

// A change of a key turned on
const withKeyOn = (
  model: SyncModel,
  change: (on: KeyOn) => KeyOn,
): [SyncModel, Cmd<SyncMsg>] =>
  model._tag === 'KeyOn' ? [change(model), Cmd.none()] : [model, Cmd.none()]

// A new status of the sync. The status line tells the latest news, so it
// takes the place of a delete that failed before
const withStatus = (on: KeyOn, status: SyncStatus): KeyOn => ({
  ...on,
  status,
  deletion: on.deletion._tag === 'Failed' ? { _tag: 'None' } : on.deletion,
})

// --- Reading the sync, for the page that runs it

export const isSyncing = (model: SyncModel): boolean =>
  model._tag === 'KeyOn' && model.status._tag === 'Syncing'

// Something changed during the sync running: another one follows it
export const isSyncQueued = (model: SyncModel): boolean =>
  model._tag === 'KeyOn' &&
  model.status._tag === 'Syncing' &&
  model.status.again

// When the last sync ended well, if the last one did
export const lastSyncedAt = (model: SyncModel): number | null =>
  model._tag === 'KeyOn' && model.status._tag === 'Synced'
    ? model.status.at
    : null

export const syncUpdate = (
  msg: SyncMsg,
  model: SyncModel,
  env: SyncEnv,
): [SyncModel, Cmd<SyncMsg>] => {
  switch (msg._tag) {
    case 'TurnOnKey':
      return [model, createKeyCmd()]
    case 'KeyCreated':
      return [keyOn(msg.key), saveCmd(env, msg.key)]
    case 'JoinKeyChanged':
      return model._tag === 'Off'
        ? [
            {
              ...model,
              joinKey: msg.key,
              joinError: null,
              confirmReplace: false,
            },
            Cmd.none(),
          ]
        : [model, Cmd.none()]
    case 'JoinSubmitted': {
      if (model._tag !== 'Off') {
        return [model, Cmd.none()]
      }
      const key = readKey(model.joinKey)
      return typeof key === 'string'
        ? [keyOn(key, false, msg.replace), saveCmd(env, key)]
        : [{ ...model, joinError: key.error }, Cmd.none()]
    }
    case 'ReplaceAsked': {
      if (model._tag !== 'Off') {
        return [model, Cmd.none()]
      }
      // A key that is not one is said at once, before asking
      const key = readKey(model.joinKey)
      return typeof key === 'string'
        ? [{ ...model, confirmReplace: true }, Cmd.none()]
        : [{ ...model, joinError: key.error }, Cmd.none()]
    }
    case 'ReplaceCancelled':
      return model._tag === 'Off'
        ? [{ ...model, confirmReplace: false }, Cmd.none()]
        : [model, Cmd.none()]
    case 'Replaced':
      return withKeyOn(model, (on) => ({ ...on, replacing: false }))
    case 'ToggleShowKey':
      return model._tag === 'KeyOn'
        ? [{ ...model, showKey: !model.showKey }, Cmd.none()]
        : [model, Cmd.none()]
    case 'CopyKey':
      return model._tag === 'KeyOn'
        ? [model, copyCmd(keyText(model.key))]
        : [model, Cmd.none()]
    case 'Copied':
      return model._tag === 'KeyOn'
        ? [{ ...model, copied: true }, Cmd.none()]
        : [model, Cmd.none()]
    case 'TurnOff':
      return [off, saveCmd(env, null)]
    case 'TurnOffAndDelete':
      return model._tag === 'KeyOn'
        ? [
            { ...model, deletion: { _tag: 'Deleting' } },
            deleteCmd(env, model.key),
          ]
        : [model, Cmd.none()]
    case 'DeleteFailed':
      return withKeyOn(model, (on) => ({
        ...on,
        deletion: { _tag: 'Failed', error: msg.error },
      }))
    case 'SyncStarted':
      return withKeyOn(model, (on) =>
        withStatus(on, { _tag: 'Syncing', again: false }),
      )
    case 'SyncQueued':
      return withKeyOn(model, (on) =>
        on.status._tag === 'Syncing'
          ? { ...on, status: { _tag: 'Syncing', again: true } }
          : on,
      )
    case 'SyncSucceeded':
      return withKeyOn(model, (on) =>
        withStatus(on, { _tag: 'Synced', at: msg.at }),
      )
    case 'SyncFailed':
      return withKeyOn(model, (on) =>
        withStatus(on, { _tag: 'Failed', error: msg.error }),
      )
    case 'Saved':
      return [model, Cmd.none()]
  }
}
