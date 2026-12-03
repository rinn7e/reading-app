/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import {
  READING_DEFAULTS,
  type ReadingDefaults,
  readingUpdate,
  withReadingMode,
} from '../src/reading/reading'
import { memoryStore } from '../src/store'
import {
  type Device,
  EMPTY_SETTINGS_BOX,
  EMPTY_SETTINGS_SYNC,
  type Settings,
  type SettingsBox,
  type SettingsSyncModel,
  type SettingsSyncMsg,
  applySettingsBox,
  canonicalSettings,
  changedSettings,
  decodeSettingsSync,
  devicesOf,
  freshSettingsSync,
  guessDeviceKind,
  guessDeviceName,
  kindHere,
  makeDeviceCmd,
  mergeSettingsBox,
  newSettingsOf,
  readingDefaultsOf,
  settingsBoxOf,
  settingsPerKind,
  settingsSyncUpdate,
  withUnpicked,
} from '../src/sync/settings'
import { type ToastMsg, showToast, toastRequests } from '../src/toast/toast'

const COMPUTER_SETTINGS = newSettingsOf('computer', READING_DEFAULTS)

const LAPTOP: Device = { id: 'laptop-id', name: 'MacBook', kind: 'computer' }
const PHONE: Device = { id: 'phone-id', name: 'Phone', kind: 'phone' }
const DESKTOP: Device = { id: 'desktop-id', name: 'Desktop', kind: 'computer' }

const deviceModel = (
  device = LAPTOP,
  rest: Partial<SettingsSyncModel> = {},
): SettingsSyncModel => ({ ...EMPTY_SETTINGS_SYNC, device, ...rest })

const withTheme = (patch: Partial<Settings['theme']>): Settings => ({
  ...COMPUTER_SETTINGS,
  theme: { ...COMPUTER_SETTINGS.theme, ...patch },
})

// The steps of a message, stamped at `at` where it asks for the time
const run = (
  msgs: SettingsSyncMsg[],
  model: SettingsSyncModel,
  settings: Settings = COMPUTER_SETTINGS,
  // The reading defaults of the app (`WEB_DEFAULTS` for the web release of
  // the ebook reader)
  defaults: ReadingDefaults = READING_DEFAULTS,
) =>
  msgs.reduce(
    (state, msg) => {
      const step = settingsSyncUpdate(
        msg,
        state.model,
        state.settings,
        memoryStore(),
        defaults,
      )
      return {
        model: step.model,
        settings: step.settings ?? state.settings,
        layout: step.layout ?? state.layout,
        changed: state.changed || step.changed,
      }
    },
    { model, settings, layout: null as unknown, changed: false },
  )

describe('the account settings in the box', () => {
  it('take the later change of each setting, whichever device merges', () => {
    const laptop: SettingsBox = {
      account: { theme: ['cream', 10], scheme: ['dark', 30] },
      kinds: {},
      devices: {},
    }
    const phone: SettingsBox = {
      account: { theme: ['gray', 20], scheme: ['light', 5] },
      kinds: {},
      devices: {},
    }
    const merged = mergeSettingsBox(laptop, phone)
    expect(merged.account).toEqual({
      theme: ['gray', 20],
      scheme: ['dark', 30],
    })
    expect(canonicalSettings(mergeSettingsBox(phone, laptop))).toBe(
      canonicalSettings(merged),
    )
  })

  it('settle a tie on the same value on every device', () => {
    const a: SettingsBox = {
      account: { theme: ['cream', 0] },
      kinds: {},
      devices: {},
    }
    const b: SettingsBox = {
      account: { theme: ['gray', 0] },
      kinds: {},
      devices: {},
    }
    expect(mergeSettingsBox(a, b)).toEqual(mergeSettingsBox(b, a))
  })

  it('show on another device once merged, but the ones it keeps for itself', () => {
    const box: SettingsBox = {
      account: { theme: ['cream', 10], scheme: ['dark', 10] },
      kinds: { phone: { 'reading.fontSize': [20, 10] } },
      devices: {},
    }
    const phone = deviceModel(PHONE, { own: ['scheme'] })
    const applied = applySettingsBox(
      phone,
      withTheme({ scheme: 'light' }),
      box,
      READING_DEFAULTS,
    )
    expect(applied.settings.theme.theme).toBe('cream')
    expect(applied.settings.theme.scheme).toBe('light')
    expect(applied.settings.reading.fontSize).toBe(20)
    // The account value of the setting kept here is known, to go back to
    expect(applied.model.account.scheme).toEqual(['dark', 10])
  })

  it('leave a value this release cannot read as it is', () => {
    const box: SettingsBox = {
      account: { theme: ['neon', 10], fontSize: [99, 10] },
      kinds: {},
      devices: {},
    }
    const applied = applySettingsBox(
      deviceModel(),
      COMPUTER_SETTINGS,
      box,
      READING_DEFAULTS,
    )
    expect(applied.settings.theme.theme).toBe('plain')
    // Within the limits of the font size of the app
    expect(applied.settings.theme.fontSize).toBe(20)
  })

  it('go from a device that never changed them only when not the default', () => {
    const box = settingsBoxOf(
      deviceModel(),
      withTheme({ theme: 'cream' }),
      null,
      READING_DEFAULTS,
    )
    expect(box.account).toEqual({ theme: ['cream', 0] })
    // A change made since wins over it
    const merged = mergeSettingsBox(box, {
      account: { theme: ['gray', 1] },
      kinds: {},
      devices: {},
    })
    expect(merged.account.theme).toEqual(['gray', 1])
  })

  it('go from a device by the defaults of its kind', () => {
    const phoneDefaults: Settings = {
      ...COMPUTER_SETTINGS,
      reading: readingDefaultsOf(
        deviceModel(PHONE),
        'computer',
        READING_DEFAULTS,
      ),
    }
    // The defaults of a phone are not sent from a phone
    expect(
      settingsBoxOf(deviceModel(PHONE), phoneDefaults, null, READING_DEFAULTS)
        .kinds,
    ).toEqual({ phone: {} })
    // The default text size of a computer, on a phone, is a choice
    expect(
      settingsBoxOf(
        deviceModel(PHONE),
        COMPUTER_SETTINGS,
        null,
        READING_DEFAULTS,
      ).kinds.phone?.['reading.fontSize'],
    ).toEqual([COMPUTER_SETTINGS.reading.fontSize, 0])
  })

  it('are not sent by a join with Replace, which takes the ones of the key', () => {
    const model = deviceModel(LAPTOP, { account: { theme: ['cream', 50] } })
    const box = settingsBoxOf(
      model,
      withTheme({ theme: 'cream' }),
      null,
      READING_DEFAULTS,
      true,
    )
    expect(box.account).toEqual({})
    expect(Object.keys(box.devices)).toEqual([LAPTOP.id])
  })
})

