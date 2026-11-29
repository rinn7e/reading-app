/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'
import { Cmd, Task } from 'tea-cup-fp'

// Syncing between devices, a child TEA component. For now it is the
// interface alone: a sync key turned on, shown, copied and turned off, and
// another device joining with its key. Nothing leaves the device yet: the
// sync server (the Worker) and Google Drive come next, and with them the
// encryption of what is synced with the key

// The words of a sync key. A placeholder list of 256 words, so a key of 6
// words holds 48 bits: enough to show the interface, too little to encrypt
// with. Real sync takes the large list of the EFF (7,776 words)
const WORDS =
  'acid acorn actor agent alarm album alert alley amber angle ankle apple apron arena armor arrow atlas attic audio avid award axis bacon badge bagel baker bamboo banjo barn basil basin beach beam bench berry bison blade blaze bloom board boat bonus booth bound brain brave bread brick brook brush bucket bugle cabin cable cactus camel candy canoe canyon cargo carol cedar chalk charm chess chief cider cinema civic clamp cliff clock cloud clover coast cobra comet coral couch crane crate creek crown crumb cubic curve daisy dance delta denim depot diary dingo disco dodge dolphin dome donut draft dragon drift drum dune eagle easel ebony echo eclipse elbow elder ember emerald engine epoch fable fairy falcon fern ferry fiber field flame flute focus forest fossil frost fudge gadget galaxy garden gecko geyser giant ginger glacier globe glove goose grape gravel guitar habit hammer harbor hazel helmet heron hiking honey hotel husky icicle igloo index inkwell iris island ivory jacket jaguar jasmine jelly jester jungle kayak kernel kettle kiwi koala ladder lagoon lantern laser lemon lilac linen lizard llama lobster locket lotus lunar magnet mango maple marble meadow melon meteor mint mirror mitten mocha monsoon mosaic muffin nectar needle noodle nutmeg oasis ocean olive onion opal orbit orchid otter oyster paddle panda parade parrot pastel peach pebble pepper piano pickle pilot planet plum polar poppy prism pumpkin puzzle quartz quill rabbit radar raven reef ribbon river robin rocket saddle salmon sapphire satin scarf shadow shell signal silver sketch sonic spark spider sprout stamp summit sunset swan tango teapot tiger timber tulip tundra turtle velvet violin walnut'.split(
    ' ',
  )

export const KEY_WORDS = 6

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
  const unknown = words.find((word) => !WORDS.includes(word))
  return unknown === undefined
    ? words.join('-')
    : { error: `"${unknown}" is not a word of a sync key` }
}

// A new key of `KEY_WORDS` words, picked with the random numbers of the
// browser
export const createKey = (random: Uint8Array): string =>
  Array.from(random.slice(0, KEY_WORDS), (byte) => WORDS[byte] ?? 'acid').join(
    '-',
  )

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
      key: createKey(crypto.getRandomValues(new Uint8Array(KEY_WORDS))),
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
    case 'Saved':
      return [model, Cmd.none()]
  }
}
