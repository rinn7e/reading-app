/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it, vi } from 'vitest'

import { layoutUpdate, layoutWith, storedLayoutOf } from '../src/layout/layout'
import {
  READING_DEFAULTS,
  type Reading,
  readingUpdate,
} from '../src/reading/reading'
import { followedSetting } from '../src/storage/follow'
import { memoryStore } from '../src/store'
import {
  EMPTY_SETTINGS_SYNC,
  newSettingsOf,
  settingsSyncUpdate,
} from '../src/sync/settings'
import { DEFAULT_THEME, themeUpdate } from '../src/theme/theme'

const COMPUTER_READING = READING_DEFAULTS.computer

const COMPUTER_SETTINGS = newSettingsOf('computer', READING_DEFAULTS)

const LAYOUT = {
  panels: ['a', 'b'] as const,
  content: 'b' as const,
  defaultOrder: ['a', 'b'] as const,
  defaultWidths: { a: 16, b: 30 },
  growing: ['b', 'a'] as const,
  storageKey: 'layout:v1',
  phonePage: 'InPlace' as const,
  phoneFloating: 'InPlace' as const,
  phoneDragEdge: {},
}

// Followed on a computer, whose new reader takes the defaults of computers
const follow = (
  key: string | null,
  value: string | null,
  readingDefaults: Reading = COMPUTER_READING,
) => followedSetting('app:', LAYOUT.storageKey, readingDefaults, key, value)

// A store that counts its writes, to show a followed step writes nothing
const countingStore = () => {
  const store = memoryStore()
  const write = vi.spyOn(store, 'write')
  return { store, write }
}

const run = async (cmd: { execute: (send: () => void) => void }) => {
  cmd.execute(() => undefined)
  await new Promise((done) => setTimeout(done, 0))
}

describe('what another tab stored', () => {
  it('is read for each setting of the app, by its key', () => {
    expect(
      follow('app:theme:v1', JSON.stringify({ theme: 'gray', scheme: 'dark' })),
    ).toEqual({
      _tag: 'Theme',
      theme: { ...DEFAULT_THEME, theme: 'gray', scheme: 'dark' },
    })
    expect(
      follow(
        'app:reading:v1',
        JSON.stringify({ ...COMPUTER_READING, fontSize: 24 }),
      ),
    ).toEqual({
      _tag: 'Reading',
      reading: { ...COMPUTER_READING, fontSize: 24 },
    })
    expect(
      follow(
        'app:layout:v1',
        JSON.stringify({ order: ['b', 'a'], hidden: [] }),
      ),
    ).toEqual({ _tag: 'Layout', layout: { order: ['b', 'a'], hidden: [] } })
    expect(
      follow(
        'app:settings-sync:v1',
        JSON.stringify({ ...EMPTY_SETTINGS_SYNC, own: ['scheme'] }),
      ),
    ).toEqual({
      _tag: 'SettingsSync',
      model: { ...EMPTY_SETTINGS_SYNC, own: ['scheme'] },
    })
  })

  it('is the defaults of the kind of this device for reading settings that cannot be read', () => {
    expect(follow('app:reading:v1', '{', READING_DEFAULTS.phone)).toEqual({
      _tag: 'Reading',
      reading: READING_DEFAULTS.phone,
    })
    expect(follow('app:reading:v1', '{')).toEqual({
      _tag: 'Reading',
      reading: COMPUTER_READING,
    })
  })

  it('is nothing for another key, another app, a key removed or a broken layout', () => {
    expect(follow('app:profile:v1', '{}')).toBeNull()
    expect(follow('other:theme:v1', '{}')).toBeNull()
    expect(follow('app:theme:v1', null)).toBeNull()
    expect(follow(null, null)).toBeNull()
    expect(follow('app:layout:v1', '{')).toBeNull()
  })
})

describe('a setting followed from another tab', () => {
  it('is taken by the theme, which writes nothing', async () => {
    const { store, write } = countingStore()
    const theme = { ...DEFAULT_THEME, theme: 'cream' as const }
    const [next, cmd] = themeUpdate(
      { _tag: 'Followed', theme },
      DEFAULT_THEME,
      store,
    )
    expect(next).toEqual(theme)
    document.documentElement.style.removeProperty('--color-bg')
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    await run(cmd)
    vi.unstubAllGlobals()
    expect(write).not.toHaveBeenCalled()
    // The page is drawn in it at once
    expect(
      document.documentElement.style.getPropertyValue('--color-bg'),
    ).not.toBe('')
  })

  it('is taken by the reading settings, which write nothing', async () => {
    const { store, write } = countingStore()
    const reading = { ...COMPUTER_READING, font: 'sans' as const }
    const [next, cmd] = readingUpdate(
      { _tag: 'Followed', reading },
      COMPUTER_READING,
      store,
      COMPUTER_READING,
    )
    expect(next).toEqual(reading)
    await run(cmd)
    expect(write).not.toHaveBeenCalled()
  })

  it('is taken by the layout, which writes nothing', async () => {
    const { store, write } = countingStore()
    const layout = { order: ['b', 'a'], hidden: ['a'], locked: true }
    const [next, cmd] = layoutUpdate(
      { _tag: 'Followed', layout },
      layoutWith(null, LAYOUT),
      LAYOUT,
      store,
    )
    expect(storedLayoutOf(next)).toMatchObject(layout)
    await run(cmd)
    expect(write).not.toHaveBeenCalled()
  })

  it('is taken by the settings of the sync account, which write nothing', () => {
    const { store, write } = countingStore()
    const model = { ...EMPTY_SETTINGS_SYNC, own: ['scheme' as const], at: 3 }
    const step = settingsSyncUpdate(
      { _tag: 'Followed', model },
      EMPTY_SETTINGS_SYNC,
      COMPUTER_SETTINGS,
      store,
      READING_DEFAULTS,
    )
    expect(step.model).toEqual(model)
    expect(step.changed).toBe(false)
    expect(write).not.toHaveBeenCalled()
  })
})