describe('a change of a setting on this device', () => {
  it('is stamped and sent to the account', () => {
    const before = COMPUTER_SETTINGS
    const after = withTheme({ theme: 'cream' })
    const names = changedSettings(before, after)
    expect(names).toEqual(['theme'])
    const state = run(
      [{ _tag: 'ChangedAt', names, at: 40 }],
      deviceModel(),
      after,
    )
    expect(state.changed).toBe(true)
    expect(
      settingsBoxOf(state.model, after, null, READING_DEFAULTS).account,
    ).toEqual({
      theme: ['cream', 40],
    })
  })

  it('of a setting kept for this device changes only its own entry', () => {
    const model = deviceModel(LAPTOP, {
      own: ['scheme'],
      account: { scheme: ['light', 10] },
    })
    const after = withTheme({ scheme: 'dark' })
    const state = run(
      [{ _tag: 'ChangedAt', names: ['scheme'], at: 40 }],
      model,
      after,
    )
    const box = settingsBoxOf(state.model, after, null, READING_DEFAULTS)
    expect(box.account.scheme).toEqual(['light', 10])
    expect(box.devices[LAPTOP.id]).toMatchObject({
      at: 40,
      own: { scheme: 'dark' },
    })
  })
})

describe('a setting kept for this device', () => {
  it('never gives its value to the account, which has none yet', () => {
    const shown = withTheme({ scheme: 'dark' })
    const state = run(
      [{ _tag: 'OwnAt', name: 'scheme', own: true, at: 5 }],
      deviceModel(),
      shown,
    )
    const box = settingsBoxOf(state.model, shown, null, READING_DEFAULTS)
    expect(box.account).toEqual({})
    expect(box.devices[LAPTOP.id]?.own).toEqual({ scheme: 'dark' })
  })

  it('stays when the account changes, and goes back to the account value', () => {
    const shown = withTheme({ scheme: 'dark' })
    let state = run(
      [{ _tag: 'OwnAt', name: 'scheme', own: true, at: 5 }],
      deviceModel(),
      shown,
    )
    expect(state.model.own).toEqual(['scheme'])
    // Another device turns the account light
    const applied = applySettingsBox(
      state.model,
      state.settings,
      {
        account: { scheme: ['light', 20] },
        kinds: {},
        devices: {},
      },
      READING_DEFAULTS,
    )
    expect(applied.settings.theme.scheme).toBe('dark')
    // Back to the account
    state = run(
      [{ _tag: 'OwnAt', name: 'scheme', own: false, at: 30 }],
      applied.model,
      applied.settings,
    )
    expect(state.model.own).toEqual([])
    expect(state.settings.theme.scheme).toBe('light')
  })
})

