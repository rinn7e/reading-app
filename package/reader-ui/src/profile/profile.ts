/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import * as t from 'io-ts'
import { Cmd, Task } from 'tea-cup-fp'

import { type Store } from '../store'

// Who this reader is: a name and a picture, made at random the first time,
// so that someone with more than one reader (one for work, one for
// personal) can tell them apart. The name shows in the title of the page
// and names the exported file. A child TEA component, kept on this device

export interface ProfileModel {
  name: string
  // The seed the picture is drawn from (`pictureOf`)
  seed: number
  // Whether the settings were opened once: until then the top bar says
  // "Settings", so a newcomer knows where they are, then the name
  introduced: boolean
  // When the name or the picture was last chosen here, 0 for the random
  // ones made on the first visit: when devices sync, the later choice wins,
  // so a new device never sends its random name over a chosen one
  changedAt: number
}

export const ProfileModelEq: EqClass.Eq<ProfileModel> =
  EqClass.struct<ProfileModel>({
    name: S.Eq,
    seed: N.Eq,
    introduced: B.Eq,
    changedAt: N.Eq,
  })

export const NAME_MAX_LENGTH = 40

// What the profile needs from the app: where it keeps itself, and the name
// of the app, shown when no name is typed and in the title of the page
export interface ProfileEnv {
  store: Store
  appName: string
}

export const DEFAULT_PROFILE: ProfileModel = {
  name: '',
  seed: 1,
  introduced: false,
  changedAt: 0,
}

// A profile kept before `introduced` or `changedAt` existed reads as not
// introduced yet, and never chosen
const StoredProfileCodec = t.intersection([
  t.type({ name: t.string, seed: t.number }),
  t.partial({ introduced: t.boolean, changedAt: t.number }),
])
const STORAGE_KEY = 'profile:v1'

// --- Random names and pictures

const ADJECTIVES = [
  'Amber',
  'Bright',
  'Calm',
  'Clever',
  'Cosy',
  'Curious',
  'Gentle',
  'Golden',
  'Happy',
  'Hidden',
  'Humble',
  'Lucky',
  'Mellow',
  'Misty',
  'Nimble',
  'Patient',
  'Quiet',
  'Rapid',
  'Silver',
  'Steady',
  'Sunny',
  'Swift',
  'Tidy',
  'Wise',
]

const NOUNS = [
  'Badger',
  'Cedar',
  'Comet',
  'Crane',
  'Falcon',
  'Fern',
  'Finch',
  'Fox',
  'Heron',
  'Lantern',
  'Maple',
  'Meadow',
  'Otter',
  'Owl',
  'Pebble',
  'Raven',
  'River',
  'Robin',
  'Sparrow',
  'Squirrel',
  'Tiger',
  'Willow',
  'Wren',
  'Yak',
]

// A random whole number below `bound`, from the random source of the
// browser
const randomBelow = (bound: number): number =>
  (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) % bound

const pick = (words: string[]): string =>
  words[randomBelow(words.length)] ?? (words[0] as string)

export const randomName = (): string => `${pick(ADJECTIVES)} ${pick(NOUNS)}`

export const randomSeed = (): number => randomBelow(2 ** 32)

export const randomProfile = (): ProfileModel => ({
  name: randomName(),
  seed: randomSeed(),
  introduced: false,
  changedAt: 0,
})

// Mulberry32: the same seed always gives the same numbers, so a picture is
// kept as its seed alone
const numbersOf = (seed: number) => {
  let state = seed >>> 0
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0
    let x = state
    x = Math.imul(x ^ (x >>> 15), x | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32
  }
}

export const PICTURE_SIZE = 5

export interface Picture {
  // The hue of the picture, 0 to 360
  hue: number
  // The cells that are filled, row by row, `PICTURE_SIZE` by `PICTURE_SIZE`,
  // the right half a mirror of the left
  cells: boolean[][]
}

export const pictureOf = (seed: number): Picture => {
  const next = numbersOf(seed)
  const hue = Math.floor(next() * 360)
  const half = Math.ceil(PICTURE_SIZE / 2)
  const cells = Array.from({ length: PICTURE_SIZE }, () => {
    const left = Array.from({ length: half }, () => next() < 0.5)
    return [...left, ...left.slice(0, PICTURE_SIZE - half).reverse()]
  })
  return { hue, cells }
}

// --- The name, where it is used

// The name, or the name of the app when none is typed
export const displayName = (profile: ProfileModel, appName: string): string =>
  profile.name.trim() === '' ? appName : profile.name.trim()

