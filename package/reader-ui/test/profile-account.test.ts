/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { accountProfileMsg } from '../src/profile/account'
import {
  type Leaving,
  type SyncKey,
  type SyncModel,
  readKey,
} from '../src/sync/sync'

const key = readKey('acid-acorn-abacus-agent-alarm-album') as SyncKey

const off = (leaving: Leaving = { _tag: 'None' }): SyncModel => ({
  _tag: 'Off',
  joinKey: '',
  joinError: null,
  confirmReplace: false,
  leaving,
})

const on = (
  joining: boolean,
  leaving: Leaving = { _tag: 'None' },
): SyncModel => ({
  _tag: 'KeyOn',
  key,
  showKey: false,
  copied: false,
  status: { _tag: 'Idle' },
  replacing: false,
  joining,
  leaving,
})

describe('the profile following the sync account', () => {
  it('is made with an account created here, not with one joined', () => {
    expect(accountProfileMsg(off(), on(false))).toEqual({
      _tag: 'Make',
      joining: false,
    })
    expect(accountProfileMsg(off(), on(true))).toBeNull()
  })

  it('forgets the one set aside once the first sync of a join went well', () => {
    expect(accountProfileMsg(on(true), on(false))).toEqual({ _tag: 'Joined' })
    expect(accountProfileMsg(on(true), on(true))).toBeNull()
    expect(accountProfileMsg(on(false), on(false))).toBeNull()
  })

  it('is set aside when sync is turned off, and dropped by a join refused', () => {
    expect(accountProfileMsg(on(false), off())).toEqual({ _tag: 'SetAside' })
    expect(accountProfileMsg(on(true), off())).toEqual({ _tag: 'Drop' })
  })

  it('is left to the clearing of Log out and Delete account', () => {
    const clearing = off({ _tag: 'Clearing', leave: 'DeleteAccount' })
    expect(accountProfileMsg(on(false), clearing)).toBeNull()
    expect(accountProfileMsg(on(true), clearing)).toBeNull()
  })

  it('does nothing while sync stays off', () => {
    expect(accountProfileMsg(off(), off())).toBeNull()
  })
})