describe('the devices of the key', () => {
  it('each keep their own entry, the later one winning', () => {
    const laptop = settingsBoxOf(
      deviceModel(LAPTOP, { at: 10 }),
      COMPUTER_SETTINGS,
      { order: ['a', 'b'], hidden: [] },
      READING_DEFAULTS,
    )
    const phone = settingsBoxOf(
      deviceModel(PHONE, { at: 20 }),
      COMPUTER_SETTINGS,
      null,
      READING_DEFAULTS,
    )
    const merged = mergeSettingsBox(laptop, phone)
    expect(Object.keys(merged.devices).sort()).toEqual([LAPTOP.id, PHONE.id])
    const renamed = mergeSettingsBox(merged, {
      account: {},
      kinds: {},
      devices: {
        [LAPTOP.id]: {
          name: 'Work',
          kind: 'computer',
          at: 30,
          layout: null,
          own: {},
        },
      },
    })
    expect(renamed.devices[LAPTOP.id]?.name).toBe('Work')
    expect(mergeSettingsBox(renamed, laptop)).toEqual(renamed)
  })

  it('are listed with this device first', () => {
    const model = deviceModel(PHONE, {
      devices: {
        [LAPTOP.id]: {
          name: 'MacBook',
          kind: 'computer',
          at: 1,
          layout: null,
          own: {},
        },
        other: {
          name: 'Desktop',
          kind: 'computer',
          at: 1,
          layout: null,
          own: {},
        },
      },
    })
    expect(devicesOf(model).map((device) => device.name)).toEqual([
      'Phone',
      'Desktop',
      'MacBook',
    ])
  })

  it('can be renamed, which changes the entry of this device', () => {
    const state = run(
      [{ _tag: 'RenamedAt', name: 'Kitchen tablet', at: 50 }],
      deviceModel(),
    )
    const box = settingsBoxOf(
      state.model,
      COMPUTER_SETTINGS,
      null,
      READING_DEFAULTS,
    )
    expect(box.devices[LAPTOP.id]).toMatchObject({
      name: 'Kitchen tablet',
      at: 50,
    })
  })

  it('give a new device their layout and the settings they keep', () => {
    const layout = { order: ['b', 'a'], hidden: ['a'], locked: true }
    const desktop = deviceModel(DESKTOP, {
      own: ['reading.width'],
      account: { scheme: ['dark', 10], 'reading.width': ['medium', 10] },
      devices: {
        [LAPTOP.id]: {
          name: 'MacBook',
          at: 1,
          layout,
          kind: 'computer',
          own: { scheme: 'light', 'reading.fontSize': 22 },
        },
      },
    })
    const state = run([{ _tag: 'SetUpLikeAt', id: LAPTOP.id, at: 60 }], desktop)
    expect(state.layout).toEqual(layout)
    expect(state.model.own).toEqual(['scheme', 'reading.fontSize'])
    expect(state.settings.theme.scheme).toBe('light')
    expect(state.settings.reading.fontSize).toBe(22)
    // Kept here before, not by the other device: back to the account
    expect(state.settings.reading.width).toBe('medium')
    expect(state.model.at).toBe(60)
  })

  it('say it was done in a toast, as the settings change behind the dialog', () => {
    const desktop = deviceModel(DESKTOP, {
      devices: {
        [LAPTOP.id]: {
          name: 'MacBook',
          at: 1,
          layout: null,
          kind: 'computer',
          own: {},
        },
      },
    })
    const step = settingsSyncUpdate(
      { _tag: 'SetUpLikeAt', id: LAPTOP.id, at: 60 },
      desktop,
      COMPUTER_SETTINGS,
      memoryStore(),
      READING_DEFAULTS,
    )
    const asked: ToastMsg[] = []
    const sub = toastRequests()
    sub.init((msg) => asked.push(msg))
    step.cmd.execute(() => undefined)
    sub.release()
    expect(asked).toEqual([showToast('Set up like MacBook', 'Done')])
  })
})

describe('what this device keeps of the settings', () => {
  it('reads back as written, and as empty when it cannot be read', () => {
    const model = deviceModel(LAPTOP, {
      own: ['scheme'],
      account: { scheme: ['dark', 3] },
      at: 3,
    })
    expect(decodeSettingsSync(JSON.stringify(model))).toEqual(model)
    expect(decodeSettingsSync('{')).toEqual(EMPTY_SETTINGS_SYNC)
    expect(decodeSettingsSync(null)).toEqual(EMPTY_SETTINGS_SYNC)
  })

  it('names a new device after what it runs on', () => {
    expect(
      guessDeviceName(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit',
      ),
    ).toBe('iPhone')
    expect(
      guessDeviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)'),
    ).toBe('Mac')
  })

  it('is empty in a box from before the settings synced', () => {
    expect(EMPTY_SETTINGS_BOX).toEqual({ account: {}, kinds: {}, devices: {} })
  })
})

