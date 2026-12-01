/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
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
