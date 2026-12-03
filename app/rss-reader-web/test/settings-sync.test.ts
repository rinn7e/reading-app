/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { layoutWith } from 'reader-ui/layout/layout'
import { READING_DEFAULTS } from 'reader-ui/reading/reading'
import {
  EMPTY_SETTINGS_SYNC,
  type SettingsBox,
  readingDefaultsOf,
} from 'reader-ui/sync/settings'
import { type Cmd } from 'tea-cup-fp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LAYOUT } from '../src/app'
import {
  CURRENT_SCHEMA_VERSION,
  SCHEMA_KEY,
  STORAGE_PREFIX,
} from '../src/storage/schema'
import { storageMsg } from '../src/subscription'
import { EMPTY_SNAPSHOT, type Snapshot } from '../src/sync/snapshot'
import { type Model, type Msg } from '../src/type'
import { init, modelWith, update } from '../src/update'
import { keyOf } from './sync-key'

const COMPUTER_READING = READING_DEFAULTS.computer

// What the page sends to the sync server, read here instead of sent
const { pushSnapshot } = vi.hoisted(() => ({
  pushSnapshot: vi.fn(
    (_base: unknown, _key: unknown, _snapshot: unknown, _version: unknown) =>
      new Promise<never>(() => undefined),
  ),
}))
vi.mock('../src/sync/remote', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  pushSnapshot,
}))

// The settings of the sync account in the RSS reader: a change here goes
// to the box, the box comes back here, a setting kept for this device
// stays, and a device takes the layout of another

// The localStorage of the browser at the format of this build, as the page
// writes it on boot, and empty again after each test
beforeEach(() => {
  localStorage.setItem(SCHEMA_KEY, String(CURRENT_SCHEMA_VERSION))
})
afterEach(() => {
  localStorage.clear()
})

const LAPTOP = { id: 'laptop-id', name: 'MacBook', kind: 'computer' as const }

const keyOn: Model = {
  ...modelWith(layoutWith(null, LAYOUT)),
  load: {
    _tag: 'Ready',
    library: {
      feeds: [],
      articles: [],
      readMarks: {},
      feedRemovals: {},
      folders: [],
      folderRemovals: {},
    },
  },
  sync: {
    _tag: 'KeyOn',
    key: keyOf('acid-acorn-abacus-agent-alarm-album'),
    showKey: false,
    copied: false,
    status: { _tag: 'Syncing', again: false },
    replacing: false,
    joining: false,
    leaving: { _tag: 'None' },
  },
  settingsSync: { ...EMPTY_SETTINGS_SYNC, device: LAPTOP },
}

// The messages a command sends back about the settings of the account,
// once its tasks have run
const settingsMsgsOf = async (cmd: Cmd<Msg>): Promise<Msg[]> => {
  const sent: Msg[] = []
  cmd.execute((msg) => sent.push(msg))
  await new Promise((done) => setTimeout(done, 0))
  return sent.filter(
    (msg) => msg._tag === 'SettingsSync' && msg.msg._tag !== 'Saved',
  )
}

// A step and every step its command stamps, in order
const settle = async (model: Model, msg: Msg): Promise<Model> => {
  const [next, cmd] = update(msg, model)
  let settled = next
  for (const each of await settingsMsgsOf(cmd)) {
    settled = await settle(settled, each)
  }
  return settled
}

// The snapshots a command pushes to the sync server
const pushedSnapshotsOf = async (cmd: Cmd<Msg>): Promise<Snapshot[]> => {
  pushSnapshot.mockClear()
  cmd.execute(() => undefined)
  await new Promise((done) => setTimeout(done, 0))
  return pushSnapshot.mock.calls.map((call) => call[2] as Snapshot)
}

const pulled = (model: Model, settings: SettingsBox, at: number): Model =>
  update(
    {
      _tag: 'SyncPulled',
      at,
      pulled: { version: 3, snapshot: { ...EMPTY_SNAPSHOT, settings } },
    },
    model,
  )[0]