describe('what this device sends back after a sync', () => {
  it('is the value of the account, also one this release cannot show', () => {
    const box: SettingsBox = {
      account: { theme: ['neon', 10], fontSize: [10, 10] },
      kinds: {},
      devices: {},
    }
    const applied = applySettingsBox(
      deviceModel(),
      COMPUTER_SETTINGS,
      box,
      READING_DEFAULTS,
    )
    const sent = settingsBoxOf(
      applied.model,
      applied.settings,
      null,
      READING_DEFAULTS,
    )
    expect(sent.account).toEqual(box.account)
    expect(mergeSettingsBox(sent, box).account).toEqual(box.account)
  })

  it('after a join with Replace, sends none of the settings this device had', () => {
    const custom = withTheme({ theme: 'cream', scheme: 'dark' })
    const applied = applySettingsBox(
      deviceModel(),
      custom,
      { account: { scheme: ['light', 10] }, kinds: {}, devices: {} },
      READING_DEFAULTS,
      true,
    )
    expect(applied.settings.theme.theme).toBe('plain')
    expect(applied.settings.theme.scheme).toBe('light')
    expect(
      settingsBoxOf(applied.model, applied.settings, null, READING_DEFAULTS)
        .account,
    ).toEqual({ scheme: ['light', 10] })
  })

  it('after a join with Replace, keeps the settings this device keeps for itself', () => {
    const applied = applySettingsBox(
      deviceModel(LAPTOP, { own: ['theme'] }),
      withTheme({ theme: 'cream' }),
      EMPTY_SETTINGS_BOX,
      READING_DEFAULTS,
      true,
    )
    expect(applied.settings.theme.theme).toBe('cream')
  })
})

describe('two tabs of one browser', () => {
  it('take what another tab stored of this device since', () => {
    const store = memoryStore()
    const stale = deviceModel(LAPTOP, { at: 1 })
    const newer = deviceModel(
      { ...LAPTOP, name: 'Work' },
      { own: ['scheme'], at: 5 },
    )
    store.write('settings-sync:v1', newer)
    const fresh = freshSettingsSync(stale, store)
    expect(fresh.own).toEqual(['scheme'])
    expect(fresh.device?.name).toBe('Work')
    expect(fresh.at).toBe(5)
    // A pull in the stale tab keeps the setting kept here
    const applied = applySettingsBox(
      fresh,
      withTheme({ scheme: 'dark' }),
      {
        account: { scheme: ['light', 9] },
        kinds: {},
        devices: {},
      },
      READING_DEFAULTS,
    )
    expect(applied.settings.theme.scheme).toBe('dark')
  })

  it('keep one id for this device', () => {
    const store = memoryStore()
    store.write('settings-sync:v1', deviceModel(PHONE))
    const step = settingsSyncUpdate(
      { _tag: 'DeviceMade', device: LAPTOP },
      EMPTY_SETTINGS_SYNC,
      COMPUTER_SETTINGS,
      store,
      READING_DEFAULTS,
    )
    expect(step.model.device).toEqual(PHONE)
  })

  it('keep what this tab knows when nothing newer was stored', () => {
    const model = deviceModel(LAPTOP, { at: 7, own: ['theme'] })
    expect(freshSettingsSync(model, memoryStore())).toBe(model)
  })
})

describe('the guards of the steps', () => {
  it('rename with a name trimmed, never empty, at most 40 characters', () => {
    const at = (name: string) =>
      settingsSyncUpdate(
        { _tag: 'Rename', name },
        deviceModel(),
        COMPUTER_SETTINGS,
        memoryStore(),
        READING_DEFAULTS,
      ).changed
    expect(at('   ')).toBe(false)
    expect(at(' MacBook ')).toBe(false)
    expect(
      run([{ _tag: 'RenamedAt', name: 'x'.repeat(40), at: 1 }], deviceModel())
        .model.device?.name,
    ).toHaveLength(40)
  })

  it('set up like no device but another listed one', () => {
    const model = deviceModel(LAPTOP, {
      devices: {
        [LAPTOP.id]: {
          name: 'MacBook',
          kind: 'computer',
          at: 1,
          layout: null,
          own: {},
        },
      },
    })
    expect(
      run([{ _tag: 'SetUpLikeAt', id: LAPTOP.id, at: 2 }], model).changed,
    ).toBe(false)
    expect(
      run([{ _tag: 'SetUpLikeAt', id: 'gone', at: 2 }], model).changed,
    ).toBe(false)
  })

  it('forget the account and the devices of a key left for another, but what shows here', () => {
    const model = deviceModel(LAPTOP, {
      own: ['scheme'],
      account: { theme: ['cream', 3] },
      devices: {
        other: { name: 'Old', kind: 'computer', at: 1, layout: null, own: {} },
      },
    })
    const state = run([{ _tag: 'NewKey' }], model)
    expect(state.model.account).toEqual({})
    expect(state.model.devices).toEqual({})
    expect(state.model.own).toEqual(['scheme'])
  })

  it('drop names this release does not know', () => {
    const applied = applySettingsBox(
      deviceModel(),
      COMPUTER_SETTINGS,
      {
        account: { later: [1, 1] },
        kinds: {},
        devices: {},
      },
      READING_DEFAULTS,
    )
    expect(applied.model.account).toEqual({})
    expect(
      decodeSettingsSync(
        JSON.stringify({ ...deviceModel(), own: ['scheme', 'later'] }),
      ).own,
    ).toEqual(['scheme'])
  })

  it('name devices of every kind', () => {
    expect(guessDeviceName('(iPad; CPU OS 18_0 like Mac OS X)')).toBe('iPad')
    expect(guessDeviceName('(Linux; Android 15; Pixel)')).toBe('Android')
    expect(guessDeviceName('(Windows NT 10.0; Win64; x64)')).toBe('Windows')
    expect(guessDeviceName('(X11; Linux x86_64)')).toBe('Linux')
    expect(guessDeviceName('')).toBe('Device')
  })
})

