/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { READING_DEFAULTS } from 'reader-ui/reading/reading'
import {
  EMPTY_SETTINGS_SYNC,
  type SettingsBox,
  readingDefaultsOf,
} from 'reader-ui/sync/settings'
import { type SyncModel, readKey } from 'reader-ui/sync/sync'
import { type Cmd } from 'tea-cup-fp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  CURRENT_SCHEMA_VERSION,
  STORAGE_PREFIX,
} from '../src/renderer/storage/schema'
import { storageMsg } from '../src/renderer/subscription'
import { EMPTY_SNAPSHOT, type Snapshot } from '../src/renderer/sync/snapshot'
import { type Model, type Msg } from '../src/renderer/type'
import { init, modelWith, update } from '../src/renderer/update'

// The settings of the sync account in the ebook reader, wired apart from
// the RSS reader: a change here goes to the box, the box comes back here,
// a setting kept for this device stays, a device takes the layout of
// another, and a join with Replace takes the settings of the key

// What the window sends to the sync server, read here instead of sent
const { pushSnapshot } = vi.hoisted(() => ({
  pushSnapshot: vi.fn(
    (_base: unknown, _key: unknown, _snapshot: unknown, _version: unknown) =>
      new Promise<never>(() => undefined),
  ),
}))
vi.mock('reader-ui/sync/remote', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  pushSnapshot,
}))

const SCHEMA_KEY = `${STORAGE_PREFIX}schema`

// The localStorage of the window at the format of this build, as the app
// writes it on start, and empty again after each test
beforeEach(() => {
  localStorage.setItem(SCHEMA_KEY, String(CURRENT_SCHEMA_VERSION))
})
afterEach(() => {
  localStorage.clear()
})

const MAC = { id: 'mac-id', name: 'Mac', kind: 'computer' as const }
const KEY = (() => {
  const key = readKey('acid acorn abacus agent alarm album')
  if (typeof key !== 'string') {
    throw new Error('not a key')
  }
  return key
})()

const keyOn = (replacing = false): SyncModel => {
  return {
    _tag: 'KeyOn',
    key: KEY,
    showKey: false,
    copied: false,
    status: { _tag: 'Syncing', again: false },
    replacing,
    joining: false,
    leaving: { _tag: 'None' },
  }
}

const here = (replacing = false): Model => ({
  ...modelWith([], keyOn(replacing)),
  settingsSync: { ...EMPTY_SETTINGS_SYNC, device: MAC },
})

// The messages of the settings a command sends back, once its tasks ran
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

const pull = (model: Model, settings: SettingsBox) =>
  update(
    {
      _tag: 'SyncPulled',
      at: 1000,
      pulled: { version: 3, snapshot: { ...EMPTY_SNAPSHOT, settings } },
    },
    model,
  )

const pushedOf = async (cmd: Cmd<Msg>): Promise<Snapshot | undefined> => {
  pushSnapshot.mockClear()
  cmd.execute(() => undefined)
  await new Promise((done) => setTimeout(done, 0))
  return pushSnapshot.mock.calls[0]?.[2] as Snapshot | undefined
}

