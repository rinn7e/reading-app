/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { memoryStore } from '../src/store'
import {
  DEFAULT_THEME,
  FONT_SIZE_PX,
  THEMES,
  type ThemeId,
  type ThemeModel,
  type ThemeMsg,
  decodeTheme,
  injectTheme,
  loadTheme,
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
      darkerText: false,
      addMissingChapters: true,
    })
  })

  it('picks the light or dark palette from the scheme and the system', () => {
    expect(resolveIsDark('auto', true)).toBe(true)
    expect(resolveIsDark('auto', false)).toBe(false)
    expect(resolveIsDark('light', true)).toBe(false)
    expect(resolveIsDark('dark', false)).toBe(true)
    const cream = { theme: 'cream', scheme: 'dark', darkerText: false } as const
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
      fontSize: 16,
      darkerText: false,
      addMissingChapters: true,
    })
  })

  it('comes back as kept, and falls back for a choice it cannot read', () => {
    expect(
      decodeTheme(JSON.stringify({ theme: 'cream', scheme: 'light' })),
    ).toEqual({
      theme: 'cream',
      scheme: 'light',
      fontSize: 16,
      darkerText: false,
      addMissingChapters: true,
    })
    expect(
      decodeTheme(JSON.stringify({ theme: 'neon', scheme: 'light' })),
    ).toEqual(DEFAULT_THEME)
    expect(decodeTheme(null)).toEqual(DEFAULT_THEME)
  })
})