describe('a value kept for this device, when the account has none', () => {
  it('goes back to the default, and never reaches the account', () => {
    const shown = withTheme({ scheme: 'dark' })
    const state = run(
      [{ _tag: 'OwnAt', name: 'scheme', own: false, at: 9 }],
      deviceModel(LAPTOP, { own: ['scheme'] }),
      shown,
    )
    expect(state.settings.theme.scheme).toBe('auto')
    expect(
      settingsBoxOf(state.model, state.settings, null, READING_DEFAULTS)
        .account,
    ).toEqual({})
  })

  it('goes back to the default when set up like a device that keeps none', () => {
    const state = run(
      [{ _tag: 'SetUpLikeAt', id: 'phone', at: 9 }],
      deviceModel(LAPTOP, {
        own: ['scheme'],
        devices: {
          phone: { name: 'Phone', kind: 'phone', at: 1, layout: null, own: {} },
        },
      }),
      withTheme({ scheme: 'dark' }),
    )
    expect(state.settings.theme.scheme).toBe('auto')
  })
})

describe('the account settings stored by another tab', () => {
  it('are taken when later, setting by setting', () => {
    const store = memoryStore()
    store.write(
      'settings-sync:v1',
      deviceModel(LAPTOP, {
        account: { theme: ['cream', 20], scheme: ['dark', 1] },
      }),
    )
    const stale = deviceModel(LAPTOP, {
      account: { theme: ['plain', 10], scheme: ['light', 5] },
    })
    expect(freshSettingsSync(stale, store).account).toEqual({
      theme: ['cream', 20],
      scheme: ['light', 5],
    })
  })

  it('stay known after a pull whose box had not seen them yet', () => {
    const model = deviceModel(LAPTOP, { account: { theme: ['cream', 20] } })
    const applied = applySettingsBox(
      model,
      COMPUTER_SETTINGS,
      {
        account: { scheme: ['dark', 3] },
        kinds: {},
        devices: {},
      },
      READING_DEFAULTS,
    )
    expect(applied.model.account).toEqual({
      theme: ['cream', 20],
      scheme: ['dark', 3],
    })
    expect(applied.settings.theme.theme).toBe('cream')
  })
})

describe('another key', () => {
  it('keeps the stamps of the settings shown here', () => {
    const model = deviceModel(LAPTOP, {
      account: { theme: ['cream', 100], scheme: ['dark', 50] },
    })
    const state = run(
      [{ _tag: 'NewKey' }],
      model,
      withTheme({ theme: 'cream' }),
    )
    expect(state.model.account).toEqual({ theme: ['cream', 100] })
  })
})

const withReading = (patch: Partial<Settings['reading']>): Settings => ({
  ...COMPUTER_SETTINGS,
  reading: { ...COMPUTER_SETTINGS.reading, ...patch },
})

