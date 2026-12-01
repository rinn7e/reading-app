/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'
import { Cmd, Task } from 'tea-cup-fp'

import {
  DEFAULT_READING,
  type Reading,
  ReadingFontCodec,
  ReadingWidthCodec,
  clampReading,
} from '../reading/reading'
import { type Store } from '../store'
import {
  ColorSchemeCodec,
  DEFAULT_THEME,
  ThemeIdCodec,
  type ThemeModel,
  clampFontSize,
} from '../theme/theme'

// The settings in the box of a sync key, whatever the app, so the key
// carries the whole account (`doc/account-model.md`):
//
// - the settings of the account, the same on every device: the theme, its
//   scheme, the font size of the app, the darker text and each reading
//   setting, each with when it last changed, so the later change wins per
//   setting;
// - the settings of each device, under a random id: its name, the layout
//   of its panels and the account settings it keeps for itself (its own
//   value, which a change elsewhere does not reach), so a new or cleared
//   device can take the settings of another ("Set up like").
//
// The components of the settings (`theme`, `reading`, `layout`) stay as
// they are, kept on the device; this module reads them for the box and
// writes the box back into them. A device keeps here, apart from them, the
// account settings as it knows them (`account`, also for one it keeps for
// itself), which of them it keeps for itself (`own`), its id and name, and
// the devices of the box (`devices`), to list them

// --- The settings

// What the account settings are read from and written to: the theme and
// the reading settings of the app
export interface Settings {
  theme: ThemeModel
  reading: Reading
}

export const DEFAULT_SETTINGS: Settings = {
  theme: DEFAULT_THEME,
  reading: DEFAULT_READING,
}

// The name of each account setting in the box
export const SettingNameCodec = t.keyof({
  theme: null,
  scheme: null,
  fontSize: null,
  darkerText: null,
  'reading.fontSize': null,
  'reading.lineHeight': null,
  'reading.width': null,
  'reading.font': null,
  'reading.sentenceLines': null,
  'reading.position': null,
  'reading.focusPosition': null,
})
export type SettingName = t.TypeOf<typeof SettingNameCodec>

interface Setting<A> {
  // As the settings show it
  label: string
  codec: t.Decoder<unknown, A>
  get: (settings: Settings) => A
  set: (settings: Settings, value: A) => Settings
}

const themeSetting = <K extends keyof ThemeModel>(
  label: string,
  key: K,
  codec: t.Decoder<unknown, ThemeModel[K]>,
  clamp: (value: ThemeModel[K]) => ThemeModel[K] = (value) => value,
): Setting<ThemeModel[K]> => ({
  label,
  codec,
  get: (settings) => settings.theme[key],
  set: (settings, value) => ({
    ...settings,
    theme: { ...settings.theme, [key]: clamp(value) },
  }),
})

const readingSetting = <K extends keyof Reading>(
  label: string,
  key: K,
  codec: t.Decoder<unknown, Reading[K]>,
): Setting<Reading[K]> => ({
  label,
  codec,
  get: (settings) => settings.reading[key],
  set: (settings, value) => ({
    ...settings,
    reading: clampReading({ ...settings.reading, [key]: value }),
  }),
})

// Every account setting, in the order the settings list them
const SETTINGS: Record<SettingName, Setting<unknown>> = {
  theme: themeSetting('Theme', 'theme', ThemeIdCodec),
  scheme: themeSetting('Appearance', 'scheme', ColorSchemeCodec),
  fontSize: themeSetting('Font size', 'fontSize', t.number, clampFontSize),
  darkerText: themeSetting('Darker text', 'darkerText', t.boolean),
  'reading.fontSize': readingSetting('Text size', 'fontSize', t.number),
  'reading.lineHeight': readingSetting('Line spacing', 'lineHeight', t.number),
  'reading.width': readingSetting('Width', 'width', ReadingWidthCodec),
  'reading.font': readingSetting('Font', 'font', ReadingFontCodec),
  'reading.sentenceLines': readingSetting(
    'Sentences',
    'sentenceLines',
    t.boolean,
  ),
  'reading.position': readingSetting('Position', 'position', t.number),
  'reading.focusPosition': readingSetting(
    'Position (focus)',
    'focusPosition',
    t.number,
  ),
} as Record<SettingName, Setting<unknown>>

