/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as t from 'io-ts'

import { type DeviceKind } from '../sync/settings'
import { type StoredData } from './schema'

// Migration steps that more than one app runs, each with the key of its
// app. A step that has shipped is never edited (`MigrationStep`), so it
// stays here as it shipped, apart from the types it once matched

// App data format 5 of the RSS reader and the ebook reader, which named the
// fonts of the reader: the serif of before (`serif`) is Iowan, so a reader
// keeps the font they chose. `key` is the key of the reading settings, with
// the prefix of the app
export const readingFontByName =
  (key: string) =>
  (stored: StoredData): StoredData => {
    const reading = stored[key]
    if (
      typeof reading !== 'object' ||
      reading === null ||
      !('font' in reading) ||
      reading.font !== 'serif'
    ) {
      // Nothing kept, the sans, or nothing this step can read: left as it
      // is, and the decoder falls back to the default
      return stored
    }
    return { ...stored, [key]: { ...reading, font: 'iowan' } }
  }

// App data format 6 of the RSS reader and the ebook reader, which made the
// profile part of the sync account: a profile kept with no sync key (made
// at random on a first start, or chosen) is set aside, not shown, and
// becomes the profile of the account the user creates (`profile-aside:v1`
// of `reader-ui/profile/profile`). With a sync key it stays the profile of
// that account, unless the key was joined and its first sync never went
// well (`joining`): the device is not in that account yet, and its first
// pull takes the profile of the account. `prefix` is the prefix of the keys
// of the app
export const profileOfAccount =
  (prefix: string) =>
  (stored: StoredData): StoredData => {
    const profileKey = `${prefix}profile:v1`
    const sync = stored[`${prefix}sync:v1`]
    const inAccount =
      sync !== undefined &&
      !(
        typeof sync === 'object' &&
        sync !== null &&
        'joining' in sync &&
        sync.joining === true
      )
    if (!(profileKey in stored) || inAccount) {
      return stored
    }
    const { [profileKey]: profile, ...rest } = stored
    return { ...rest, [`${prefix}profile-aside:v1`]: profile }
  }

// App data format 8 of the RSS reader and 9 of the ebook reader, which
// keep the reading settings per kind of device: the device of the
// settings of the sync account (`settings-sync:v1` of
// `reader-ui/sync/settings`) gets its kind, as a new device does when it
// gets its id (`kindOfThisDevice`, `thisDeviceKind` in the apps), and
// forgets the devices of the last sync, which had no kind; the next sync
// lists them again. `prefix` is the prefix of the keys of the app
export const deviceKind =
  (prefix: string, kindOfThisDevice: () => DeviceKind) =>
  (stored: StoredData): StoredData => {
    const key = `${prefix}settings-sync:v1`
    const settings = stored[key]
    if (!t.UnknownRecord.is(settings)) {
      // Nothing kept, or nothing this step can read: left as it is, and
      // the decoder falls back to none
      return stored
    }
    const device = settings.device
    return {
      ...stored,
      [key]: {
        ...settings,
        device: t.UnknownRecord.is(device)
          ? { ...device, kind: kindOfThisDevice() }
          : device,
        devices: {},
      },
    }
  }