describe('the font size of the app', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is given to the stylesheet as a variable, not as the inline size of the root', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
    }))
    const root = document.documentElement
    injectTheme({ ...DEFAULT_THEME, fontSize: 18 })
    expect(root.style.getPropertyValue('--app-font-size')).toBe('18px')
    // Not the size of the root itself: an inline size would win over the
    // size of the system on a phone (`reader.css`)
    expect(root.style.fontSize).toBe('')
  })

  it('reads one kept before it existed as the default size', () => {
    expect(decodeTheme('{"theme":"cream","scheme":"dark"}')).toEqual({
      theme: 'cream',
      scheme: 'dark',
      fontSize: FONT_SIZE_PX.default,
      darkerText: false,
      addMissingChapters: true,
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
  it('brings back the theme, the scheme, the font size and the text', () => {
    const changed = {
      theme: 'gray',
      scheme: 'dark',
      fontSize: 19,
      darkerText: true,
      addMissingChapters: false,
    } as const
    const [reset] = themeUpdate({ _tag: 'Reset' }, changed, memoryStore())
    expect(reset).toEqual(DEFAULT_THEME)
  })
})

// The main text of each palette before issue #50, which drew it darker in
// every theme: issue #55 made the darker shade a choice, off by default
const BEFORE: Record<ThemeId, { light: string; dark: string }> = {
  plain: { light: '#1f2328', dark: '#e6e6e6' },
  cream: { light: '#073642', dark: '#eee8d5' },
  gray: { light: '#383a42', dark: '#dcdfe4' },
}
// The darker main text of issue #50, which the switch draws while on
const DARKER: Record<ThemeId, { light: string; dark: string }> = {
  plain: { light: '#000000', dark: '#f5f5f5' },
  cream: { light: '#0a0a0a', dark: '#fdf6e3' },
  gray: { light: '#1e1f24', dark: '#eef0f3' },
}
const SCHEMES = ['light', 'dark'] as const
const schemeOf = (scheme: 'light' | 'dark') => ({
  scheme,
  systemDark: scheme === 'dark',
})

describe('the darker text', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    document.documentElement.removeAttribute('style')
  })

  it('is off by default, every main text as it was before', () => {
    for (const theme of THEMES) {
      for (const name of SCHEMES) {
        const { scheme, systemDark } = schemeOf(name)
        const palette = paletteOf(
          { theme: theme.id, scheme, darkerText: false },
          systemDark,
        )
        expect(palette).toEqual(theme[name])
        expect(palette['text-main']).toBe(BEFORE[theme.id][name])
      }
    }
  })

  it('draws the main text near black or near white, the muted text as is', () => {
    for (const theme of THEMES) {
      for (const name of SCHEMES) {
        const { scheme, systemDark } = schemeOf(name)
        const soft = paletteOf(
          { theme: theme.id, scheme, darkerText: false },
          systemDark,
        )
        const darker = paletteOf(
          { theme: theme.id, scheme, darkerText: true },
          systemDark,
        )
        expect(darker).toEqual({
          ...soft,
          'text-main': DARKER[theme.id][name],
        })
        const main = contrast(darker['text-main'], darker.bg)
        // Near black on a light background, near white on a dark one, as a
        // book on white in Apple Books, and firmer than the soft shade
        expect(main).toBeGreaterThanOrEqual(12)
        expect(main).toBeGreaterThan(contrast(soft['text-main'], soft.bg))
        // The muted text stays a softer shade
        expect(contrast(darker['text-muted'], darker.bg)).toBeLessThan(
          main / 1.5,
        )
      }
    }
  })

  it('is turned on and off, and nothing else changes', () => {
    const on = step(DEFAULT_THEME, { _tag: 'SetDarkerText', on: true })
    expect(on).toEqual({ ...DEFAULT_THEME, darkerText: true })
    expect(step(on, { _tag: 'SetDarkerText', on: false })).toEqual(
      DEFAULT_THEME,
    )
  })

  it('is kept across a restart, and written into the page', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
    }))
    const store = memoryStore()
    const light = { ...DEFAULT_THEME, scheme: 'light' } as const
    const [on, cmd] = themeUpdate(
      { _tag: 'SetDarkerText', on: true },
      light,
      store,
    )
    cmd.execute(() => undefined)
    await new Promise((done) => setTimeout(done, 0))
    expect(loadTheme(store)).toEqual(on)
    const root = document.documentElement
    expect(root.style.getPropertyValue('--color-text-main')).toBe('#000000')
    // The quotes of the reader follow the switch too
    expect(root.style.getPropertyValue('--color-text-quote')).toBe('#000000')
    injectTheme(light)
    expect(root.style.getPropertyValue('--color-text-main')).toBe('#1f2328')
    expect(root.style.getPropertyValue('--color-text-muted')).toBe('#59636e')
    expect(root.style.getPropertyValue('--color-text-quote')).toBe('#59636e')
  })

  it('reads off from a theme kept before it was a choice', () => {
    expect(
      decodeTheme('{"theme":"gray","scheme":"dark","fontSize":18}'),
    ).toEqual({
      theme: 'gray',
      scheme: 'dark',
      fontSize: 18,
      darkerText: false,
      addMissingChapters: true,
    })
    expect(
      decodeTheme(
        '{"theme":"gray","scheme":"dark","fontSize":18,"darkerText":true}',
      ).darkerText,
    ).toBe(true)
  })
})

describe('the theme of the sync account', () => {
  it('is taken whole, its font size within the limits', () => {
    const synced = step(DEFAULT_THEME, {
      _tag: 'Synced',
      theme: {
        theme: 'gray',
        scheme: 'dark',
        fontSize: 40,
        darkerText: true,
        addMissingChapters: false,
      },
    })
    expect(synced).toEqual({
      theme: 'gray',
      scheme: 'dark',
      fontSize: 20,
      darkerText: true,
      addMissingChapters: false,
    })
  })
})

describe('the chapters missing from the contents', () => {
  it('reads added from a theme kept before it was a choice', () => {
    expect(
      decodeTheme('{"theme":"gray","scheme":"dark","darkerText":true}')
        .addMissingChapters,
    ).toBe(true)
    expect(
      decodeTheme('{"theme":"gray","scheme":"dark","addMissingChapters":false}')
        .addMissingChapters,
    ).toBe(false)
  })

  it('is turned off and on, and kept', () => {
    const store = memoryStore()
    const [off] = themeUpdate(
      { _tag: 'SetAddMissingChapters', on: false },
      DEFAULT_THEME,
      store,
    )
    expect(off).toEqual({ ...DEFAULT_THEME, addMissingChapters: false })
    const [on] = themeUpdate(
      { _tag: 'SetAddMissingChapters', on: true },
      off,
      store,
    )
    expect(on).toEqual(DEFAULT_THEME)
  })
})
