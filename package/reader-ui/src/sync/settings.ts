/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'
import { Cmd, Task } from 'tea-cup-fp'

import { PHONE_QUERY } from '../overlay/overlay'
import {
  type Reading,
  type ReadingDefaults,
  ReadingFontCodec,
  ReadingModeCodec,
  ReadingWidthCodec,
  clampReading,
} from '../reading/reading'
import { type Store } from '../store'
import {
  ADD_MISSING_CHAPTERS,
  ColorSchemeCodec,
  DEFAULT_THEME,
  ThemeIdCodec,
  type ThemeModel,
  clampFontSize,
} from '../theme/theme'
import { showToastCmd } from '../toast/toast'

// The settings in the box of a sync key, whatever the app, so the key
// carries the whole account (`doc/account-model.md`):
//
// - the settings of the account, the same on every device: the theme, its
//   scheme, the font size of the app, the darker text and, in the ebook
//   reader, the chapters missing from the contents, each with when it last
//   changed, so the later change wins per setting;
// - the settings of each kind of device (`DeviceKind`, phones and
//   computers): each reading setting, the same on every device of that
//   kind, merged per kind as the account settings are;
// - the settings of each device, under a random id: its name, its kind,
//   the layout of its panels and the shared settings it keeps for itself
//   (its own value, which a change elsewhere does not reach), so a new or
//   cleared device can take the settings of another ("Set up like").
//
// The components of the settings (`theme`, `reading`, `layout`) stay as
// they are, kept on the device; this module reads them for the box and
// writes the box back into them. A device keeps here, apart from them, the
// shared settings as it knows them (`account`: the account settings and
// the reading settings of its kind, also for one it keeps for itself),
// which of them it keeps for itself (`own`), its id, name and kind, and the
// devices of the box (`devices`), to list them

// --- The settings

// What the account settings are read from and written to: the theme and
// the reading settings of the app
export interface Settings {
  theme: ThemeModel
  reading: Reading
}