describe('the reading settings of each kind of device', () => {
  it('follow a change on the devices of the same kind only', () => {
    // The laptop picks Palatino and a larger text
    const laptopShown = withReading({ font: 'palatino', fontSize: 19 })
    const laptop = run(
      [
        {
          _tag: 'ChangedAt',
          names: ['reading.font', 'reading.fontSize'],
          at: 40,
        },
      ],
      deviceModel(LAPTOP),
      laptopShown,
    )
    const sent = settingsBoxOf(
      laptop.model,
      laptopShown,
      null,
      READING_DEFAULTS,
    )
    expect(sent.account).toEqual({})
    expect(sent.kinds).toEqual({
      computer: {
        'reading.font': ['palatino', 40],
        'reading.fontSize': [19, 40],
      },
    })
    // The phone has its own text size, changed earlier
    const phoneShown = withReading({ fontSize: 17 })
    const phone = run(
      [{ _tag: 'ChangedAt', names: ['reading.fontSize'], at: 10 }],
      deviceModel(PHONE),
      phoneShown,
    )
    const box = mergeSettingsBox(
      sent,
      settingsBoxOf(phone.model, phoneShown, null, READING_DEFAULTS),
    )
    const onPhone = applySettingsBox(
      phone.model,
      phoneShown,
      box,
      READING_DEFAULTS,
    )
    expect(onPhone.settings.reading).toEqual(phoneShown.reading)
    // A second computer of the key follows the laptop
    const onDesktop = applySettingsBox(
      deviceModel(DESKTOP),
      COMPUTER_SETTINGS,
      box,
      READING_DEFAULTS,
    )
    expect(onDesktop.settings.reading.font).toBe('palatino')
    expect(onDesktop.settings.reading.fontSize).toBe(19)
  })

  it('merge per kind and per setting, the later change winning, whichever device merges', () => {
    const a: SettingsBox = {
      account: {},
      kinds: {
        computer: {
          'reading.font': ['iowan', 10],
          'reading.width': ['wide', 30],
        },
        phone: { 'reading.font': ['sans', 5] },
      },
      devices: {},
    }
    const b: SettingsBox = {
      account: {},
      kinds: {
        computer: {
          'reading.font': ['palatino', 20],
          'reading.width': ['narrow', 1],
        },
      },
      devices: {},
    }
    const merged = mergeSettingsBox(a, b)
    expect(merged.kinds).toEqual({
      computer: {
        'reading.font': ['palatino', 20],
        'reading.width': ['wide', 30],
      },
      phone: { 'reading.font': ['sans', 5] },
    })
    expect(canonicalSettings(mergeSettingsBox(b, a))).toBe(
      canonicalSettings(merged),
    )
  })

  it('come from the one value of a box of the release before, for both kinds', () => {
    const before = {
      v: 4,
      settings: {
        account: {
          theme: ['cream', 10],
          'reading.fontSize': [20, 15],
          'reading.font': ['newyork', 16],
        },
        // A device of that release, with no kind
        devices: {
          [LAPTOP.id]: { name: 'MacBook', at: 1, layout: null, own: {} },
        },
      },
    }
    const after = settingsPerKind(before) as { settings: SettingsBox }
    expect(after.settings).toEqual({
      account: { theme: ['cream', 10] },
      kinds: {
        computer: {
          'reading.fontSize': [20, 15],
          'reading.font': ['newyork', 16],
        },
        phone: {
          'reading.fontSize': [20, 15],
          'reading.font': ['newyork', 16],
        },
      },
      // Sent again, with its kind, once that device is updated
      devices: {},
    })
    for (const device of [LAPTOP, PHONE]) {
      const applied = applySettingsBox(
        deviceModel(device),
        COMPUTER_SETTINGS,
        after.settings,
        READING_DEFAULTS,
      )
      expect(applied.settings.reading.fontSize).toBe(20)
      expect(applied.settings.reading.font).toBe('newyork')
      expect(applied.settings.theme.theme).toBe('cream')
    }
    // Settings it cannot read are left for the decoder
    expect(settingsPerKind({ v: 4, settings: 3 })).toEqual({
      v: 4,
      settings: 3,
    })
  })

  it('are neither sent nor taken before this device has its id and kind', () => {
    const shown = withReading({ font: 'palatino' })
    const model = {
      ...EMPTY_SETTINGS_SYNC,
      account: { 'reading.font': ['palatino', 40] as [unknown, number] },
    }
    expect(settingsBoxOf(model, shown, null, READING_DEFAULTS).kinds).toEqual(
      {},
    )
    const applied = applySettingsBox(
      model,
      shown,
      {
        account: {},
        kinds: { computer: { 'reading.font': ['sans', 50] } },
        devices: {},
      },
      READING_DEFAULTS,
    )
    expect(applied.settings.reading.font).toBe('palatino')
  })

  it('keep the kind of this device as it was stored, and read none without it', () => {
    const model = deviceModel(PHONE, { at: 3 })
    expect(decodeSettingsSync(JSON.stringify(model))).toEqual(model)
    expect(
      decodeSettingsSync(
        JSON.stringify({ ...model, device: { id: 'x', name: 'Mac' } }),
      ),
    ).toEqual(EMPTY_SETTINGS_SYNC)
  })

  it('take the kind of a device from what it runs on and its screen', () => {
    expect(
      guessDeviceKind(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
        false,
      ),
    ).toBe('phone')
    expect(
      guessDeviceKind('(Linux; Android 15; Pixel) Mobile Safari', false),
    ).toBe('phone')
    expect(guessDeviceKind('(Linux; Android 15; Tablet) Safari', false)).toBe(
      'computer',
    )
    expect(guessDeviceKind('(Macintosh; Intel Mac OS X 10_15)', false)).toBe(
      'computer',
    )
    // A phone sized touch screen, whatever its browser says
    expect(guessDeviceKind('(Macintosh; Intel Mac OS X 10_15)', true)).toBe(
      'phone',
    )
  })

  it('are taken by Set up like this only from a device of the same kind', () => {
    const layout = { order: ['b', 'a'] }
    const phone = deviceModel(PHONE, {
      own: ['reading.width'],
      account: { scheme: ['dark', 10] },
      devices: {
        [LAPTOP.id]: {
          name: 'MacBook',
          kind: 'computer',
          at: 1,
          layout,
          own: { scheme: 'light', 'reading.fontSize': 22 },
        },
        desktop: {
          name: 'Desktop',
          kind: 'computer',
          at: 1,
          layout: null,
          own: { 'reading.fontSize': 24 },
        },
        other: {
          name: 'Pixel',
          kind: 'phone',
          at: 1,
          layout: null,
          own: { 'reading.fontSize': 19 },
        },
      },
    })
    const shown = withReading({ width: 'narrow', fontSize: 17 })
    const state = run(
      [{ _tag: 'SetUpLikeAt', id: LAPTOP.id, at: 60 }],
      phone,
      shown,
    )
    expect(state.layout).toEqual(layout)
    // The look of the laptop, the reading settings of the phone
    expect(state.model.own).toEqual(['scheme', 'reading.width'])
    expect(state.settings.theme.scheme).toBe('light')
    expect(state.settings.reading).toEqual(shown.reading)
    // Another computer neither
    const fromDesktop = run(
      [{ _tag: 'SetUpLikeAt', id: 'desktop', at: 61 }],
      phone,
      shown,
    )
    expect(fromDesktop.settings.reading.fontSize).toBe(17)
    // Another phone gives its own
    const fromPhone = run(
      [{ _tag: 'SetUpLikeAt', id: 'other', at: 62 }],
      phone,
      shown,
    )
    expect(fromPhone.settings.reading.fontSize).toBe(19)
    expect(fromPhone.model.own).toEqual(['reading.fontSize'])
  })

  it('list each device with its kind', () => {
    const model = deviceModel(PHONE, {
      devices: {
        [LAPTOP.id]: {
          name: 'MacBook',
          kind: 'computer',
          at: 1,
          layout: null,
          own: {},
        },
        pixel: { name: 'Pixel', kind: 'phone', at: 1, layout: null, own: {} },
      },
    })
    expect(devicesOf(model).map((device) => device.kind)).toEqual([
      'phone',
      'computer',
      'phone',
    ])
  })
})

