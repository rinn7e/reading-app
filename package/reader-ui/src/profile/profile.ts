/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import { isRight } from 'fp-ts/Either'
import * as EqClass from 'fp-ts/Eq'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import * as t from 'io-ts'
import { Cmd, Task } from 'tea-cup-fp'

import { type Store } from '../store'

// Who this reader is: a name and a picture, so that someone with more than
// one reader (one for work, one for personal) can tell them apart. The
// profile belongs to the sync account: there is none without a sync key,
// and creating an account makes one at random (or takes the one set aside
// here, below), joining one takes its profile, and leaving it (Log out,
// Delete account) clears it with the rest. The name shows in the title of
// the page and names the exported file. A child TEA component, kept on this
// device

export interface ProfileModel {
  name: string
  // The seed the picture is drawn from (`pictureOf`)
  seed: number
  // When the name or the picture was last chosen here, 0 for the random
  // ones made with an account: when devices sync, the later choice wins,
  // so a new device never sends its random name over a chosen one
  changedAt: number
}

export const ProfileModelEq: EqClass.Eq<ProfileModel> =
  EqClass.struct<ProfileModel>({
    name: S.Eq,
    seed: N.Eq,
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
  changedAt: 0,
}

// The profile of this device: none without a sync account
export type ProfileState = ProfileModel | null

export const ProfileStateEq: EqClass.Eq<ProfileState> =
  NullableEq(ProfileModelEq)

// A profile kept before `changedAt` existed reads as never chosen. One kept
// with `introduced` (whether the settings were opened once, before the
// profile belonged to the account) reads the same, the field left out
const StoredProfileCodec = t.intersection([
  t.type({ name: t.string, seed: t.number }),
  t.partial({ changedAt: t.number }),
])
const STORAGE_KEY = 'profile:v1'
// A profile kept with no sync account (made by a release before the
// profile belonged to the account, or the one of an account turned off on
// this device): not shown, and taken by the next account created here, so
// a name and picture chosen are not lost
export const ASIDE_KEY = 'profile-aside:v1'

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

// The name, or the name of the app with no profile or no name typed
export const displayName = (profile: ProfileState, appName: string): string =>
  profile === null || profile.name.trim() === '' ? appName : profile.name.trim()

// The title of the page: the name first, so tabs of several readers differ
export const pageTitle = (profile: ProfileState, appName: string): string =>
  profile === null || profile.name.trim() === ''
    ? appName
    : `${displayName(profile, appName)} - ${appName}`

// The name of a file made for this profile: `quiet-owl-feeds.opml` for the
// suffix `feeds.opml`
export const fileNameOf = (
  profile: ProfileState,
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

// The profile kept, with a sync account; none without one, whatever is
// kept (it is set aside, `ASIDE_KEY`, by the step of the app data format
// that made the profile part of the account, and by turning sync off)
export const loadProfile = (
  env: ProfileEnv,
  hasAccount: boolean,
): ProfileState =>
  hasAccount ? decodeProfile(env.store.read(STORAGE_KEY)) : null

// The profile of an account created here: the one set aside (or one left
// kept with a sync key that could not be read), or a new random one
const madeProfile = (env: ProfileEnv): ProfileModel =>
  decodeProfile(env.store.read(ASIDE_KEY)) ??
  decodeProfile(env.store.read(STORAGE_KEY)) ??
  randomProfile()

export type ProfileMsg =
  | { _tag: 'SetName'; name: string }
  | { _tag: 'NewName' }
  | { _tag: 'NewPicture' }
  | { _tag: 'SetSeed'; seed: number }
  // A sync account was created here, or joined with no profile in its box:
  // its profile is made (`Made`), the one set aside or a random one.
  // `joining`: a join whose first sync has not gone well yet, which may
  // still refuse this device, so the one set aside is kept until `Joined`
  | { _tag: 'Make'; joining: boolean }
  | { _tag: 'Made'; profile: ProfileModel; joining: boolean }
  // Sync turned off on this device: the profile is set aside, no longer
  // shown, and taken by the next account created here
  | { _tag: 'SetAside' }
  // A join refused (the account deleted before its first sync went well):
  // the profile taken from its box goes, and the one set aside stays
  | { _tag: 'Drop' }
  // A join whose first sync went well: the device is in the account, so
  // the profile set aside here is forgotten
  | { _tag: 'Joined' }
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

// Made from what is kept and from randomness, both side effects
const makeCmd = (env: ProfileEnv, joining: boolean): Cmd<ProfileMsg> =>
  Task.attempt(
    Task.fromLambda(() => madeProfile(env)),
    (result) =>
      result.match<ProfileMsg>(
        (profile) => ({ _tag: 'Made', profile, joining }),
        (): ProfileMsg => ({ _tag: 'Saved' }),
      ),
  )

// Forgets the profile set aside here, once the account has its own
const forgetAsideCmd = (env: ProfileEnv): Cmd<ProfileMsg> =>
  Task.attempt(
    Task.fromLambda(() => env.store.remove(ASIDE_KEY)),
    (): ProfileMsg => ({ _tag: 'Saved' }),
  )

const dropCmd = (env: ProfileEnv): Cmd<ProfileMsg> =>
  Task.attempt(
    Task.fromLambda(() => {
      env.store.remove(STORAGE_KEY)
      document.title = pageTitle(null, env.appName)
    }),
    (): ProfileMsg => ({ _tag: 'Saved' }),
  )

// Takes the profile of an account created here: kept, and the one set
// aside forgotten, as the account has its own now
const takeCmd = (env: ProfileEnv, model: ProfileModel): Cmd<ProfileMsg> =>
  Task.attempt(
    Task.fromLambda(() => {
      saveProfile(env, model)
      env.store.remove(ASIDE_KEY)
    }),
    (): ProfileMsg => ({ _tag: 'Saved' }),
  )

const setAsideCmd = (env: ProfileEnv, model: ProfileModel): Cmd<ProfileMsg> =>
  Task.attempt(
    Task.fromLambda(() => {
      env.store.write(ASIDE_KEY, model)
      env.store.remove(STORAGE_KEY)
      document.title = pageTitle(null, env.appName)
    }),
    (): ProfileMsg => ({ _tag: 'Saved' }),
  )

// Randomness is a side effect: a new name or picture comes back as a step
const randomCmd = (msg: () => ProfileMsg): Cmd<ProfileMsg> =>
  Task.attempt(Task.fromLambda(msg), (result) =>
    result.match<ProfileMsg>(
      (made) => made,
      (): ProfileMsg => ({ _tag: 'Saved' }),
    ),
  )

// A change of the profile there is: none without an account, so nothing
// to change
const withProfile = (
  model: ProfileState,
  change: (profile: ProfileModel) => [ProfileState, Cmd<ProfileMsg>],
): [ProfileState, Cmd<ProfileMsg>] =>
  model === null ? [model, Cmd.none()] : change(model)

export const profileUpdate = (
  msg: ProfileMsg,
  model: ProfileState,
  env: ProfileEnv,
): [ProfileState, Cmd<ProfileMsg>] => {
  switch (msg._tag) {
    case 'SetName':
      return withProfile(model, (profile) => [
        { ...profile, name: msg.name.slice(0, NAME_MAX_LENGTH) },
        stampCmd(),
      ])
    case 'NewName':
      return withProfile(model, (profile) => [
        profile,
        randomCmd(() => ({ _tag: 'SetName', name: randomName() })),
      ])
    case 'NewPicture':
      return withProfile(model, (profile) => [
        profile,
        randomCmd(() => ({ _tag: 'SetSeed', seed: randomSeed() })),
      ])
    case 'SetSeed':
      return withProfile(model, (profile) => [
        { ...profile, seed: msg.seed },
        stampCmd(),
      ])
    case 'Stamped':
      return withProfile(model, (profile) => {
        const next = { ...profile, changedAt: msg.at }
        return [next, saveCmd(env, next)]
      })
    case 'Make':
      return model === null
        ? [model, makeCmd(env, msg.joining)]
        : [model, Cmd.none()]
    case 'Made':
      // A profile that came meanwhile (from the box of the account) stays.
      // An account created here has its own profile now: the one set aside
      // is forgotten; a join forgets it once it went well (`Joined`)
      if (model !== null) {
        return [model, Cmd.none()]
      }
      return [
        msg.profile,
        msg.joining ? saveCmd(env, msg.profile) : takeCmd(env, msg.profile),
      ]
    case 'SetAside':
      return withProfile(model, (profile) => [null, setAsideCmd(env, profile)])
    case 'Drop':
      return withProfile(model, () => [null, dropCmd(env)])
    case 'Joined':
      return [model, forgetAsideCmd(env)]
    case 'Synced': {
      if (
        model !== null &&
        msg.name === model.name &&
        msg.seed === model.seed &&
        msg.changedAt === model.changedAt
      ) {
        return [model, Cmd.none()]
      }
      const next = {
        name: msg.name,
        seed: msg.seed,
        changedAt: msg.changedAt,
      }
      // The first profile of an account joined here: the one set aside stays
      // until the join goes well (`Joined`), as the account may yet refuse
      // this device
      return [next, saveCmd(env, next)]
    }
    case 'Saved':
      return [model, Cmd.none()]
  }
}
