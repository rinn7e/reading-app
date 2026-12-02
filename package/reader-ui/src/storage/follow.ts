/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
  READING_SETTINGS_KEY,
  type Reading,
  decodeReading,
} from '../reading/reading'
import {
  SETTINGS_SYNC_KEY,
  type SettingsSyncModel,
  decodeSettingsSync,
} from '../sync/settings'
import { THEME_KEY, type ThemeModel, decodeTheme } from '../theme/theme'

// Tabs of one browser share what the app keeps, and each holds its own copy
// of the settings in its model. A tab follows what another one stored (the
// `storage` event of the browser, which reaches every tab but the one that
// wrote), so it shows the same settings and never saves its older copy over
// the newer one. What it follows is taken as a step that writes nothing
// back (`Followed` of each component)

export type FollowedSetting =
  | { _tag: 'Theme'; theme: ThemeModel }
  | { _tag: 'Reading'; reading: Reading }
  // As the layout keeps it, read by the layout of the app
  | { _tag: 'Layout'; layout: unknown }
  | { _tag: 'SettingsSync'; model: SettingsSyncModel }

// What another tab stored, from the key and the new value of a `storage`
// event: none for another key, or a key removed (Log out, Delete account,
// which the page follows apart, as its format goes too)
export const followedSetting = (
  // The prefix of the keys of the app (`rss-reader:`)
  prefix: string,
  // Where the app keeps its layout (`storageKey` of its `LayoutConfig`)
  layoutKey: string,
  // The reading settings of a new reader of the kind of this device, for
  // reading settings that cannot be read
  readingDefaults: Reading,
  key: string | null,
  value: string | null,
): FollowedSetting | null => {
  if (key === null || value === null || !key.startsWith(prefix)) {
    return null
  }
  switch (key.slice(prefix.length)) {
    case THEME_KEY:
      return { _tag: 'Theme', theme: decodeTheme(value) }
    case READING_SETTINGS_KEY:
      return { _tag: 'Reading', reading: decodeReading(value, readingDefaults) }
    case SETTINGS_SYNC_KEY:
      return { _tag: 'SettingsSync', model: decodeSettingsSync(value) }
    case layoutKey:
      try {
        return { _tag: 'Layout', layout: JSON.parse(value) as unknown }
      } catch {
        return null
      }
    default:
      return null
  }
}
