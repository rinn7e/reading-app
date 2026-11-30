/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import {
  versionText,
  workerVersionText,
  workerVersionUrl,
} from '../src/settings/version'

describe('the versions shown in the settings', () => {
  it('ask the Worker at the root of its address', () => {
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
    // The ebook reader knows the address of its sync server
    expect(
      workerVersionUrl(
        'https://reader-api.rinn7e.com/sync',
        'tauri://localhost/',
      ),
    ).toBe('https://reader-api.rinn7e.com/version')
  })

  it('read as a release, with its commit when known', () => {
    expect(versionText('0.1.0', 'abc1234')).toBe('v0.1.0 (abc1234)')
    expect(versionText('0.1.0', null)).toBe('v0.1.0')
    expect(versionText(null, null)).toBe('version unknown')
  })

  it('say when the Worker is being asked or cannot be reached', () => {
    expect(workerVersionText({ _tag: 'Loading' })).toBe('Checking…')
    expect(workerVersionText({ _tag: 'Unreachable' })).toBe('Cannot be reached')
    expect(
      workerVersionText({
        _tag: 'Known',
        deployed: { version: '0.2.0', commit: 'abc1234' },
      }),
    ).toBe('v0.2.0 (abc1234)')
  })
})