export const SETTING_NAMES = Object.keys(SETTINGS) as SettingName[]

export const settingLabel = (name: SettingName): string => SETTINGS[name].label

// The account settings of the look of the app (the Customize tab), then
// the ones of the reader (its Aa)
export const SETTING_GROUPS: { title: string; names: SettingName[] }[] = [
  {
    title: 'Customize',
    names: SETTING_NAMES.filter((name) => !name.startsWith('reading.')),
  },
  {
    title: 'Reader',
    names: SETTING_NAMES.filter((name) => name.startsWith('reading.')),
  },
]

export const settingValue = (settings: Settings, name: SettingName): unknown =>
  SETTINGS[name].get(settings)

// The settings with one of them set to a value of the box; a value this
// release cannot read leaves them as they are
export const withSetting = (
  settings: Settings,
  name: SettingName,
  value: unknown,
): Settings => {
  const setting = SETTINGS[name]
  const decoded = setting.codec.decode(value)
  return isRight(decoded) ? setting.set(settings, decoded.right) : settings
}

// The account settings that differ between two
export const changedSettings = (
  before: Settings,
  after: Settings,
): SettingName[] =>
  SETTING_NAMES.filter(
    (name) => settingValue(before, name) !== settingValue(after, name),
  )

// --- The box

// An account setting: its value, and when it last changed (0: changed
// before settings synced, so any change made since wins over it)
const SettingEntryCodec = t.tuple([t.unknown, t.number])
export type SettingEntry = t.TypeOf<typeof SettingEntryCodec>

// A device of the key, by its random id: its name, when its entry last
// changed (its name, its layout or the settings it keeps for itself; only
// that device writes it), the layout of its panels as the layout keeps it
// (`StoredLayout`, read by the app), and its own value of each account
// setting it keeps for itself
export const DeviceEntryCodec = t.type({
  name: t.string,
  at: t.number,
  layout: t.unknown,
  own: t.record(t.string, t.unknown),
})
export type DeviceEntry = t.TypeOf<typeof DeviceEntryCodec>

export const SettingsBoxCodec = t.type({
  account: t.record(t.string, SettingEntryCodec),
  devices: t.record(t.string, DeviceEntryCodec),
})
export type SettingsBox = t.TypeOf<typeof SettingsBoxCodec>

// A box from before the settings synced
export const EMPTY_SETTINGS_BOX: SettingsBox = { account: {}, devices: {} }

// A value as JSON whatever the order of its keys, so two devices compare
// and order the same values the same way
export const canonicalJson = (value: unknown): string =>
  JSON.stringify(sortedKeys(value))

const sortedKeys = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(sortedKeys)
    : typeof value === 'object' && value !== null
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
            .map(([key, each]) => [key, sortedKeys(each)]),
        )
      : value

// The later of two entries by their time; on a tie the same one whichever
// device merges
const laterBy =
  <A>(at: (entry: A) => number) =>
  (x: A, y: A): A =>
    at(x) !== at(y)
      ? at(x) > at(y)
        ? x
        : y
      : canonicalJson(x) >= canonicalJson(y)
        ? x
        : y

const mergeRecords = <A>(
  a: Record<string, A>,
  b: Record<string, A>,
  later: (x: A, y: A) => A,
): Record<string, A> => {
  const merged: Record<string, A> = {}
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[key]
    const y = b[key]
    const entry = x === undefined ? y : y === undefined ? x : later(x, y)
    if (entry !== undefined) {
      merged[key] = entry
    }
  }
  return merged
}