describe('the default reading settings of each kind of device', () => {
  const PHONE_SETTINGS = newSettingsOf('phone', READING_DEFAULTS)

  it('are the defaults of the kind kept, or of the kind decided on start before the device has its id', () => {
    expect(kindHere(deviceModel(PHONE), 'computer')).toBe('phone')
    expect(kindHere(EMPTY_SETTINGS_SYNC, 'phone')).toBe('phone')
    expect(
      readingDefaultsOf(EMPTY_SETTINGS_SYNC, 'phone', READING_DEFAULTS),
    ).toEqual(PHONE_SETTINGS.reading)
    expect(
      readingDefaultsOf(deviceModel(LAPTOP), 'phone', READING_DEFAULTS),
    ).toEqual(COMPUTER_SETTINGS.reading)
  })

  it('come back after a join with Replace whose key has none', () => {
    const applied = applySettingsBox(
      deviceModel(PHONE),
      COMPUTER_SETTINGS,
      EMPTY_SETTINGS_BOX,
      READING_DEFAULTS,
      true,
    )
    expect(applied.settings.reading).toEqual(PHONE_SETTINGS.reading)
  })

  it('come back when a setting kept on a phone goes back to an account with none', () => {
    const state = run(
      [{ _tag: 'OwnAt', name: 'reading.fontSize', own: false, at: 9 }],
      deviceModel(PHONE, { own: ['reading.fontSize'] }),
      {
        ...PHONE_SETTINGS,
        reading: { ...PHONE_SETTINGS.reading, fontSize: 25 },
      },
    )
    expect(state.settings.reading.fontSize).toBe(16)
    expect(
      settingsBoxOf(state.model, state.settings, null, READING_DEFAULTS).kinds,
    ).toEqual({
      phone: {},
    })
  })

  it('come back when a phone is set up like a phone that keeps none', () => {
    const state = run(
      [{ _tag: 'SetUpLikeAt', id: 'other-phone', at: 9 }],
      deviceModel(PHONE, {
        own: ['reading.position'],
        devices: {
          'other-phone': {
            name: 'Other phone',
            kind: 'phone',
            at: 1,
            layout: null,
            own: {},
          },
        },
      }),
      {
        ...PHONE_SETTINGS,
        reading: { ...PHONE_SETTINGS.reading, position: 0.1 },
      },
    )
    expect(state.settings.reading.position).toBe(0.5)
  })

  it('leave a reading setting as it is before the device has its kind', () => {
    const state = run(
      [{ _tag: 'OwnAt', name: 'reading.fontSize', own: false, at: 9 }],
      { ...EMPTY_SETTINGS_SYNC, own: ['reading.fontSize'] },
      withReading({ fontSize: 25 }),
    )
    expect(state.settings.reading.fontSize).toBe(25)
  })

  it('make the id of this device with the kind decided on start', async () => {
    const made: SettingsSyncMsg[] = []
    makeDeviceCmd('phone').execute((msg) => made.push(msg))
    await new Promise((done) => setTimeout(done, 0))
    expect(made[0]).toMatchObject({
      _tag: 'DeviceMade',
      device: { kind: 'phone' },
    })
  })
})

