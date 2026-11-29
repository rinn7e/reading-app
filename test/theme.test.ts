/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { describe, expect, it } from 'vitest'

import {
  DEFAULT_THEME,
  THEMES,
  type ThemeModel,
  type ThemeMsg,
  decodeTheme,
  paletteOf,
  resolveIsDark,
  themeUpdate,
} from '../src/theme/theme'

const step = (model: ThemeModel, msg: ThemeMsg) => themeUpdate(msg, model)[0]

describe('the color theme', () => {
  it('starts on Plain, following the system', () => {
    expect(DEFAULT_THEME).toEqual({ theme: 'plain', scheme: 'auto' })
  })

  it('picks the light or dark palette from the scheme and the system', () => {
    expect(resolveIsDark('auto', true)).toBe(true)
    expect(resolveIsDark('auto', false)).toBe(false)
    expect(resolveIsDark('light', true)).toBe(false)
    expect(resolveIsDark('dark', false)).toBe(true)
    const cream = { theme: 'cream', scheme: 'dark' } as const
    expect(paletteOf(cream, false).bg).toBe('#002b36')
    expect(paletteOf({ ...cream, scheme: 'light' }, true).bg).toBe('#fdf6e3')
  })

  it('gives every theme a light and a dark palette that differ', () => {
    for (const theme of THEMES) {
      expect(theme.light.bg).not.toBe(theme.dark.bg)
      expect(theme.light['text-main']).not.toBe(theme.dark['text-main'])
    }
  })

  it('sets the theme and the scheme', () => {
    const gray = step(DEFAULT_THEME, { _tag: 'SetTheme', theme: 'gray' })
    expect(step(gray, { _tag: 'SetScheme', scheme: 'dark' })).toEqual({
      theme: 'gray',
      scheme: 'dark',
    })
  })

  it('comes back as kept, and falls back for a choice it cannot read', () => {
    expect(
      decodeTheme(JSON.stringify({ theme: 'cream', scheme: 'light' })),
    ).toEqual({ theme: 'cream', scheme: 'light' })
    expect(
      decodeTheme(JSON.stringify({ theme: 'neon', scheme: 'light' })),
    ).toEqual(DEFAULT_THEME)
    expect(decodeTheme(null)).toEqual(DEFAULT_THEME)
  })
})