describe('the settings of the sync account in the ebook reader', () => {
  it('stamp a change of the theme or of a reading setting, and sync it soon', async () => {
    const themed = await settle(here(), {
      _tag: 'Theme',
      msg: { _tag: 'SetDarkerText', on: true },
    })
    expect(themed.settingsSync.account.darkerText?.[0]).toBe(true)
    expect(themed.syncSeq).toBeGreaterThan(here().syncSeq)
    const read = await settle(themed, {
      _tag: 'Reading',
      msg: { _tag: 'SetFont', font: 'palatino' },
    })
    expect(read.settingsSync.account['reading.font']?.[0]).toBe('palatino')
  })

  it('send the chapters missing from the contents to the other devices', async () => {
    const off = await settle(here(), {
      _tag: 'Theme',
      msg: { _tag: 'SetAddMissingChapters', on: false },
    })
    expect(off.settingsSync.account.addMissingChapters?.[0]).toBe(false)
    const sent = await pushedOf(
      pull(off, { account: {}, kinds: {}, devices: {} })[1],
    )
    expect(sent?.settings.account.addMissingChapters?.[0]).toBe(false)
    // A change made earlier on another device does not win over it
    const [later] = pull(off, {
      account: { addMissingChapters: [true, 1] },
      kinds: {},
      devices: {},
    })
    expect(later.theme.addMissingChapters).toBe(false)
  })

  it('take the chapters missing from the contents of another device, but one kept here', async () => {
    const [taken] = pull(here(), {
      account: { addMissingChapters: [false, 20] },
      kinds: {},
      devices: {},
    })
    expect(taken.theme.addMissingChapters).toBe(false)
    // Kept on this device: a change elsewhere does not reach it
    const kept = await settle(here(), {
      _tag: 'SettingsSync',
      msg: { _tag: 'SetOwn', name: 'addMissingChapters', own: true },
    })
    const [stays] = pull(kept, {
      account: { addMissingChapters: [false, 20] },
      kinds: {},
      devices: {},
    })
    expect(stays.theme.addMissingChapters).toBe(true)
  })

  it('stamp the layout once changed, and send it in the entry of this device', async () => {
    const locked = await settle(here(), {
      _tag: 'Layout',
      msg: { _tag: 'ToggleLock' },
    })
    expect(locked.settingsSync.at).toBeGreaterThan(0)
    const sent = await pushedOf(
      pull(locked, { account: {}, kinds: {}, devices: {} })[1],
    )
    expect(sent?.settings.devices[MAC.id]?.layout).toMatchObject({
      locked: true,
    })
  })

  it('show the settings of another device, but one kept here', async () => {
    const kept = await settle(here(), {
      _tag: 'SettingsSync',
      msg: { _tag: 'SetOwn', name: 'reading.width', own: true },
    })
    const [synced] = pull(kept, {
      account: {},
      kinds: {
        computer: {
          'reading.width': ['wide', 10],
          'reading.fontSize': [24, 10],
        },
        phone: { 'reading.fontSize': [17, 30] },
      },
      devices: {},
    })
    expect(synced.reading.fontSize).toBe(24)
    expect(synced.reading.width).toBe('medium')
    const back = await settle(synced, {
      _tag: 'SettingsSync',
      msg: { _tag: 'SetOwn', name: 'reading.width', own: false },
    })
    expect(back.reading.width).toBe('wide')
  })

  it('on the iPhone app, take the reading settings of the phones only', () => {
    const iphone: Model = {
      ...here(),
      settingsSync: {
        ...EMPTY_SETTINGS_SYNC,
        device: { id: 'iphone-id', name: 'iPhone', kind: 'phone' },
      },
    }
    const [synced] = pull(iphone, {
      account: {},
      kinds: {
        computer: {
          'reading.font': ['palatino', 40],
          'reading.fontSize': [21, 40],
        },
        phone: { 'reading.fontSize': [17, 30] },
      },
      devices: {},
    })
    expect(synced.reading.fontSize).toBe(17)
    expect(synced.reading.font).toBe(here().reading.font)
  })

  it('set this device up like another, its layout included', async () => {
    const layout = {
      order: ['toc', 'content', 'books'],
      hidden: ['toc'],
      widths: { books: 16, content: 40, toc: 18 },
      locked: true,
    }
    const [synced] = pull(here(), {
      account: {},
      kinds: {},
      devices: {
        phone: {
          name: 'Phone',
          kind: 'phone',
          at: 5,
          layout,
          own: { scheme: 'dark' },
        },
      },
    })
    const setUp = await settle(synced, {
      _tag: 'SettingsSync',
      msg: { _tag: 'SetUpLike', id: 'phone' },
    })
    expect(setUp.layout.order).toEqual(layout.order)
    expect(setUp.layout.hidden).toEqual(['toc'])
    expect(setUp.theme.scheme).toBe('dark')
    expect(setUp.settingsSync.own).toEqual(['scheme'])
  })

  it('after a join with Replace, take the settings of the key and send none of this device', async () => {
    const custom: Model = {
      ...here(true),
      theme: { ...here().theme, theme: 'cream', darkerText: true },
      settingsSync: {
        ...here().settingsSync,
        account: { theme: ['cream', 50], darkerText: [true, 50] },
      },
    }
    const [joined, cmd] = pull(custom, {
      account: { theme: ['gray', 10] },
      kinds: {},
      devices: {},
    })
    expect(joined.theme.theme).toBe('gray')
    expect(joined.theme.darkerText).toBe(false)
    const sent = await pushedOf(cmd)
    expect(sent?.settings.account).toEqual({ theme: ['gray', 10] })
  })
})