describe('the settings of the sync account in the RSS reader', () => {
  it('stamp a change of the theme here, and sync it soon', async () => {
    const changed = await settle(keyOn, {
      _tag: 'Theme',
      msg: { _tag: 'SetTheme', theme: 'cream' },
    })
    expect(changed.theme.theme).toBe('cream')
    const entry = changed.settingsSync.account.theme
    expect(entry?.[0]).toBe('cream')
    expect(entry?.[1]).toBeGreaterThan(0)
    expect(changed.syncSeq).toBeGreaterThan(keyOn.syncSeq)
  })

  it('stamp a change of a reading setting', async () => {
    const changed = await settle(keyOn, {
      _tag: 'Reading',
      msg: { _tag: 'FontSizeBy', step: 1 },
    })
    expect(changed.settingsSync.account['reading.fontSize']?.[0]).toBe(
      COMPUTER_READING.fontSize + 1,
    )
  })

  it('stamp the layout of this device once changed', async () => {
    const changed = await settle(keyOn, {
      _tag: 'Layout',
      msg: { _tag: 'ToggleLock' },
    })
    expect(changed.settingsSync.at).toBeGreaterThan(0)
    expect(changed.syncSeq).toBeGreaterThan(keyOn.syncSeq)
    // The locked layout goes in the entry of this device at the next sync
    const [, pushCmd] = update(
      {
        _tag: 'SyncPulled',
        at: 20,
        pulled: { version: 1, snapshot: null },
      },
      changed,
    )
    const sent = (await pushedSnapshotsOf(pushCmd))[0]
    expect(sent?.settings.devices[LAPTOP.id]?.layout).toMatchObject({
      locked: true,
    })
  })

  it('show the settings changed on another device after a sync', () => {
    const synced = pulled(
      keyOn,
      {
        account: { scheme: ['dark', 10] },
        kinds: { computer: { 'reading.font': ['palatino', 10] } },
        devices: {},
      },
      20,
    )
    expect(synced.theme.scheme).toBe('dark')
    expect(synced.reading.font).toBe('palatino')
    expect(synced.settingsSync.account.scheme).toEqual(['dark', 10])
  })

  it('take the reading settings of the kind of this device only', () => {
    const onPhone: Model = {
      ...keyOn,
      settingsSync: {
        ...keyOn.settingsSync,
        device: { ...LAPTOP, kind: 'phone' },
      },
    }
    const synced = pulled(
      onPhone,
      {
        account: {},
        kinds: {
          computer: { 'reading.font': ['palatino', 10] },
          phone: { 'reading.fontSize': [18, 10] },
        },
        devices: {},
      },
      20,
    )
    expect(synced.reading.font).toBe(keyOn.reading.font)
    expect(synced.reading.fontSize).toBe(18)
  })

  it('keep a setting this device keeps for itself, and go back to the account', async () => {
    const kept = await settle(keyOn, {
      _tag: 'SettingsSync',
      msg: { _tag: 'SetOwn', name: 'scheme', own: true },
    })
    expect(kept.settingsSync.own).toEqual(['scheme'])
    const synced = pulled(
      kept,
      {
        account: { scheme: ['dark', Date.now() + 10] },
        kinds: {},
        devices: {},
      },
      20,
    )
    expect(synced.theme.scheme).toBe('auto')
    const back = await settle(synced, {
      _tag: 'SettingsSync',
      msg: { _tag: 'SetOwn', name: 'scheme', own: false },
    })
    expect(back.settingsSync.own).toEqual([])
    expect(back.theme.scheme).toBe('dark')
  })

  it('list the devices of the key, and set this one up like another', async () => {
    const layout = {
      order: ['content', 'articles', 'feeds'],
      hidden: ['feeds'],
      widths: { feeds: 14, articles: 20, content: 30 },
      locked: true,
    }
    const synced = pulled(
      keyOn,
      {
        account: {},
        kinds: {},
        devices: {
          phone: {
            name: 'Desktop',
            kind: 'computer',
            at: 5,
            layout,
            own: { 'reading.fontSize': 22 },
          },
        },
      },
      20,
    )
    // The merged box holds this device too
    expect(Object.keys(synced.settingsSync.devices).sort()).toEqual([
      LAPTOP.id,
      'phone',
    ])
    const setUp = await settle(synced, {
      _tag: 'SettingsSync',
      msg: { _tag: 'SetUpLike', id: 'phone' },
    })
    expect(setUp.layout.order).toEqual(layout.order)
    expect(setUp.layout.hidden).toEqual(['feeds'])
    expect(setUp.layout.locked).toBe(true)
    expect(setUp.reading.fontSize).toBe(22)
    expect(setUp.settingsSync.own).toEqual(['reading.fontSize'])
  })
})

