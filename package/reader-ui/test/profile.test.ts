/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { Cmd } from 'tea-cup-fp'
import { describe, expect, it } from 'vitest'

import {
  ASIDE_KEY,
  NAME_MAX_LENGTH,
  PICTURE_SIZE,
  type ProfileEnv,
  type ProfileModel,
  type ProfileMsg,
  type ProfileState,
  decodeProfile,
  displayName,
  fileNameOf,
  loadProfile,
  pageTitle,
  pictureOf,
  profileUpdate,
  randomName,
} from '../src/profile/profile'
import { memoryStore } from '../src/store'

const APP = 'RSS Reader'
const ENV = { store: memoryStore(), appName: APP }

describe('the picture of a profile', () => {
  it('is the same for the same seed', () => {
    expect(pictureOf(42)).toEqual(pictureOf(42))
  })

  it('differs from one seed to another', () => {
    expect(pictureOf(1)).not.toEqual(pictureOf(2))
  })

  it('is a square grid whose right half mirrors the left', () => {
    const { cells } = pictureOf(7)
    expect(cells).toHaveLength(PICTURE_SIZE)
    for (const row of cells) {
      expect(row).toHaveLength(PICTURE_SIZE)
      expect(row).toEqual([...row].reverse())
    }
  })
})

describe('the name of a profile', () => {
  it('is two words when made at random', () => {
    expect(randomName()).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
  })

  it('names the page and the exported file', () => {
    const work = { name: 'Work News', seed: 1, changedAt: 0 }
    expect(pageTitle(work, APP)).toBe('Work News - RSS Reader')
    expect(fileNameOf(work, APP, 'feeds.opml')).toBe('work-news-feeds.opml')
  })

  it('is the name of the app with no profile (no sync account)', () => {
    expect(pageTitle(null, APP)).toBe('RSS Reader')
    expect(fileNameOf(null, APP, 'feeds.opml')).toBe('rss-reader-feeds.opml')
    expect(displayName(null, APP)).toBe('RSS Reader')
  })

  it('falls back to the name of the app when empty', () => {
    const empty = { name: '  ', seed: 1, changedAt: 0 }
    expect(pageTitle(empty, APP)).toBe('RSS Reader')
    expect(fileNameOf(empty, APP, 'feeds.opml')).toBe('rss-reader-feeds.opml')
  })

  it('is cut to its longest length', () => {
    const [next] = profileUpdate(
      { _tag: 'SetName', name: 'x'.repeat(NAME_MAX_LENGTH + 10) },
      { name: '', seed: 1, changedAt: 0 },
      ENV,
    )
    expect(next?.name).toHaveLength(NAME_MAX_LENGTH)
  })
})

describe('the kept profile', () => {
  it('reads back what was kept', () => {
    expect(
      decodeProfile('{"name":"Quiet Owl","seed":3,"changedAt":7}'),
    ).toEqual({ name: 'Quiet Owl', seed: 3, changedAt: 7 })
  })

  it('reads one kept before the time of a choice as never chosen, whether the settings were opened left out', () => {
    expect(
      decodeProfile('{"name":"Quiet Owl","seed":3,"introduced":true}'),
    ).toEqual({ name: 'Quiet Owl', seed: 3, changedAt: 0 })
  })

  it('is none when missing or broken, so a new one is made', () => {
    expect(decodeProfile(null)).toBeNull()
    expect(decodeProfile('{"name":3}')).toBeNull()
    expect(decodeProfile('not json')).toBeNull()
  })
})

describe('a choice of the name or the picture', () => {
  const fresh = { name: 'Quiet Owl', seed: 3, changedAt: 0 }

  it('is stamped with its time, so the later choice wins on sync', () => {
    const [named] = profileUpdate({ _tag: 'SetName', name: 'Work' }, fresh, ENV)
    expect(named?.name).toBe('Work')
    const [stamped] = profileUpdate({ _tag: 'Stamped', at: 42 }, named, ENV)
    expect(stamped?.changedAt).toBe(42)
  })

  it('takes the one another device chose', () => {
    const [synced] = profileUpdate(
      { _tag: 'Synced', name: 'Work', seed: 9, changedAt: 50 },
      fresh,
      ENV,
    )
    expect(synced).toEqual({ name: 'Work', seed: 9, changedAt: 50 })
    // The same again changes nothing
    const [again] = profileUpdate(
      { _tag: 'Synced', name: 'Work', seed: 9, changedAt: 50 },
      synced,
      ENV,
    )
    expect(again).toBe(synced)
  })
})

// A step with every `Cmd` it asks for run, as a page runs them, and the
// steps they lead to
const run = async (
  [model, cmd]: [ProfileState, Cmd<ProfileMsg>],
  env: ProfileEnv,
): Promise<ProfileState> => {
  const msgs: ProfileMsg[] = []
  cmd.execute((msg) => msgs.push(msg))
  await Promise.resolve()
  let state = model
  for (const msg of msgs) {
    state = await run(profileUpdate(msg, state, env), env)
  }
  return state
}

const envWith = (entries: Record<string, unknown> = {}): ProfileEnv => {
  const store = memoryStore()
  for (const [key, value] of Object.entries(entries)) {
    store.write(key, value)
  }
  return { store, appName: APP }
}

