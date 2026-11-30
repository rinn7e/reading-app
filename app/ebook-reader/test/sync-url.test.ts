/**
 * @vitest-environment node
 */
/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import {
  PROD_SYNC_URL,
  connectSources,
  readTauriConf,
  syncBlockedBy,
  syncUrlOf,
} from '../script/sync-url'

describe('the sync server of the window', () => {
  const sources = connectSources(readTauriConf())

  it('is allowed by the content security policy, built or in development', () => {
    expect(syncBlockedBy(syncUrlOf('build', undefined), sources)).toBeNull()
    expect(syncBlockedBy(syncUrlOf('serve', undefined), sources)).toBeNull()
    expect(syncUrlOf('build', '')).toBe(PROD_SYNC_URL)
  })

  it('stops a build for a server the policy does not name', () => {
    const url = syncUrlOf('build', 'https://sync.example.com/sync')
    expect(syncBlockedBy(url, sources)).toContain('https://sync.example.com')
    expect(syncBlockedBy('/sync', ['ipc:'])).toContain("'self'")
  })
})