// Two boxes of settings as one: per account setting the later change, per
// device its later entry
export const mergeSettingsBox = (
  a: SettingsBox,
  b: SettingsBox,
): SettingsBox => ({
  account: mergeRecords(
    a.account,
    b.account,
    laterBy((entry) => entry[1]),
  ),
  devices: mergeRecords(
    a.devices,
    b.devices,
    laterBy((entry) => entry.at),
  ),
})

// The settings of a box, whatever the order of their keys: whether a merge
// changed them
export const canonicalSettings = (box: SettingsBox): string =>
  canonicalJson(box)

// --- What this device keeps

export interface Device {
  id: string
  name: string
}

export interface SettingsSyncModel {
  // This device, none until its id is made
  device: Device | null
  // The account settings as this device knows them, each with when it
  // last changed; a setting this device keeps for itself keeps here the
  // value of the account, so it can go back to it
  account: Record<string, SettingEntry>
  // The account settings this device keeps for itself
  own: SettingName[]
  // When the entry of this device last changed: its name, its layout or
  // the settings it keeps for itself
  at: number
  // The devices of the key, as the last sync found them, this one included
  devices: Record<string, DeviceEntry>
}

export const EMPTY_SETTINGS_SYNC: SettingsSyncModel = {
  device: null,
  account: {},
  own: [],
  at: 0,
  devices: {},
}

const StoredCodec = t.type({
  device: t.union([t.type({ id: t.string, name: t.string }), t.null]),
  account: t.record(t.string, SettingEntryCodec),
  own: t.array(t.string),
  at: t.number,
  devices: t.record(t.string, DeviceEntryCodec),
})

export const SETTINGS_SYNC_KEY = 'settings-sync:v1'

export const decodeSettingsSync = (raw: string | null): SettingsSyncModel => {
  if (raw === null) {
    return EMPTY_SETTINGS_SYNC
  }
  try {
    const decoded = StoredCodec.decode(JSON.parse(raw))
    return isRight(decoded)
      ? {
          ...decoded.right,
          own: decoded.right.own.filter(SettingNameCodec.is),
        }
      : EMPTY_SETTINGS_SYNC
  } catch {
    return EMPTY_SETTINGS_SYNC
  }
}

export const loadSettingsSync = (store: Store): SettingsSyncModel =>
  decodeSettingsSync(store.read(SETTINGS_SYNC_KEY))

export const isOwn = (model: SettingsSyncModel, name: SettingName): boolean =>
  model.own.includes(name)

// The settings of this device in the box. With `replace` (a join with
// Replace) it sends no account setting, and takes the ones of the key.
// An account setting known goes as it is known, also one this release
// cannot show (a theme of a newer release) or shows within its own limits,
// so it never writes over the choice of another device. One never changed
// since settings synced goes with the time 0 when it is not the default,
// so a box with none takes it and any change made since wins over it
export const settingsBoxOf = (
  model: SettingsSyncModel,
  settings: Settings,
  // The layout of the panels as the layout keeps it (`StoredLayout`)
  layout: unknown,
  replace = false,
): SettingsBox => {
  const account: Record<string, SettingEntry> = {}
  if (!replace) {
    for (const name of SETTING_NAMES) {
      const known = model.account[name]
      const value = settingValue(settings, name)
      if (known !== undefined) {
        account[name] = known
      } else if (
        !isOwn(model, name) &&
        value !== settingValue(DEFAULT_SETTINGS, name)
      ) {
        account[name] = [value, 0]
      }
    }
  }
  const devices: Record<string, DeviceEntry> =
    model.device === null
      ? {}
      : {
          [model.device.id]: {
            name: model.device.name,
            at: model.at,
            layout,
            own: Object.fromEntries(
              model.own.map((name) => [name, settingValue(settings, name)]),
            ),
          },
        }
  return { account, devices }
}

// The settings with the account settings of the box, but the ones this
// device keeps for itself
const withAccount = (model: SettingsSyncModel, settings: Settings): Settings =>
  SETTING_NAMES.reduce((shown, name) => {
    const entry = model.account[name]
    return entry === undefined || isOwn(model, name)
      ? shown
      : withSetting(shown, name, entry[0])
  }, settings)