describe('the profile of the sync account', () => {
  const chosen: ProfileModel = { name: 'Work', seed: 9, changedAt: 50 }

  it('is none without an account, whatever is kept', () => {
    const env = envWith({ 'profile:v1': chosen })
    expect(loadProfile(env, false)).toBeNull()
    expect(loadProfile(env, true)).toEqual(chosen)
  })

  it('is made at random for an account created here, and kept', async () => {
    const env = envWith()
    const made = await run(
      profileUpdate({ _tag: 'Make', joining: false }, null, env),
      env,
    )
    expect(made).toMatchObject({ changedAt: 0 })
    expect(made?.name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
    expect(loadProfile(env, true)).toEqual(made)
  })

  it('takes the one set aside here, which is then forgotten', async () => {
    const env = envWith({ [ASIDE_KEY]: chosen })
    const made = await run(
      profileUpdate({ _tag: 'Make', joining: false }, null, env),
      env,
    )
    expect(made).toEqual(chosen)
    expect(loadProfile(env, true)).toEqual(chosen)
    expect(env.store.read(ASIDE_KEY)).toBeNull()
  })

  it('is not made over one there is (from the box of the account)', () => {
    const env = envWith()
    const [model, cmd] = profileUpdate(
      { _tag: 'Make', joining: false },
      chosen,
      env,
    )
    expect(model).toBe(chosen)
    expect(cmd).toEqual(Cmd.none())
    const [made] = profileUpdate(
      {
        _tag: 'Made',
        profile: { name: 'Other', seed: 1, changedAt: 0 },
        joining: false,
      },
      chosen,
      env,
    )
    expect(made).toBe(chosen)
  })

  it('takes the profile of an account joined, and forgets the one set aside once the join went well', async () => {
    const mine = { name: 'Mine', seed: 2, changedAt: 0 }
    const env = envWith({ [ASIDE_KEY]: mine })
    const synced = await run(
      profileUpdate(
        { _tag: 'Synced', name: 'Work', seed: 9, changedAt: 50 },
        null,
        env,
      ),
      env,
    )
    expect(synced).toEqual(chosen)
    expect(loadProfile(env, true)).toEqual(chosen)
    // The account may yet refuse this device: the one set aside stays
    expect(decodeProfile(env.store.read(ASIDE_KEY))).toEqual(mine)
    expect(await run(profileUpdate({ _tag: 'Joined' }, synced, env), env)).toBe(
      synced,
    )
    expect(env.store.read(ASIDE_KEY)).toBeNull()
  })

  it('drops the profile of a join refused, and keeps the one set aside', async () => {
    const mine = { name: 'Mine', seed: 2, changedAt: 0 }
    const env = envWith({ 'profile:v1': chosen, [ASIDE_KEY]: mine })
    expect(await run(profileUpdate({ _tag: 'Drop' }, chosen, env), env)).toBe(
      null,
    )
    expect(env.store.read('profile:v1')).toBeNull()
    expect(document.title).toBe(APP)
    const made = await run(
      profileUpdate({ _tag: 'Make', joining: false }, null, env),
      env,
    )
    expect(made).toEqual(mine)
  })

  it('keeps the one set aside when made for a join, until the join went well', async () => {
    const env = envWith({ [ASIDE_KEY]: chosen })
    const made = await run(
      profileUpdate({ _tag: 'Make', joining: true }, null, env),
      env,
    )
    expect(made).toEqual(chosen)
    expect(loadProfile(env, true)).toEqual(chosen)
    expect(decodeProfile(env.store.read(ASIDE_KEY))).toEqual(chosen)
    // A join refused: the one set aside is still there to take
    expect(await run(profileUpdate({ _tag: 'Drop' }, made, env), env)).toBe(
      null,
    )
    expect(decodeProfile(env.store.read(ASIDE_KEY))).toEqual(chosen)
  })

  it('takes a profile left kept beside a sync key that could not be read', async () => {
    const env = envWith({ 'profile:v1': chosen })
    const made = await run(
      profileUpdate({ _tag: 'Make', joining: false }, null, env),
      env,
    )
    expect(made).toEqual(chosen)
  })

  it('is set aside when sync is turned off, and taken by the next account created', async () => {
    const env = envWith({ 'profile:v1': chosen })
    const aside = await run(
      profileUpdate({ _tag: 'SetAside' }, chosen, env),
      env,
    )
    expect(aside).toBeNull()
    expect(env.store.read('profile:v1')).toBeNull()
    expect(document.title).toBe(APP)
    const made = await run(
      profileUpdate({ _tag: 'Make', joining: false }, null, env),
      env,
    )
    expect(made).toEqual(chosen)
  })

  it('changes nothing with no account', () => {
    for (const msg of [
      { _tag: 'SetName', name: 'Work' },
      { _tag: 'NewName' },
      { _tag: 'NewPicture' },
      { _tag: 'SetSeed', seed: 3 },
      { _tag: 'Stamped', at: 5 },
      { _tag: 'SetAside' },
    ] satisfies ProfileMsg[]) {
      const [model, cmd] = profileUpdate(msg, null, ENV)
      expect(model).toBeNull()
      expect(cmd).toEqual(Cmd.none())
    }
  })
})
