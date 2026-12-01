/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { DEFAULT_PROFILE } from '../src/profile/profile'
import {
  laterProfile,
  profileEntryOf,
  syncedProfileMsg,
} from '../src/profile/sync'

describe('the profile in a sync box', () => {
  const chosen = { name: 'Quiet Owl', seed: 7, at: 300 }
  const random = { name: 'Rapid Yak', seed: 9, at: 0 }

  it('is the name, the picture and when they were chosen', () => {
    expect(
      profileEntryOf({
        ...DEFAULT_PROFILE,
        name: 'Quiet Owl',
        seed: 7,
        changedAt: 300,
      }),
    ).toEqual(chosen)
    // A join with Replace sends none
    expect(profileEntryOf(null)).toBeNull()
  })

  it('merges to the one chosen later, whichever device merges', () => {
    expect(laterProfile(chosen, random)).toEqual(chosen)
    expect(laterProfile(random, chosen)).toEqual(chosen)
    expect(laterProfile(null, random)).toEqual(random)
    expect(laterProfile(random, null)).toEqual(random)
    expect(laterProfile(null, null)).toBeNull()
    // Two random ones made with an account: the same one either way
    const other = { name: 'Calm Fox', seed: 2, at: 0 }
    expect(laterProfile(random, other)).toEqual(laterProfile(other, random))
  })

  it('is taken on a device as the step of its profile', () => {
    expect(syncedProfileMsg(chosen)).toEqual({
      _tag: 'Synced',
      name: 'Quiet Owl',
      seed: 7,
      changedAt: 300,
    })
  })
})