// The settings with some back to the value of the account, the default
// when the account has none (no device changed it), so the value this
// device had never reaches the account
const backToAccount = (
  model: SettingsSyncModel,
  settings: Settings,
  names: SettingName[],
): Settings =>
  names.reduce(
    (shown, name) =>
      withSetting(
        shown,
        name,
        model.account[name]?.[0] ?? settingValue(DEFAULT_SETTINGS, name),
      ),
    settings,
  )

const laterEntry = laterBy((entry: SettingEntry) => entry[1])

// The account settings known, only the names this release knows
const knownAccount = (
  account: Record<string, SettingEntry>,
): Record<string, SettingEntry> =>
  Object.fromEntries(
    Object.entries(account).filter(([name]) => SettingNameCodec.is(name)),
  )

// A merged box made true on this device: the account settings it does not
// keep for itself, and the devices to list. The entry of this device is
// its own, written only here. After a join with Replace (`replace`) an
// account setting the key has none of goes back to the default, so the
// settings this device had never reach the account
export const applySettingsBox = (
  model: SettingsSyncModel,
  settings: Settings,
  box: SettingsBox,
  replace = false,
): { model: SettingsSyncModel; settings: Settings } => {
  // A later entry known here (another tab stored it since this box was
  // built) stays, to go at the next sync; Replace takes the key alone
  const account = knownAccount(box.account)
  const next: SettingsSyncModel = {
    ...model,
    account: replace
      ? account
      : mergeRecords(account, knownAccount(model.account), laterEntry),
    devices: box.devices,
  }
  const base = replace
    ? backToAccount(
        next,
        settings,
        SETTING_NAMES.filter(
          (name) => !isOwn(next, name) && next.account[name] === undefined,
        ),
      )
    : settings
  return { model: next, settings: withAccount(next, base) }
}

// What this tab knows of this device, with what another tab of the same
// browser stored since: its id, its name, the settings it keeps for itself
// and when its entry changed, and each account setting changed later.
// Several tabs share one store, so a tab reads it before it writes, and
// never writes back a state another tab changed
export const freshSettingsSync = (
  model: SettingsSyncModel,
  store: Store,
): SettingsSyncModel => {
  const stored = loadSettingsSync(store)
  if (stored.device === null) {
    return model
  }
  const newer =
    model.device === null ||
    stored.device.id !== model.device.id ||
    stored.at > model.at
  const account = mergeRecords(model.account, stored.account, laterEntry)
  const sameAccount = canonicalJson(account) === canonicalJson(model.account)
  return !newer && sameAccount
    ? model
    : {
        ...model,
        account,
        ...(newer
          ? { device: stored.device, own: stored.own, at: stored.at }
          : {}),
      }
}

// The devices to list: this one first, then the others by name
export const devicesOf = (
  model: SettingsSyncModel,
): { id: string; name: string; here: boolean }[] => {
  const here = model.device
  const others = Object.entries(model.devices)
    .filter(([id]) => id !== here?.id)
    .map(([id, entry]) => ({ id, name: entry.name, here: false }))
    .sort((x, y) => x.name.localeCompare(y.name) || (x.id < y.id ? -1 : 1))
  return here === null
    ? others
    : [{ id: here.id, name: here.name, here: true }, ...others]
}

// A name for a new device, from what the browser says it runs on; the user
// can give it another
export const guessDeviceName = (userAgent: string): string =>
  /iPhone/.test(userAgent)
    ? 'iPhone'
    : /iPad/.test(userAgent)
      ? 'iPad'
      : /Android/.test(userAgent)
        ? 'Android'
        : /Mac/.test(userAgent)
          ? 'Mac'
          : /Windows/.test(userAgent)
            ? 'Windows'
            : /Linux/.test(userAgent)
              ? 'Linux'
              : 'Device'

export const DEVICE_NAME_MAX = 40

