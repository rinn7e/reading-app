/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { versionText, workerVersionUrl } from '../src/version'

describe('the versions shown in the settings', () => {
  it('ask the Worker at the root of the address of its proxy', () => {
    expect(
      workerVersionUrl(
        'https://reader-api.rinn7e.com',
        'https://reader.rinn7e.com/rss/',
      ),
    ).toBe('https://reader-api.rinn7e.com/version')
    // While developing, the dev server is the Worker
    expect(workerVersionUrl('/proxy', 'http://localhost:5310/?unread')).toBe(
      'http://localhost:5310/version',
    )
  })

  it('read as a release, with its commit when known', () => {
    expect(versionText('0.1.0', 'abc1234')).toBe('v0.1.0 (abc1234)')
    expect(versionText('0.1.0', null)).toBe('v0.1.0')
    expect(versionText(null, null)).toBe('version unknown')
  })
})