// A browser and the desktop app are both a computer, with a mode of their
// own for a new reader (issue #122)
describe('a reading mode no user picked', () => {
  const WEB_DEFAULTS = withReadingMode(READING_DEFAULTS, 'scroll')
  const WEB_SETTINGS = newSettingsOf('computer', WEB_DEFAULTS)
  const BROWSER: Device = { id: 'browser-id', name: 'Safari', kind: 'computer' }
  const modeOf = (box: SettingsBox) => box.kinds.computer?.['reading.mode']
  const withMode = (
    settings: Settings,
    mode: 'swipe' | 'scroll',
  ): Settings => ({
    ...settings,
    reading: { ...settings.reading, mode },
  })

  it('stays the default of each app on one key, untouched on both', () => {
    const browser = deviceModel(BROWSER)
    const desktop = deviceModel(DESKTOP)
    const fromBrowser = settingsBoxOf(browser, WEB_SETTINGS, null, WEB_DEFAULTS)
    const fromDesktop = settingsBoxOf(
      desktop,
      COMPUTER_SETTINGS,
      null,
      READING_DEFAULTS,
    )
    expect(modeOf(fromBrowser)).toBeUndefined()
    expect(modeOf(fromDesktop)).toBeUndefined()
    const merged = mergeSettingsBox(fromBrowser, fromDesktop)
    expect(
      applySettingsBox(browser, WEB_SETTINGS, merged, WEB_DEFAULTS).settings
        .reading.mode,
    ).toBe('scroll')
    expect(
      applySettingsBox(desktop, COMPUTER_SETTINGS, merged, READING_DEFAULTS)
        .settings.reading.mode,
    ).toBe('swipe')
  })

  it('is never sent, also when it is not the default of the app', () => {
    // A browser that kept Swipe as the default of an earlier release
    const box = settingsBoxOf(
      deviceModel(BROWSER),
      withMode(WEB_SETTINGS, 'swipe'),
      null,
      WEB_DEFAULTS,
    )
    expect(modeOf(box)).toBeUndefined()
  })

  it('shows the default of the app, when kept by an earlier release', () => {
    const kept = { ...WEB_SETTINGS.reading, mode: 'swipe' as const }
    expect(
      withUnpicked(deviceModel(BROWSER), kept, WEB_DEFAULTS.computer).mode,
    ).toBe('scroll')
    // Picked here, taken from the box, or kept for this device: as it is
    const picked = deviceModel(BROWSER, {
      account: { 'reading.mode': ['swipe', 7] },
    })
    expect(withUnpicked(picked, kept, WEB_DEFAULTS.computer).mode).toBe('swipe')
    const own = deviceModel(BROWSER, { own: ['reading.mode'] })
    expect(withUnpicked(own, kept, WEB_DEFAULTS.computer).mode).toBe('swipe')
  })

  it('is never taken from a box with no pick, as an older release sends it', () => {
    // A web tab of the release before, which followed a Scroll no user
    // picked from a newer tab, sends it stamped 0
    const box: SettingsBox = {
      account: {},
      kinds: { computer: { 'reading.mode': ['scroll', 0] } },
      devices: {},
    }
    const applied = applySettingsBox(
      deviceModel(DESKTOP),
      COMPUTER_SETTINGS,
      box,
      READING_DEFAULTS,
    )
    expect(applied.settings.reading.mode).toBe('swipe')
    expect(applied.model.account['reading.mode']).toBeUndefined()
  })

  it('reaches the other computers once picked on one', () => {
    // Picked on the desktop app
    const desktop = run(
      [{ _tag: 'ChangedAt', names: ['reading.mode'], at: 20 }],
      deviceModel(DESKTOP),
      withMode(COMPUTER_SETTINGS, 'scroll'),
    )
    const fromDesktop = settingsBoxOf(
      desktop.model,
      desktop.settings,
      null,
      READING_DEFAULTS,
    )
    expect(modeOf(fromDesktop)).toEqual(['scroll', 20])
    // Picked in a browser
    const browser = run(
      [{ _tag: 'ChangedAt', names: ['reading.mode'], at: 30 }],
      deviceModel(BROWSER),
      withMode(WEB_SETTINGS, 'swipe'),
      WEB_DEFAULTS,
    )
    const fromBrowser = settingsBoxOf(
      browser.model,
      browser.settings,
      null,
      WEB_DEFAULTS,
    )
    // The later pick wins on both
    const merged = mergeSettingsBox(fromDesktop, fromBrowser)
    expect(
      applySettingsBox(
        desktop.model,
        desktop.settings,
        merged,
        READING_DEFAULTS,
      ).settings.reading.mode,
    ).toBe('swipe')
    // And a desktop app that never picked takes it too
    expect(
      applySettingsBox(
        deviceModel(DESKTOP),
        withMode(COMPUTER_SETTINGS, 'swipe'),
        fromDesktop,
        READING_DEFAULTS,
      ).settings.reading.mode,
    ).toBe('scroll')
  })

  it('goes back to the default of the app with Reset and with no shared value', () => {
    const reset = readingUpdate(
      { _tag: 'Reset' },
      { ...WEB_SETTINGS.reading, mode: 'swipe' },
      memoryStore(),
      readingDefaultsOf(deviceModel(BROWSER), 'computer', WEB_DEFAULTS),
    )[0]
    expect(reset.mode).toBe('scroll')
    const back = run(
      [{ _tag: 'OwnAt', name: 'reading.mode', own: false, at: 9 }],
      deviceModel(BROWSER, { own: ['reading.mode'] }),
      withMode(WEB_SETTINGS, 'swipe'),
      WEB_DEFAULTS,
    )
    expect(back.settings.reading.mode).toBe('scroll')
  })
})
