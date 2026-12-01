/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type SyncModel, isLeaving } from '../sync/sync'
import { type ProfileMsg } from './profile'

// The profile belongs to the sync account, so it follows the moves of the
// sync key, the same way in every app: the page runs this after each step
// of its sync key, with the key before and after, and sends the step of
// the profile it gives, if any
export const accountProfileMsg = (
  before: SyncModel,
  after: SyncModel,
): ProfileMsg | null => {
  // An account created here gets its profile; one joined takes the profile
  // in its box at its first pull
  if (before._tag === 'Off' && after._tag === 'KeyOn') {
    return after.joining ? null : { _tag: 'Make', joining: false }
  }
  if (before._tag === 'KeyOn' && after._tag === 'Off') {
    // Log out and Delete account clear the device, the profile with the
    // rest
    if (isLeaving(after)) {
      return null
    }
    // A join refused, or sync turned off during a join not synced yet: this
    // device was never in the account, so its profile goes; else sync
    // turned off, and the profile is set aside for an account created here
    // later
    return before.joining ? { _tag: 'Drop' } : { _tag: 'SetAside' }
  }
  // The first sync of a join went well: the device is in the account
  if (before._tag === 'KeyOn' && before.joining && after._tag === 'KeyOn') {
    return after.joining ? null : { _tag: 'Joined' }
  }
  return null
}
