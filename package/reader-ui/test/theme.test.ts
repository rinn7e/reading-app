/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { memoryStore } from '../src/store'
import {
  DEFAULT_THEME,
  FONT_SIZE_PX,
  THEMES,
  type ThemeId,
  type ThemeModel,
  type ThemeMsg,
  decodeTheme,
  paletteOf,
  resolveIsDark,
  themeUpdate,
} from '../src/theme/theme'

const step = (model: ThemeModel, msg: ThemeMsg) =>
  themeUpdate(msg, model, memoryStore())[0]

// The contrast ratio of two colors `#rrggbb`, as WCAG 2 counts it
const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ]
  return (light + 0.05) / (dark + 0.05)
}

describe('the color theme', () => {
  it('starts on Plain, following the system', () => {
    expect(DEFAULT_THEME).toEqual({
      theme: 'plain',
      scheme: 'auto',
      fontSize: 16,
    })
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

  it('draws the main text dark and firm, the muted text apart', () => {
    // The main text of each palette before issue #50, which drew it
    // darker: its contrast never goes below what it was
    const before: Record<ThemeId, { light: string; dark: string }> = {
      plain: { light: '#1f2328', dark: '#e6e6e6' },
      cream: { light: '#073642', dark: '#eee8d5' },
      gray: { light: '#383a42', dark: '#dcdfe4' },
    }
    for (const theme of THEMES) {
      for (const scheme of ['light', 'dark'] as const) {
        const palette = theme[scheme]
        const main = contrast(palette['text-main'], palette.bg)
        // Near black on a light background, near white on a dark one, as a
        // book on white in Apple Books
        expect(main).toBeGreaterThanOrEqual(12)
        expect(main).toBeGreaterThan(
          contrast(before[theme.id][scheme], palette.bg),
        )
        // The muted text stays a softer shade
        expect(contrast(palette['text-muted'], palette.bg)).toBeLessThan(
          main / 1.5,
        )
      }
    }
  })

  it('sets the theme and the scheme', () => {
    const gray = step(DEFAULT_THEME, { _tag: 'SetTheme', theme: 'gray' })
    expect(step(gray, { _tag: 'SetScheme', scheme: 'dark' })).toEqual({
      theme: 'gray',
      scheme: 'dark',
      fontSize: 16,
    })
  })

  it('comes back as kept, and falls back for a choice it cannot read', () => {
    expect(
      decodeTheme(JSON.stringify({ theme: 'cream', scheme: 'light' })),
    ).toEqual({ theme: 'cream', scheme: 'light', fontSize: 16 })
    expect(
      decodeTheme(JSON.stringify({ theme: 'neon', scheme: 'light' })),
    ).toEqual(DEFAULT_THEME)
    expect(decodeTheme(null)).toEqual(DEFAULT_THEME)
  })
})

describe('the font size of the app', () => {
  it('reads one kept before it existed as the default size', () => {
    expect(decodeTheme('{"theme":"cream","scheme":"dark"}')).toEqual({
      theme: 'cream',
      scheme: 'dark',
      fontSize: FONT_SIZE_PX.default,
    })
  })

  it('stays within its limits, in whole pixels', () => {
    const [bigger] = themeUpdate(
      { _tag: 'SetFontSize', size: 99 },
      DEFAULT_THEME,
      memoryStore(),
    )
    expect(bigger.fontSize).toBe(FONT_SIZE_PX.max)
    const [smaller] = themeUpdate(
      { _tag: 'SetFontSize', size: 13.4 },
      DEFAULT_THEME,
      memoryStore(),
    )
    expect(smaller.fontSize).toBe(13)
    expect(
      decodeTheme('{"theme":"plain","scheme":"auto","fontSize":3}').fontSize,
    ).toBe(FONT_SIZE_PX.min)
  })
})

describe('resetting the look', () => {
  it('brings back the theme, the scheme and the font size', () => {
    const changed = { theme: 'gray', scheme: 'dark', fontSize: 19 } as const
    const [reset] = themeUpdate({ _tag: 'Reset' }, changed, memoryStore())
    expect(reset).toEqual(DEFAULT_THEME)
  })
})
