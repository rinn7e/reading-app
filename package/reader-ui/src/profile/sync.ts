/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as t from 'io-ts'

import { type ProfileModel, type ProfileMsg } from './profile'

// The profile in the box of a sync key, whatever the app: the name and
// picture of the reader, and when they were chosen, so the devices of a key
// end with the one chosen last. The random ones of a first visit are stamped
// 0, so a new device never sends its random name over a chosen one

export const ProfileEntryCodec = t.type({
  name: t.string,
  seed: t.number,
  at: t.number,
})
export type ProfileEntry = t.TypeOf<typeof ProfileEntryCodec>

// The entry of this device, none when it sends no profile (a join with
// Replace takes the synced one)
export const profileEntryOf = (
  profile: ProfileModel | null,
): ProfileEntry | null =>
  profile === null
    ? null
    : { name: profile.name, seed: profile.seed, at: profile.changedAt }

// The profile chosen last; on a tie (two random ones, never chosen) the
// same one whichever device merges, so every device ends with one name
export const laterProfile = (
  a: ProfileEntry | null,
  b: ProfileEntry | null,
): ProfileEntry | null => {
  if (a === null || b === null) {
    return a ?? b
  }
  if (a.at !== b.at) {
    return a.at > b.at ? a : b
  }
  return `${a.name}\n${a.seed}` >= `${b.name}\n${b.seed}` ? a : b
}

// The step of the profile that takes a merged entry on this device
export const syncedProfileMsg = (entry: ProfileEntry): ProfileMsg => ({
  _tag: 'Synced',
  name: entry.name,
  seed: entry.seed,
  changedAt: entry.at,
})