// The name of each account setting in the box
export const SettingNameCodec = t.keyof({
  theme: null,
  scheme: null,
  fontSize: null,
  darkerText: null,
  addMissingChapters: null,
  'reading.fontSize': null,
  'reading.lineHeight': null,
  'reading.width': null,
  'reading.font': null,
  'reading.sentenceLines': null,
  'reading.position': null,
  'reading.focusPosition': null,
  'reading.mode': null,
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
  addMissingChapters: themeSetting(
    ADD_MISSING_CHAPTERS,
    'addMissingChapters',
    t.boolean,
  ),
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
  'reading.mode': readingSetting('Mode', 'mode', ReadingModeCodec),
} as Record<SettingName, Setting<unknown>>

export const SETTING_NAMES = Object.keys(SETTINGS) as SettingName[]

export const settingLabel = (name: SettingName): string => SETTINGS[name].label

// The settings kept per kind of device: the ones of the reader, since a
// phone and a computer want another text size, column and font
export const isPerKind = (name: string): boolean => name.startsWith('reading.')

export const PER_KIND_NAMES = SETTING_NAMES.filter(isPerKind)

// The settings of the look of the app (the Customize tab), shared by the
// account, then the ones of the reader (its Aa), shared by the devices of
// one kind (`perKind`)
export const SETTING_GROUPS: {
  title: string
  perKind: boolean
  names: SettingName[]
}[] = [
  {
    title: 'Customize',
    perKind: false,
    names: SETTING_NAMES.filter((name) => !isPerKind(name)),
  },
  {
    title: 'Reader',
    perKind: true,
    names: PER_KIND_NAMES,
  },
]

// --- The kind of a device

// A phone (the iPhone app, a browser of a phone sized touch screen) or a
// computer (every other device): the reading settings are shared by the
// devices of one kind
export const DeviceKindCodec = t.keyof({ phone: null, computer: null })
export type DeviceKind = t.TypeOf<typeof DeviceKindCodec>

export const DEVICE_KINDS: DeviceKind[] = ['computer', 'phone']

// The kind of this device, from what the browser says it runs on and
// whether its screen is the size of a phone and is touched (`PHONE_QUERY`
// and a coarse pointer), so a narrow window of a computer stays a
// computer. Decided once, when the device gets its id, and kept with it
export const guessDeviceKind = (
  userAgent: string,
  phoneScreen: boolean,
): DeviceKind =>
  /iPhone|iPod/.test(userAgent) ||
  (/Android/.test(userAgent) && /Mobile/.test(userAgent)) ||
  phoneScreen
    ? 'phone'
    : 'computer'

export const PHONE_SCREEN_QUERY = `${PHONE_QUERY} and (pointer: coarse)`

// As the Sync section names them
export const kindName = (kind: DeviceKind): string =>
  kind === 'phone' ? 'Phone' : 'Computer'

export const kindPlural = (kind: DeviceKind): string =>
  kind === 'phone' ? 'phones' : 'computers'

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

// A shared setting (of the account, or of a kind of device): its value,
// and when it last changed (0: changed
// before settings synced, so any change made since wins over it)
const SettingEntryCodec = t.tuple([t.unknown, t.number])
export type SettingEntry = t.TypeOf<typeof SettingEntryCodec>

// A device of the key, by its random id: its name, when its entry last
// changed (its name, its kind, its layout or the settings it keeps for
// itself; only that device writes it), the layout of its panels as the
// layout keeps it (`StoredLayout`, read by the app), and its own value of
// each shared setting it keeps for itself
export const DeviceEntryCodec = t.type({
  name: t.string,
  kind: DeviceKindCodec,
  at: t.number,
  layout: t.unknown,
  own: t.record(t.string, t.unknown),
})
export type DeviceEntry = t.TypeOf<typeof DeviceEntryCodec>

// The settings of a box: the account settings, by name; the reading
// settings of each kind of device, by kind then by name; and the devices
export const SettingsBoxCodec = t.type({
  account: t.record(t.string, SettingEntryCodec),
  kinds: t.record(t.string, t.record(t.string, SettingEntryCodec)),
  devices: t.record(t.string, DeviceEntryCodec),
})
export type SettingsBox = t.TypeOf<typeof SettingsBoxCodec>

// A box from before the settings synced
export const EMPTY_SETTINGS_BOX: SettingsBox = {
  account: {},
  kinds: {},
  devices: {},
}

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

const laterEntry = laterBy((entry: SettingEntry) => entry[1])

// Two boxes of settings as one: per account setting the later change, per
// kind of device and reading setting the later change, per device its
// later entry
export const mergeSettingsBox = (
  a: SettingsBox,
  b: SettingsBox,
): SettingsBox => ({
  account: mergeRecords(a.account, b.account, laterEntry),
  kinds: mergeRecords(a.kinds, b.kinds, (x, y) =>
    mergeRecords(x, y, laterEntry),
  ),
  devices: mergeRecords(
    a.devices,
    b.devices,
    laterBy((entry) => entry.at),
  ),
})

// The settings of a box of the release before the kinds, as the step of
// snapshot format 5 of the RSS reader and 4 of the ebook reader
// (`SNAPSHOT_STEPS` of each app): its one value of each reading setting,
// with its time, goes to every kind, so nothing changes on the day of the
// update, and leaves the account settings. The entries of its devices,
// which have no kind, are dropped: such a device refuses the new box until
// it is updated, and then sends its entry again, with its kind. Settings
// it cannot read are left for the decoder of the snapshot to refuse
export const settingsPerKind = (
  snapshot: Record<string, unknown>,
): Record<string, unknown> => {
  const settings = snapshot.settings
  if (!t.UnknownRecord.is(settings) || !t.UnknownRecord.is(settings.account)) {
    return snapshot
  }
  const account = settings.account
  const entries = Object.entries(account)
  const reading = Object.fromEntries(
    entries.filter(([name]) => isPerKind(name)),
  )
  return {
    ...snapshot,
    settings: {
      ...settings,
      devices: {},
      account: Object.fromEntries(entries.filter(([name]) => !isPerKind(name))),
      kinds:
        Object.keys(reading).length === 0
          ? {}
          : Object.fromEntries(DEVICE_KINDS.map((kind) => [kind, reading])),
    },
  }
}

// The settings of a box, whatever the order of their keys: whether a merge
// changed them
export const canonicalSettings = (box: SettingsBox): string =>
  canonicalJson(box)

// --- What this device keeps

export interface Device {
  id: string
  name: string
  kind: DeviceKind
}

export interface SettingsSyncModel {
  // This device, none until its id is made
  device: Device | null
  // The shared settings as this device knows them, each with when it last
  // changed: the account settings, and the reading settings of its kind; a
  // setting this device keeps for itself keeps here the shared value, so
  // it can go back to it
  account: Record<string, SettingEntry>
  // The shared settings this device keeps for itself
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
  device: t.union([
    t.type({ id: t.string, name: t.string, kind: DeviceKindCodec }),
    t.null,
  ]),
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

export const kindOf = (model: SettingsSyncModel): DeviceKind | null =>
  model.device?.kind ?? null

// The kind of this device: the one it keeps with its id, or before it has
// one the kind decided on start (`startKindOf`, which also makes its id
// with that kind, `makeDeviceCmd`), so the two never differ
export const kindHere = (
  model: SettingsSyncModel,
  startKind: DeviceKind,
): DeviceKind => kindOf(model) ?? startKind

// The reading settings of a new reader of the kind of this device, which
// a device with none kept starts from and Reset goes back to
export const readingDefaultsOf = (
  model: SettingsSyncModel,
  startKind: DeviceKind,
  // The reading settings of a new reader of each kind, in this app
  defaults: ReadingDefaults,
): Reading => defaults[kindHere(model, startKind)]

// The settings a device shares only once a user picked them: settings
// that came after the settings sync, so every value picked was stamped
// (`ChangedAt`), and one with no stamp was never picked. Their defaults
// may differ between apps of one kind of device (the mode is Scroll in a
// browser and Swipe in the apps), so one never picked is never sent,
// nor taken from a box (stamped 0, as an older release sends a value that
// is not its default), and shows the default of the app here
// (`withUnpicked`)
const PICKED_ONLY: SettingName[] = ['reading.mode']

// Whether a user picked the value of a setting shown here: here (stamped),
// on another device (taken from the box), or kept for this device alone
const isPicked = (model: SettingsSyncModel, name: SettingName): boolean =>
  model.account[name] !== undefined || isOwn(model, name)

// The reading settings kept here, with each setting no user picked
// (`PICKED_ONLY`) at the default of the app: a reading setting is kept
// whole, so the mode kept may be the default of an earlier release, which
// a user never picked
export const withUnpicked = (
  model: SettingsSyncModel,
  reading: Reading,
  // The reading settings of a new reader of this kind, in this app
  defaults: Reading,
): Reading => {
  // Only reading settings are shared only once picked: the theme of these
  // settings is never read
  const fresh: Settings = { theme: DEFAULT_THEME, reading: defaults }
  return PICKED_ONLY.reduce(
    (shown, name) =>
      isPicked(model, name)
        ? shown
        : withSetting(shown, name, settingValue(fresh, name)),
    { ...fresh, reading },
  ).reading
}

// Whether this device shares a setting with the box: every account
// setting, and the reading settings once it has its id and kind (made on
// the first start)
const shares = (model: SettingsSyncModel, name: string): boolean =>
  !isPerKind(name) || kindOf(model) !== null

// The settings a new device of a kind starts from: the theme of every
// device, and the reading settings of its kind
export const newSettingsOf = (
  kind: DeviceKind,
  defaults: ReadingDefaults,
): Settings => ({
  theme: DEFAULT_THEME,
  reading: defaults[kind],
})

// The default of a shared setting on this device: the one of every device
// for an account setting (the same for both kinds), the one of its kind for
// a reading setting. None for a reading setting before the device has its
// kind, as it shares none then (`shares`), so a step that goes back to it
// leaves the value shown
const defaultHere = (
  model: SettingsSyncModel,
  name: SettingName,
  defaults: ReadingDefaults,
): unknown => {
  const kind = kindOf(model)
  return isPerKind(name) && kind === null
    ? undefined
    : settingValue(newSettingsOf(kind ?? 'computer', defaults), name)
}

// The settings of this device in the box. With `replace` (a join with
// Replace) it sends no shared setting, and takes the ones of the key.
// A shared setting known goes as it is known, also one this release
// cannot show (a theme of a newer release) or shows within its own limits,
// so it never writes over the choice of another device. One never changed
// since settings synced goes with the time 0 when it is not the default
// (of the kind of this device, for a reading setting), so a box with none
// takes it and any change made since wins over it; but a setting shared
// only once picked (`PICKED_ONLY`), whose default differs between apps.
// The reading settings go under the kind of this device, none before it
// has its id and kind
export const settingsBoxOf = (
  model: SettingsSyncModel,
  settings: Settings,
  // The layout of the panels as the layout keeps it (`StoredLayout`)
  layout: unknown,
  // The reading settings of a new reader of each kind, in this app
  defaults: ReadingDefaults,
  replace = false,
): SettingsBox => {
  const account: Record<string, SettingEntry> = {}
  const perKind: Record<string, SettingEntry> = {}
  const kind = kindOf(model)
  if (!replace) {
    for (const name of SETTING_NAMES.filter((each) => shares(model, each))) {
      const known = model.account[name]
      const value = settingValue(settings, name)
      const target = isPerKind(name) ? perKind : account
      if (known !== undefined) {
        target[name] = known
      } else if (
        !isOwn(model, name) &&
        !PICKED_ONLY.includes(name) &&
        value !== defaultHere(model, name, defaults)
      ) {
        target[name] = [value, 0]
      }
    }
  }
  const devices: Record<string, DeviceEntry> =
    model.device === null
      ? {}
      : {
          [model.device.id]: {
            name: model.device.name,
            kind: model.device.kind,
            at: model.at,
            layout,
            own: Object.fromEntries(
              model.own.map((name) => [name, settingValue(settings, name)]),
            ),
          },
        }
  return {
    account,
    kinds: kind === null || replace ? {} : { [kind]: perKind },
    devices,
  }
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

// The settings with some back to the shared value, the default (of the
// kind of this device, for a reading setting) when the box has none (no
// device changed it), so the value this device had never reaches the
// others; a reading setting with neither, before the device has its kind,
// stays as it is
const backToAccount = (
  model: SettingsSyncModel,
  settings: Settings,
  names: SettingName[],
  defaults: ReadingDefaults,
): Settings =>
  names.reduce(
    (shown, name) =>
      withSetting(
        shown,
        name,
        model.account[name]?.[0] ?? defaultHere(model, name, defaults),
      ),
    settings,
  )

// The shared settings of a box for this device, only the names this
// release knows: the account settings, and the reading settings of its
// kind (none before it has its id and kind)
const sharedOf = (
  model: SettingsSyncModel,
  box: SettingsBox,
): Record<string, SettingEntry> => {
  const kind = kindOf(model)
  const account = Object.entries(box.account).filter(
    ([name]) => SettingNameCodec.is(name) && !isPerKind(name),
  )
  const perKind = Object.entries(
    kind === null ? {} : (box.kinds[kind] ?? {}),
  ).filter(
    ([name, [, at]]) =>
      SettingNameCodec.is(name) &&
      isPerKind(name) &&
      !(PICKED_ONLY.includes(name) && at === 0),
  )
  return Object.fromEntries([...account, ...perKind])
}

// The shared settings known here, only the names this release knows
const knownAccount = (
  account: Record<string, SettingEntry>,
): Record<string, SettingEntry> =>
  Object.fromEntries(
    Object.entries(account).filter(([name]) => SettingNameCodec.is(name)),
  )

// A merged box made true on this device: the shared settings it does not
// keep for itself, and the devices to list. The entry of this device is
// its own, written only here. After a join with Replace (`replace`) a
// shared setting the key has none of goes back to the default (of the kind
// of this device, for a reading setting), so the settings this device had
// never reach the others
export const applySettingsBox = (
  model: SettingsSyncModel,
  settings: Settings,
  box: SettingsBox,
  // The reading settings of a new reader of each kind, in this app
  defaults: ReadingDefaults,
  replace = false,
): { model: SettingsSyncModel; settings: Settings } => {
  // A later entry known here (another tab stored it since this box was
  // built) stays, to go at the next sync; Replace takes the key alone
  const account = sharedOf(model, box)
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
          (name) =>
            shares(next, name) &&
            !isOwn(next, name) &&
            next.account[name] === undefined,
        ),
        defaults,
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

// The devices to list: this one first, then the others by name, each with
// its kind
export const devicesOf = (
  model: SettingsSyncModel,
): { id: string; name: string; kind: DeviceKind; here: boolean }[] => {
  const here = model.device
  const others = Object.entries(model.devices)
    .filter(([id]) => id !== here?.id)
    .map(([id, entry]) => ({
      id,
      name: entry.name,
      kind: entry.kind,
      here: false,
    }))
    .sort((x, y) => x.name.localeCompare(y.name) || (x.id < y.id ? -1 : 1))
  return here === null
    ? others
    : [{ id: here.id, name: here.name, kind: here.kind, here: true }, ...others]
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
  // This device gets its random id, a name and its kind, once
  | { _tag: 'MakeDevice'; kind: DeviceKind }
  | { _tag: 'DeviceMade'; device: Device }
  // Shared settings changed here (the theme, of the account, or the
  // reading settings, of the kind of this device), stamped in a `Cmd`
  | { _tag: 'Changed'; names: SettingName[] }
  | { _tag: 'ChangedAt'; names: SettingName[]; at: number }
  // The layout of the panels changed here
  | { _tag: 'LayoutChanged' }
  | { _tag: 'LayoutChangedAt'; at: number }
  // Keep a setting for this device, or go back to the shared value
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

// The kind of this device, from the browser it runs in: decided when the
// device gets its id, or by the step of the app data format that brought
// the kinds (`deviceKind` of `reader-ui/storage/steps`), and kept
export const thisDeviceKind = (): DeviceKind =>
  guessDeviceKind(
    navigator.userAgent,
    // A page with no media queries is no phone, as for `readScreen`
    typeof window.matchMedia === 'function' &&
      window.matchMedia(PHONE_SCREEN_QUERY).matches,
  )

// The kind of this device on start, before any step: the kind it keeps,
// or the one the browser says before it has its id. Read once by the app,
// in its `init`, never in a step
export const startKindOf = (model: SettingsSyncModel): DeviceKind =>
  kindOf(model) ?? thisDeviceKind()

// The id of this device, made with the kind decided on start, so the kind
// it keeps is the one its reading settings started from
export const makeDeviceCmd = (kind: DeviceKind): Cmd<SettingsSyncMsg> =>
  Task.perform(
    Task.succeed(null).map((): Device => ({
      id: crypto.randomUUID(),
      name: guessDeviceName(navigator.userAgent),
      kind,
    })),
    (device): SettingsSyncMsg => ({ _tag: 'DeviceMade', device }),
  )

export const settingsSyncUpdate = (
  msg: SettingsSyncMsg,
  known: SettingsSyncModel,
  settings: Settings,
  store: Store,
  // The reading settings of a new reader of each kind, in this app
  defaults: ReadingDefaults,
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
  // setting back to the shared value, with its layout. The reading
  // settings are taken only from a device of the same kind: another kind
  // leaves them here as they are
  const setUpLike = (other: DeviceEntry, at: number): SettingsSyncStep => {
    const kind = kindOf(model)
    const sameKind = other.kind === kind
    const taken = SETTING_NAMES.filter((name) => sameKind || !isPerKind(name))
    const own = SETTING_NAMES.filter((name) =>
      taken.includes(name) ? name in other.own : isOwn(model, name),
    )
    const next: SettingsSyncModel = { ...model, own, at }
    const shown = taken
      .filter((name) => own.includes(name))
      .reduce(
        (each, name) => withSetting(each, name, other.own[name]),
        backToAccount(
          next,
          settings,
          taken.filter((name) => !own.includes(name)),
          defaults,
        ),
      )
    return saved(next, shown, other.layout)
  }
  switch (msg._tag) {
    case 'MakeDevice':
      return model.device === null ? stamp(makeDeviceCmd(msg.kind)) : none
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
      // the shared value (of the account, or of the kind of this device),
      // with its value now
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
        // The value shown stays, and the shared value stays as it is: a
        // value kept here never goes to the other devices
        return saved({
          ...model,
          own: SETTING_NAMES.filter(
            (name) => name === msg.name || isOwn(model, name),
          ),
          at: msg.at,
        })
      }
      // Back to the shared value; with none known yet, the default
      // (`backToAccount`)
      const next: SettingsSyncModel = {
        ...model,
        own: model.own.filter((name) => name !== msg.name),
        at: msg.at,
      }
      return saved(next, backToAccount(next, settings, [msg.name], defaults))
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
      if (other === undefined || msg.id === model.device?.id) {
        return none
      }
      // What changes is mostly behind the settings, which a phone shows as
      // a sheet over everything: a toast says it was done
      const step = setUpLike(other, msg.at)
      return {
        ...step,
        cmd: Cmd.batch([
          step.cmd,
          showToastCmd(`Set up like ${other.name}`, 'Done'),
        ]),
      }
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