// The title of the page: the name first, so tabs of several readers differ
export const pageTitle = (profile: ProfileModel, appName: string): string =>
  profile.name.trim() === ''
    ? appName
    : `${displayName(profile, appName)} - ${appName}`

// The name of a file made for this profile: `quiet-owl-feeds.opml` for the
// suffix `feeds.opml`
export const fileNameOf = (
  profile: ProfileModel,
  appName: string,
  suffix: string,
): string => {
  const slugOf = (text: string) =>
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
  const slug = slugOf(displayName(profile, appName))
  return `${slug === '' ? slugOf(appName) : slug}-${suffix}`
}

// --- Kept on this device

export const decodeProfile = (raw: string | null): ProfileModel | null => {
  if (raw === null) {
    return null
  }
  try {
    const decoded = StoredProfileCodec.decode(JSON.parse(raw))
    return isRight(decoded)
      ? {
          name: decoded.right.name,
          seed: decoded.right.seed,
          introduced: decoded.right.introduced ?? false,
          changedAt: decoded.right.changedAt ?? 0,
        }
      : null
  } catch {
    return null
  }
}

const saveProfile = (env: ProfileEnv, model: ProfileModel): void => {
  env.store.write(STORAGE_KEY, model)
  document.title = pageTitle(model, env.appName)
}

// The kept profile, or a new random one, kept at once so it stays the same
// on the next visit
export const loadProfile = (env: ProfileEnv): ProfileModel => {
  const kept = decodeProfile(env.store.read(STORAGE_KEY))
  if (kept !== null) {
    return kept
  }
  const made = randomProfile()
  saveProfile(env, made)
  return made
}

export type ProfileMsg =
  | { _tag: 'SetName'; name: string }
  | { _tag: 'NewName' }
  | { _tag: 'NewPicture' }
  | { _tag: 'SetSeed'; seed: number }
  | { _tag: 'SettingsOpened' }
  // The time of a choice of the name or the picture, stamped in a `Cmd`
  | { _tag: 'Stamped'; at: number }
  // The name and picture another device chose, from sync
  | { _tag: 'Synced'; name: string; seed: number; changedAt: number }
  | { _tag: 'Saved' }

const saveCmd = (env: ProfileEnv, model: ProfileModel): Cmd<ProfileMsg> =>
  Task.attempt(
    Task.fromLambda(() => saveProfile(env, model)),
    (): ProfileMsg => ({ _tag: 'Saved' }),
  )

// The time is a side effect too: a choice is stamped once made
const stampCmd = (): Cmd<ProfileMsg> =>
  Task.perform(
    Task.succeed(null).map((): ProfileMsg => ({
      _tag: 'Stamped',
      at: Date.now(),
    })),
    (msg) => msg,
  )

// Randomness is a side effect: a new name or picture comes back as a step
const randomCmd = (msg: () => ProfileMsg): Cmd<ProfileMsg> =>
  Task.attempt(Task.fromLambda(msg), (result) =>
    result.match<ProfileMsg>(
      (made) => made,
      (): ProfileMsg => ({ _tag: 'Saved' }),
    ),
  )

export const profileUpdate = (
  msg: ProfileMsg,
  model: ProfileModel,
  env: ProfileEnv,
): [ProfileModel, Cmd<ProfileMsg>] => {
  switch (msg._tag) {
    case 'SetName':
      return [
        { ...model, name: msg.name.slice(0, NAME_MAX_LENGTH) },
        stampCmd(),
      ]
    case 'NewName':
      return [model, randomCmd(() => ({ _tag: 'SetName', name: randomName() }))]
    case 'NewPicture':
      return [model, randomCmd(() => ({ _tag: 'SetSeed', seed: randomSeed() }))]
    case 'SettingsOpened': {
      if (model.introduced) {
        return [model, Cmd.none()]
      }
      const next = { ...model, introduced: true }
      return [next, saveCmd(env, next)]
    }
    case 'SetSeed':
      return [{ ...model, seed: msg.seed }, stampCmd()]
    case 'Stamped': {
      const next = { ...model, changedAt: msg.at }
      return [next, saveCmd(env, next)]
    }
    case 'Synced': {
      if (
        msg.name === model.name &&
        msg.seed === model.seed &&
        msg.changedAt === model.changedAt
      ) {
        return [model, Cmd.none()]
      }
      const next = {
        ...model,
        name: msg.name,
        seed: msg.seed,
        changedAt: msg.changedAt,
      }
      return [next, saveCmd(env, next)]
    }
    case 'Saved':
      return [model, Cmd.none()]
  }
}