describe('a join with Replace in the RSS reader', () => {
  it('takes the settings of the key, and sends none of this device', async () => {
    const custom: Model = {
      ...keyOn,
      sync: { ...keyOn.sync, replacing: true } as Model['sync'],
      theme: { ...keyOn.theme, theme: 'cream', scheme: 'dark' },
      settingsSync: {
        ...keyOn.settingsSync,
        account: { theme: ['cream', 50], scheme: ['dark', 50] },
      },
    }
    const [joined, cmd] = update(
      {
        _tag: 'SyncPulled',
        at: 60,
        pulled: {
          version: 1,
          snapshot: {
            ...EMPTY_SNAPSHOT,
            settings: {
              account: { theme: ['gray', 10] },
              kinds: {},
              devices: {},
            },
          },
        },
      },
      custom,
    )
    expect(joined.theme.theme).toBe('gray')
    // None in the key: the default, not the one of this device
    expect(joined.theme.scheme).toBe('auto')
    const sent = (await pushedSnapshotsOf(cmd))[0]
    expect(sent?.settings.account).toEqual({ theme: ['gray', 10] })
    expect(Object.keys(sent?.settings.devices ?? {})).toEqual([LAPTOP.id])
  })
})

describe('another sync key in the RSS reader', () => {
  it('forgets the account settings and the devices of the key before', async () => {
    const off: Model = {
      ...keyOn,
      sync: {
        _tag: 'Off',
        joinKey: '',
        joinError: null,
        confirmReplace: false,
        leaving: { _tag: 'None' },
      },
      settingsSync: {
        ...keyOn.settingsSync,
        own: ['scheme'],
        account: { theme: ['cream', 5] },
        devices: {
          old: { name: 'Old', kind: 'computer', at: 1, layout: null, own: {} },
        },
      },
    }
    const [created] = update(
      {
        _tag: 'Sync',
        msg: {
          _tag: 'KeyCreated',
          key: keyOf('acid-acorn-abacus-agent-alarm-album'),
        },
      },
      off,
    )
    expect(created.sync._tag).toBe('KeyOn')
    expect(created.settingsSync.account).toEqual({})
    expect(created.settingsSync.devices).toEqual({})
    expect(created.settingsSync.own).toEqual(['scheme'])
  })
})

describe('two tabs of the RSS reader', () => {
  const THEME = `${STORAGE_PREFIX}theme:v1`
  const SETTINGS = `${STORAGE_PREFIX}settings-sync:v1`

  // What the browser tells the other tab after a write of this one
  const told = (tab: Model, key: string) =>
    update(
      storageMsg(
        readingDefaultsOf(tab.settingsSync, tab.startKind, READING_DEFAULTS),
        key,
        localStorage.getItem(key),
      ),
      tab,
    )

  it('follow a setting changed in the other, writing nothing back', async () => {
    const changed = await settle(keyOn, {
      _tag: 'Theme',
      msg: { _tag: 'SetTheme', theme: 'cream' },
    })
    expect(JSON.parse(localStorage.getItem(THEME) ?? '{}')).toMatchObject({
      theme: 'cream',
    })
    const writes = vi.spyOn(Storage.prototype, 'setItem')
    const [themed, themeCmd] = told(keyOn, THEME)
    const [followed, settingsCmd] = told(themed, SETTINGS)
    await settingsMsgsOf(themeCmd)
    await settingsMsgsOf(settingsCmd)
    expect(followed.theme.theme).toBe('cream')
    expect(followed.settingsSync.account.theme).toEqual(
      changed.settingsSync.account.theme,
    )
    // Nothing stamped or sent: the change is the one of the other tab
    expect(followed.syncSeq).toBe(keyOn.syncSeq)
    expect(writes).not.toHaveBeenCalled()
    writes.mockRestore()
    // A change in this tab keeps what the other one chose
    await settle(followed, {
      _tag: 'Theme',
      msg: { _tag: 'SetScheme', scheme: 'dark' },
    })
    expect(JSON.parse(localStorage.getItem(THEME) ?? '{}')).toMatchObject({
      theme: 'cream',
      scheme: 'dark',
    })
  })

  it('follow the layout of the other, and stamp nothing', async () => {
    await settle(keyOn, { _tag: 'Layout', msg: { _tag: 'ToggleLock' } })
    const [followed] = told(keyOn, `${STORAGE_PREFIX}layout:v1`)
    expect(followed.layout.locked).toBe(true)
    expect(followed.syncSeq).toBe(keyOn.syncSeq)
  })

  it('learn that a newer release took over, or that this device was cleared', () => {
    expect(
      storageMsg(
        READING_DEFAULTS.computer,
        SCHEMA_KEY,
        String(CURRENT_SCHEMA_VERSION + 1),
      ),
    ).toEqual({
      _tag: 'PageOutdated',
    })
    // Log out or Delete account in the other tab removes the format
    expect(storageMsg(READING_DEFAULTS.computer, SCHEMA_KEY, null)).toEqual({
      _tag: 'PageOutdated',
    })
    // and the settings it removes are not followed
    expect(
      storageMsg(READING_DEFAULTS.computer, `${STORAGE_PREFIX}theme:v1`, null),
    ).toEqual({
      _tag: 'NoOp',
    })
  })
})