// --- The steps

export type SettingsSyncMsg =
  // This device gets its random id and a name, once
  | { _tag: 'MakeDevice' }
  | { _tag: 'DeviceMade'; device: Device }
  // Account settings changed here (the theme or the reading settings),
  // stamped in a `Cmd`
  | { _tag: 'Changed'; names: SettingName[] }
  | { _tag: 'ChangedAt'; names: SettingName[]; at: number }
  // The layout of the panels changed here
  | { _tag: 'LayoutChanged' }
  | { _tag: 'LayoutChangedAt'; at: number }
  // Keep a setting for this device, or go back to the account value
  | { _tag: 'SetOwn'; name: SettingName; own: boolean }
  | { _tag: 'OwnAt'; name: SettingName; own: boolean; at: number }
  | { _tag: 'Rename'; name: string }
  | { _tag: 'RenamedAt'; name: string; at: number }
  // Another key: the account settings and the devices of the one before
  // are forgotten, until the first sync of this one, but the stamps of the
  // values shown here
  | { _tag: 'NewKey' }
  // Take the layout and the settings of another device of the key
  | { _tag: 'SetUpLike'; id: string }
  | { _tag: 'SetUpLikeAt'; id: string; at: number }
  // Take the layout and the settings of the device a backup file was
  // made on (`reader-ui/sync/backup`), the same way
  | { _tag: 'TakeDevice'; entry: DeviceEntry }
  | { _tag: 'TakeDeviceAt'; entry: DeviceEntry; at: number }
  // Another tab stored this state: taken here, not written again
  | { _tag: 'Followed'; model: SettingsSyncModel }
  | { _tag: 'Saved' }

// What a step made true: the settings to show here when it changed them,
// a layout to take as the layout keeps it, and whether what this device
// sends changed, so it syncs soon
export interface SettingsSyncStep {
  model: SettingsSyncModel
  cmd: Cmd<SettingsSyncMsg>
  settings: Settings | null
  layout: unknown
  changed: boolean
}

export const saveSettingsSyncCmd = (
  store: Store,
  model: SettingsSyncModel,
): Cmd<SettingsSyncMsg> =>
  Task.attempt(
    Task.fromLambda(() => store.write(SETTINGS_SYNC_KEY, model)),
    // Not kept: only lost on the next visit
    (): SettingsSyncMsg => ({ _tag: 'Saved' }),
  )

const stampCmd = (msg: (at: number) => SettingsSyncMsg): Cmd<SettingsSyncMsg> =>
  Task.perform(
    Task.succeed(null).map(() => Date.now()),
    msg,
  )

export const makeDeviceCmd = (): Cmd<SettingsSyncMsg> =>
  Task.perform(
    Task.succeed(null).map((): Device => ({
      id: crypto.randomUUID(),
      name: guessDeviceName(navigator.userAgent),
    })),
    (device): SettingsSyncMsg => ({ _tag: 'DeviceMade', device }),
  )

