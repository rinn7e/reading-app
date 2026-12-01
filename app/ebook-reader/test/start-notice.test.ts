/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { ACCOUNT_GONE_NOTICE } from 'reader-ui/sync/sync'
import { describe, expect, it } from 'vitest'

import { CURRENT_SCHEMA_VERSION } from '../src/renderer/storage/schema'
import { init } from '../src/renderer/update'

describe('the start after a clearing', () => {
  it('says once what the clearing left to say', () => {
    // As the storage migration leaves a fresh start
    localStorage.setItem('ebook-reader:schema', String(CURRENT_SCHEMA_VERSION))
    sessionStorage.setItem('ebook-reader:notice', ACCOUNT_GONE_NOTICE)
    expect(init()[0].notice).toBe(ACCOUNT_GONE_NOTICE)
    expect(init()[0].notice).toBeNull()
  })
})