describe('the reading settings of a new reader in the RSS reader', () => {
  const IPHONE = { id: 'iphone-id', name: 'iPhone', kind: 'phone' as const }
  const { computer, phone } = READING_DEFAULTS
  const onPhone: Model = {
    ...keyOn,
    reading: phone,
    startKind: 'phone',
    settingsSync: { ...EMPTY_SETTINGS_SYNC, device: IPHONE },
  }
  // A browser on a phone sized touch screen, or on a computer
  const screen = (isPhone: boolean) =>
    vi.stubGlobal('matchMedia', () => ({ matches: isPhone }))
  const reset = (model: Model) =>
    update({ _tag: 'Reading', msg: { _tag: 'Reset' } }, model)[0].reading

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('start from the defaults of the kind of this device', () => {
    screen(false)
    expect(init()[0].reading).toEqual(computer)
    screen(true)
    expect(init()[0].reading).toEqual(phone)
    // The kind kept with the id of this device wins over the screen
    localStorage.setItem(
      `${STORAGE_PREFIX}settings-sync:v1`,
      JSON.stringify({ ...EMPTY_SETTINGS_SYNC, device: IPHONE }),
    )
    screen(false)
    expect(init()[0].reading).toEqual(phone)
  })

  it('reset to the defaults of the kind of this device', () => {
    const bigger = update(
      { _tag: 'Reading', msg: { _tag: 'FontSizeBy', step: 1 } },
      onPhone,
    )[0]
    expect(reset(bigger)).toEqual(phone)
    // The kind kept wins over the one decided on start
    expect(reset({ ...bigger, startKind: 'computer' })).toEqual(phone)
    // Before it has its id, the kind decided on start
    expect(reset({ ...bigger, settingsSync: EMPTY_SETTINGS_SYNC })).toEqual(
      phone,
    )
  })

  it('take the defaults of the kind for reading settings of another tab that cannot be read', () => {
    const key = `${STORAGE_PREFIX}reading:v1`
    const followed = update(
      storageMsg(
        readingDefaultsOf(
          onPhone.settingsSync,
          onPhone.startKind,
          READING_DEFAULTS,
        ),
        key,
        '{',
      ),
      { ...onPhone, reading: computer },
    )[0]
    expect(followed.reading).toEqual(phone)
  })

  it('are not sent by a new phone, and come back with Replace from a key with none', async () => {
    const [, cmd] = update(
      { _tag: 'SyncPulled', at: 20, pulled: { version: 1, snapshot: null } },
      onPhone,
    )
    const sent = (await pushedSnapshotsOf(cmd))[0]
    expect(sent?.settings.kinds).toEqual({ phone: {} })
    const [joined] = update(
      {
        _tag: 'SyncPulled',
        at: 60,
        pulled: { version: 1, snapshot: EMPTY_SNAPSHOT },
      },
      {
        ...onPhone,
        reading: computer,
        sync: { ...keyOn.sync, replacing: true } as Model['sync'],
      },
    )
    expect(joined.reading).toEqual(phone)
  })
})