export const settingsSyncUpdate = (
  msg: SettingsSyncMsg,
  known: SettingsSyncModel,
  settings: Settings,
  store: Store,
): SettingsSyncStep => {
  const model = freshSettingsSync(known, store)
  const none: SettingsSyncStep = {
    model,
    cmd: Cmd.none(),
    settings: null,
    layout: null,
    changed: false,
  }
  const stamp = (cmd: Cmd<SettingsSyncMsg>): SettingsSyncStep => ({
    ...none,
    cmd,
  })
  const saved = (
    next: SettingsSyncModel,
    shown: Settings | null = null,
    layout: unknown = null,
  ): SettingsSyncStep => ({
    model: next,
    cmd: saveSettingsSyncCmd(store, next),
    settings: shown,
    layout,
    changed: true,
  })
  // What another device keeps for itself, kept here too, and every other
  // setting back to the account, with its layout
  const setUpLike = (other: DeviceEntry, at: number): SettingsSyncStep => {
    const own = SETTING_NAMES.filter((name) => name in other.own)
    const next: SettingsSyncModel = { ...model, own, at }
    const shown = own.reduce(
      (each, name) => withSetting(each, name, other.own[name]),
      backToAccount(
        next,
        settings,
        SETTING_NAMES.filter((name) => !own.includes(name)),
      ),
    )
    return saved(next, shown, other.layout)
  }
  switch (msg._tag) {
    case 'MakeDevice':
      return model.device === null ? stamp(makeDeviceCmd()) : none
    case 'DeviceMade':
      return model.device === null
        ? saved({ ...model, device: msg.device })
        : none
    case 'Changed':
      return msg.names.length === 0
        ? none
        : stamp(stampCmd((at) => ({ _tag: 'ChangedAt', names: msg.names, at })))
    case 'ChangedAt': {
      // A setting kept here changes the entry of this device; any other,
      // the account, with its value now
      const account = { ...model.account }
      let at = model.at
      for (const name of msg.names) {
        if (isOwn(model, name)) {
          at = msg.at
        } else {
          account[name] = [settingValue(settings, name), msg.at]
        }
      }
      return saved({ ...model, account, at })
    }
    case 'LayoutChanged':
      return stamp(stampCmd((at) => ({ _tag: 'LayoutChangedAt', at })))
    case 'LayoutChangedAt':
      return saved({ ...model, at: msg.at })
    case 'SetOwn':
      return isOwn(model, msg.name) === msg.own
        ? none
        : stamp(
            stampCmd((at) => ({
              _tag: 'OwnAt',
              name: msg.name,
              own: msg.own,
              at,
            })),
          )
    case 'OwnAt': {
      if (isOwn(model, msg.name) === msg.own) {
        return none
      }
      if (msg.own) {
        // The value shown stays, and the account keeps its own: a value
        // kept here never goes to the other devices
        return saved({
          ...model,
          own: SETTING_NAMES.filter(
            (name) => name === msg.name || isOwn(model, name),
          ),
          at: msg.at,
        })
      }
      // Back to the value of the account; with none known yet, the value
      // shown stays
      const next: SettingsSyncModel = {
        ...model,
        own: model.own.filter((name) => name !== msg.name),
        at: msg.at,
      }
      return saved(next, backToAccount(next, settings, [msg.name]))
    }
    case 'Rename': {
      const name = msg.name.trim().slice(0, DEVICE_NAME_MAX)
      return model.device === null || name === '' || model.device.name === name
        ? none
        : stamp(stampCmd((at) => ({ _tag: 'RenamedAt', name, at })))
    }
    case 'RenamedAt':
      return model.device === null
        ? none
        : saved({
            ...model,
            device: { ...model.device, name: msg.name },
            at: msg.at,
          })
    case 'SetUpLike':
      return model.devices[msg.id] === undefined || msg.id === model.device?.id
        ? none
        : stamp(stampCmd((at) => ({ _tag: 'SetUpLikeAt', id: msg.id, at })))
    case 'SetUpLikeAt': {
      const other = model.devices[msg.id]
      return other === undefined || msg.id === model.device?.id
        ? none
        : setUpLike(other, msg.at)
    }
    case 'TakeDevice':
      return stamp(
        stampCmd((at) => ({ _tag: 'TakeDeviceAt', entry: msg.entry, at })),
      )
    case 'TakeDeviceAt':
      return setUpLike(msg.entry, msg.at)
    case 'NewKey':
      // A change made here keeps its stamp, so the later change still wins
      // against the new key; every other entry was of the key before
      return saved({
        ...model,
        account: Object.fromEntries(
          Object.entries(model.account).filter(
            ([name, entry]) =>
              SettingNameCodec.is(name) &&
              !isOwn(model, name) &&
              canonicalJson(entry[0]) ===
                canonicalJson(settingValue(settings, name)),
          ),
        ),
        devices: {},
      })
    case 'Followed':
      return { ...none, model: msg.model }
    case 'Saved':
      return none
  }
}