describe('two windows of the ebook reader', () => {
  // What the system tells the other window after a write of this one
  const told = (other: Model, key: string) =>
    update(
      storageMsg(
        readingDefaultsOf(
          other.settingsSync,
          other.startKind,
          READING_DEFAULTS,
        ),
        key,
        localStorage.getItem(key),
      ),
      other,
    )

  it('follow the reading settings and the layout of the other, writing nothing back', async () => {
    await settle(here(), {
      _tag: 'Reading',
      msg: { _tag: 'SetFont', font: 'sans' },
    })
    await settle(here(), { _tag: 'Layout', msg: { _tag: 'ToggleLock' } })
    const writes = vi.spyOn(Storage.prototype, 'setItem')
    const [read] = told(here(), `${STORAGE_PREFIX}reading:v1`)
    const [laid, cmd] = told(read, `${STORAGE_PREFIX}layout:v1`)
    await settingsMsgsOf(cmd)
    expect(laid.reading.font).toBe('sans')
    expect(laid.layout.locked).toBe(true)
    expect(laid.syncSeq).toBe(here().syncSeq)
    expect(writes).not.toHaveBeenCalled()
    writes.mockRestore()
  })

  it('learn that a newer release took over', () => {
    expect(
      storageMsg(
        READING_DEFAULTS.computer,
        SCHEMA_KEY,
        String(CURRENT_SCHEMA_VERSION + 1),
      ),
    ).toEqual({
      _tag: 'PageOutdated',
    })
  })
})

describe('the reading settings of a new reader in the ebook reader', () => {
  const IPHONE = { id: 'iphone-id', name: 'iPhone', kind: 'phone' as const }
  const { computer, phone } = READING_DEFAULTS
  const onPhone = (replacing = false): Model => ({
    ...here(replacing),
    reading: phone,
    startKind: 'phone',
    settingsSync: { ...EMPTY_SETTINGS_SYNC, device: IPHONE },
  })
  // The iPhone app or a browser on a phone sized touch screen, or a
  // computer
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
      onPhone(),
    )[0]
    expect(reset(bigger)).toEqual(phone)
    // The kind kept wins over the one decided on start
    expect(reset({ ...bigger, startKind: 'computer' })).toEqual(phone)
    // Before it has its id, the kind decided on start
    expect(reset({ ...bigger, settingsSync: EMPTY_SETTINGS_SYNC })).toEqual(
      phone,
    )
  })

  it('are not sent by a new phone, and come back with Replace from a key with none', async () => {
    const sent = await pushedOf(
      pull(onPhone(), { account: {}, kinds: {}, devices: {} })[1],
    )
    expect(sent?.settings.kinds).toEqual({ phone: {} })
    const [joined] = pull(
      { ...onPhone(true), reading: computer },
      { account: {}, kinds: {}, devices: {} },
    )
    expect(joined.reading).toEqual(phone)
  })
})
