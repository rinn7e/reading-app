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
import { showToastCmd } from '../toast/toast'
import { WORDS } from './words'

// Syncing between devices, a child TEA component the apps share: the sync
// key, which is the account (created, shown, copied, joined with, turned
// off; the page makes or takes the profile of the account with it), how the last
// sync went, and leaving the account on this device: Log out, or Delete
// account. The sync itself (pull, merge, push) is run by the page of each
// app, which holds what is synced (`SyncNow` in its `update.ts`); it tells
// this component when a sync starts and how it ends

// Where an app keeps the key, and how it forgets its box on the server
export interface SyncEnv {
  // The key is kept as `sync:v1` of the store of the app
  store: Store
  // Forgets what the sync server keeps for a key (Delete account)
  deleteBox: (key: SyncKey) => Promise<void>
  // Clears everything the app keeps on this device, then reloads the page
  // as on a first start (Log out, Delete account after the box is deleted,
  // and the account deleted on another device), which says `notice` once.
  // It never touches the server
  clearDevice: (notice: string | null) => Promise<void>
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

// Leaving the account on this device. Log out (sync on): this device is
// cleared, and the box stays on the server for the other devices of the
// key. Delete account: with sync on the box is deleted from the server
// first, so every device loses the account, then this device is cleared
// the same way; with sync off (no account, nothing on the server) this
// device is cleared. `AccountGone`: the account was deleted on another device, so
// this one is logged out and cleared too, and says so once it starts again
export type Leave = 'LogOut' | 'DeleteAccount' | 'AccountGone'

// What a device whose account was deleted on another one says once it
// starts again, cleared
export const ACCOUNT_GONE_ERROR = 'The account of this sync key was deleted'

export const ACCOUNT_GONE_NOTICE =
  'The account of this sync key was deleted on another device.'

// Asked first (a confirm that says what goes), then: Log out runs one last
// sync, so nothing changed here is lost (`LastSync`, the page runs it),
// Delete account with a key deletes the box (`Deleting`), and both clear
// this device (`Clearing`) until the page restarts; or why it failed: the
// last sync (`LastSyncFailed`, after which the user may log out anyway) or
// the delete or clearing (`Failed`).
// Apart from `status`, not one of its cases: a sync that started before
// still runs, and its status still counts
export type Leaving =
  | { _tag: 'None' }
  | { _tag: 'Asking'; leave: Leave }
  | { _tag: 'LastSync' }
  | { _tag: 'Deleting' }
  | { _tag: 'Clearing'; leave: Leave }
  | { _tag: 'LastSyncFailed'; error: string }
  | { _tag: 'Failed'; leave: Leave; error: string }

export type SyncModel =
  | {
      _tag: 'Off'
      // A key typed to join another device, and why it was refused
      joinKey: string
      joinError: string | null
      // Replace was pressed: it asks before it clears this device
      confirmReplace: boolean
      leaving: Leaving
    }
  | {
      _tag: 'KeyOn'
      key: SyncKey
      // Whether the key shows in full, and whether it was just copied
      showKey: boolean
      copied: boolean
      status: SyncStatus
      // Joined with Replace: the first pull replaces what this device keeps
      // with the synced data, instead of merging. Only then is anything
      // cleared, so a key that fails to pull loses nothing
      replacing: boolean
      // Joined on this page and not synced yet: the device is not in the
      // account of the key until a sync goes well, so a deleted account
      // only refuses the key and clears nothing
      joining: boolean
      leaving: Leaving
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

export const LeavingEq: EqClass.Eq<Leaving> = EqClass.fromEquals((x, y) => {
  switch (x._tag) {
    case 'None':
    case 'LastSync':
    case 'Deleting':
      return y._tag === x._tag
    case 'Asking':
    case 'Clearing':
      return y._tag === x._tag && x.leave === y.leave
    case 'LastSyncFailed':
      return y._tag === 'LastSyncFailed' && x.error === y.error
    case 'Failed':
      return y._tag === 'Failed' && x.leave === y.leave && x.error === y.error
  }
})

type SyncOff = Extract<SyncModel, { _tag: 'Off' }>
type SyncKeyOn = Extract<SyncModel, { _tag: 'KeyOn' }>

const SyncOffEq: EqClass.Eq<SyncOff> = EqClass.struct<SyncOff>({
  _tag: S.Eq,
  joinKey: S.Eq,
  joinError: NullableEq(S.Eq),
  confirmReplace: B.Eq,
  leaving: LeavingEq,
})

const SyncKeyOnEq: EqClass.Eq<SyncKeyOn> = EqClass.struct<SyncKeyOn>({
  _tag: S.Eq,
  key: S.Eq,
  showKey: B.Eq,
  copied: B.Eq,
  status: SyncStatusEq,
  replacing: B.Eq,
  joining: B.Eq,
  leaving: LeavingEq,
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
  // Create sync account: a new key, with the profile the page makes
  | { _tag: 'CreateAccount' }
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
  // The clipboard refused the key: a toast says why, and where to show the
  // key to copy it by hand
  | { _tag: 'CopyFailed'; error: string }
  | { _tag: 'TurnOff' }
  // Log out or Delete account: asked, cancelled, confirmed (`anyway`: a
  // Log out whose last sync failed clears with no sync), the box deleted
  // from the server (Delete account with sync on), and why it failed
  | { _tag: 'LeaveAsked'; leave: Leave }
  | { _tag: 'LeaveCancelled' }
  | { _tag: 'LeaveConfirmed'; anyway: boolean }
  | { _tag: 'BoxDeleted' }
  | { _tag: 'LeaveFailed'; error: string }
  // From the page, when it cannot run the last sync of a Log out (nothing
  // read yet, so nothing of this device to send)
  | { _tag: 'LastSyncSkipped' }
  // From the page: the server says the account of the key was deleted
  // (`AccountDeletedError`)
  | { _tag: 'AccountDeleted' }
  // From the page, which runs the sync
  | { _tag: 'SyncStarted' }
  | { _tag: 'SyncQueued' }
  | { _tag: 'SyncSucceeded'; at: number }
  | { _tag: 'SyncFailed'; error: string }
  | { _tag: 'Saved' }

// `joining`: kept until the first sync goes well (a restart meanwhile
// keeps refusing the key of a deleted account rather than clearing)
const StoredSyncCodec = t.intersection([
  t.type({ key: t.string }),
  t.partial({ joining: t.boolean }),
])
const STORAGE_KEY = 'sync:v1'

const off: SyncModel = {
  _tag: 'Off',
  joinKey: '',
  joinError: null,
  confirmReplace: false,
  leaving: { _tag: 'None' },
}

// A key turned on: shown when it was just created, hidden when it came in
const keyOn = (
  key: SyncKey,
  showKey = true,
  replacing = false,
  joining = false,
): SyncModel => ({
  _tag: 'KeyOn',
  key,
  showKey,
  copied: false,
  status: { _tag: 'Idle' },
  replacing,
  joining,
  leaving: { _tag: 'None' },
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
    return typeof key === 'string'
      ? keyOn(key, false, false, decoded.right.joining === true)
      : off
  } catch {
    return off
  }
}

export const initSync = (env: SyncEnv): SyncModel =>
  decodeSync(env.store.read(STORAGE_KEY))

const saveCmd = (
  env: SyncEnv,
  key: string | null,
  joining = false,
): Cmd<SyncMsg> =>
  Task.attempt(
    Task.fromLambda(() =>
      key === null
        ? env.store.remove(STORAGE_KEY)
        : env.store.write(STORAGE_KEY, joining ? { key, joining } : { key }),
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
        (error: unknown) => ({
          _tag: 'CopyFailed',
          error: error instanceof Error ? error.message : String(error),
        }),
      ),
  )

const leaveFailed = (error: unknown): SyncMsg => ({
  _tag: 'LeaveFailed',
  error: error instanceof Error ? error.message : String(error),
})

// Deletes the box of the key from the server (Delete account), before this
// device is cleared
const deleteCmd = (env: SyncEnv, key: SyncKey): Cmd<SyncMsg> =>
  Task.attempt(
    Task.fromPromise(() => env.deleteBox(key)),
    (result) =>
      result.match<SyncMsg>(() => ({ _tag: 'BoxDeleted' }), leaveFailed),
  )

// Clears this device, the one way Log out and Delete account share: the
// page restarts once it is done, so only a failure comes back
const clearCmd = (env: SyncEnv, leave: Leave): Cmd<SyncMsg> =>
  Task.attempt(
    Task.fromPromise(() =>
      env.clearDevice(leave === 'AccountGone' ? ACCOUNT_GONE_NOTICE : null),
    ),
    (result) => result.match<SyncMsg>(() => ({ _tag: 'Saved' }), leaveFailed),
  )

const withLeaving = (model: SyncModel, leaving: Leaving): SyncModel =>
  model._tag === 'Off'
    ? { ...model, leaving, confirmReplace: false }
    : { ...model, leaving }

// Log out or Delete account confirmed, and not failed: the card waits
export const isLeaving = (model: SyncModel): boolean => {
  switch (model.leaving._tag) {
    case 'LastSync':
    case 'Deleting':
    case 'Clearing':
      return true
    case 'None':
    case 'Asking':
    case 'LastSyncFailed':
    case 'Failed':
      return false
  }
}

// Log out waits for its last sync, which the page runs (`startRun`)
export const isLastSyncDue = (model: SyncModel): boolean =>
  model.leaving._tag === 'LastSync'

// The action running, for a failure to name
const runningLeave = (leaving: Leaving): Leave | null => {
  switch (leaving._tag) {
    case 'LastSync':
      return 'LogOut'
    case 'Deleting':
      return 'DeleteAccount'
    case 'Clearing':
      return leaving.leave
    case 'None':
    case 'Asking':
    case 'LastSyncFailed':
    case 'Failed':
      return null
  }
}

const clearing = (
  model: SyncModel,
  leave: Leave,
  env: SyncEnv,
): [SyncModel, Cmd<SyncMsg>] => [
  withLeaving(model, { _tag: 'Clearing', leave }),
  clearCmd(env, leave),
]

type KeyOn = Extract<SyncModel, { _tag: 'KeyOn' }>

// A change of a key turned on
const withKeyOn = (
  model: SyncModel,
  change: (on: KeyOn) => KeyOn,
): [SyncModel, Cmd<SyncMsg>] =>
  model._tag === 'KeyOn' ? [change(model), Cmd.none()] : [model, Cmd.none()]

const withStatus = (on: KeyOn, status: SyncStatus): KeyOn => ({
  ...on,
  status,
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

// The server says the account of the key was deleted, on another device
// (or by this one, still deleting it)
const accountDeleted = (
  model: SyncModel,
  env: SyncEnv,
): [SyncModel, Cmd<SyncMsg>] => {
  if (model._tag !== 'KeyOn') {
    return [model, Cmd.none()]
  }
  switch (model.leaving._tag) {
    // This device deletes it, or is being cleared: that goes on, and the
    // sync that found it gone is over
    case 'Deleting':
    case 'Clearing':
      return [withStatus(model, { _tag: 'Idle' }), Cmd.none()]
    // A delete of this device whose answer was lost: the account is gone,
    // as asked, so it ends as Delete account
    case 'Failed':
      if (model.leaving.leave === 'DeleteAccount') {
        return [
          { ...off, leaving: { _tag: 'Clearing', leave: 'DeleteAccount' } },
          Cmd.batch([saveCmd(env, null), clearCmd(env, 'DeleteAccount')]),
        ]
      }
      return accountGone(model, env)
    // A Log out confirmed, waiting for its last sync: nothing is left to
    // send, so it clears as it was asked, even on a key just joined
    case 'LastSync':
      return model.joining
        ? [
            { ...off, leaving: { _tag: 'Clearing', leave: 'LogOut' } },
            Cmd.batch([saveCmd(env, null), clearCmd(env, 'LogOut')]),
          ]
        : accountGone(model, env)
    case 'None':
    case 'Asking':
    case 'LastSyncFailed':
      return accountGone(model, env)
  }
}

// The account deleted on another device. A key just joined: this device was
// never in that account, so only the key is refused. Else it is logged out
// as Log out does, with nothing left to send: cleared, and saying why once
// it starts again. The key stays until the clearing removes it, so a
// clearing that fails is tried again from the card (Try again) or at the
// next start, whose sync finds the account gone again (the server refuses
// every write to it meanwhile)
const accountGone = (
  model: Extract<SyncModel, { _tag: 'KeyOn' }>,
  env: SyncEnv,
): [SyncModel, Cmd<SyncMsg>] =>
  model.joining
    ? [
        { ...off, joinKey: keyText(model.key), joinError: ACCOUNT_GONE_ERROR },
        saveCmd(env, null),
      ]
    : [
        { ...off, leaving: { _tag: 'Clearing', leave: 'AccountGone' } },
        clearCmd(env, 'AccountGone'),
      ]

export const syncUpdate = (
  msg: SyncMsg,
  model: SyncModel,
  env: SyncEnv,
): [SyncModel, Cmd<SyncMsg>] => {
  switch (msg._tag) {
    case 'CreateAccount':
      return isLeaving(model) ? [model, Cmd.none()] : [model, createKeyCmd()]
    case 'KeyCreated':
      // A key made while this device is being cleared would be cleared too
      return isLeaving(model)
        ? [model, Cmd.none()]
        : [keyOn(msg.key), saveCmd(env, msg.key)]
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
      if (model._tag !== 'Off' || isLeaving(model)) {
        return [model, Cmd.none()]
      }
      const key = readKey(model.joinKey)
      return typeof key === 'string'
        ? [keyOn(key, false, msg.replace, true), saveCmd(env, key, true)]
        : [{ ...model, joinError: key.error }, Cmd.none()]
    }
    case 'ReplaceAsked': {
      if (model._tag !== 'Off' || isLeaving(model)) {
        return [model, Cmd.none()]
      }
      // A key that is not one is said at once, before asking
      const key = readKey(model.joinKey)
      return typeof key === 'string'
        ? [
            { ...model, confirmReplace: true, leaving: { _tag: 'None' } },
            Cmd.none(),
          ]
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
    case 'CopyFailed':
      return [
        model,
        showToastCmd(
          `Could not copy the key (${msg.error}): show the key in the Sync section to copy it by hand`,
          'Failed',
        ),
      ]
    case 'TurnOff':
      return isLeaving(model) ? [model, Cmd.none()] : [off, saveCmd(env, null)]
    case 'LeaveAsked':
      // Log out needs a key; nothing is asked again once it runs
      return isLeaving(model) ||
        (model._tag === 'Off' && msg.leave === 'LogOut')
        ? [model, Cmd.none()]
        : [withLeaving(model, { _tag: 'Asking', leave: msg.leave }), Cmd.none()]
    case 'LeaveCancelled':
      return isLeaving(model)
        ? [model, Cmd.none()]
        : [withLeaving(model, { _tag: 'None' }), Cmd.none()]
    case 'LeaveConfirmed': {
      if (model.leaving._tag === 'LastSyncFailed') {
        return msg.anyway
          ? clearing(model, 'LogOut', env)
          : [withLeaving(model, { _tag: 'LastSync' }), Cmd.none()]
      }
      if (model.leaving._tag !== 'Asking' && model.leaving._tag !== 'Failed') {
        return [model, Cmd.none()]
      }
      const leave = model.leaving.leave
      if (model._tag === 'Off') {
        // The account is only on this device
        return clearing(model, leave, env)
      }
      if (leave === 'DeleteAccount') {
        return [
          withLeaving(model, { _tag: 'Deleting' }),
          deleteCmd(env, model.key),
        ]
      }
      // Log out runs one last sync first, so nothing changed here is lost
      return [withLeaving(model, { _tag: 'LastSync' }), Cmd.none()]
    }
    case 'BoxDeleted':
      // The account is gone: the key is forgotten here at once, so even a
      // clearing that fails never syncs a new box with it, then this device
      // is cleared as Log out clears it
      return model._tag === 'KeyOn' && model.leaving._tag === 'Deleting'
        ? [
            { ...off, leaving: { _tag: 'Clearing', leave: 'DeleteAccount' } },
            Cmd.batch([saveCmd(env, null), clearCmd(env, 'DeleteAccount')]),
          ]
        : [model, Cmd.none()]
    case 'AccountDeleted':
      return accountDeleted(model, env)
    case 'LastSyncSkipped':
      return model.leaving._tag === 'LastSync'
        ? clearing(model, 'LogOut', env)
        : [model, Cmd.none()]
    case 'LeaveFailed': {
      const leave = runningLeave(model.leaving)
      return leave === null
        ? [model, Cmd.none()]
        : [
            withLeaving(model, { _tag: 'Failed', leave, error: msg.error }),
            Cmd.none(),
          ]
    }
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
    case 'SyncSucceeded': {
      if (model._tag !== 'KeyOn') {
        return [model, Cmd.none()]
      }
      // The last sync of a Log out is over unless another one was queued
      // after it (something changed meanwhile): then this device is cleared
      const last =
        model.leaving._tag === 'LastSync' &&
        !(model.status._tag === 'Syncing' && model.status.again)
      const synced: SyncModel = {
        ...withStatus(model, { _tag: 'Synced', at: msg.at }),
        joining: false,
        // A failed last sync of a Log out is behind: the question again
        leaving:
          model.leaving._tag === 'LastSyncFailed'
            ? { _tag: 'Asking', leave: 'LogOut' }
            : model.leaving,
      }
      const [next, cmd]: [SyncModel, Cmd<SyncMsg>] = last
        ? clearing(synced, 'LogOut', env)
        : [synced, Cmd.none()]
      // A key just joined is a key of the account now
      return [
        next,
        model.joining ? Cmd.batch([cmd, saveCmd(env, model.key)]) : cmd,
      ]
    }
    case 'SyncFailed':
      return withKeyOn(model, (on) => ({
        ...withStatus(on, { _tag: 'Failed', error: msg.error }),
        // The last sync of a Log out failed: nothing is cleared, and the
        // user may try again or log out anyway
        leaving:
          on.leaving._tag === 'LastSync'
            ? { _tag: 'LastSyncFailed', error: msg.error }
            : on.leaving,
      }))
    case 'Saved':
      return [model, Cmd.none()]
  }
}
