/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'
import { Cmd, Task } from 'tea-cup-fp'

// The color theme of the whole page, like a color theme of an editor: it
// changes colors only. Each theme is a preset with a light and a dark
// palette, and the color scheme picks one of them (light, dark, or auto,
// which follows the system). The palette is written into the CSS variables
// of the page (`injectTheme`), on boot too, so the page never flashes
// another theme. A child TEA component, kept on this device

// The colors every view uses, as CSS variables (`--color-<name>`)
export interface Palette {
  bg: string
  panel: string
  line: string
  hover: string
  'text-main': string
  'text-muted': string
  // Solid buttons, and the icons of the top bar while their panel shows
  accent: string
  danger: string
  link: string
}

export const ThemeIdCodec = t.union([
  t.literal('plain'),
  t.literal('cream'),
  t.literal('gray'),
])
export type ThemeId = t.TypeOf<typeof ThemeIdCodec>

export const ColorSchemeCodec = t.union([
  t.literal('light'),
  t.literal('dark'),
  t.literal('auto'),
])
export type ColorScheme = t.TypeOf<typeof ColorSchemeCodec>

export interface Theme {
  id: ThemeId
  name: string
  light: Palette
  dark: Palette
}

export const THEMES: Theme[] = [
  {
    id: 'plain',
    name: 'Plain',
    light: {
      bg: '#ffffff',
      panel: '#fafafa',
      line: '#ececec',
      hover: '#f3f3f3',
      'text-main': '#1f2328',
      'text-muted': '#59636e',
      accent: '#1f2328',
      danger: '#b42318',
      link: '#0969da',
    },
    dark: {
      bg: '#111317',
      panel: '#16191e',
      line: '#262a31',
      hover: '#1f232a',
      'text-main': '#e6e8eb',
      'text-muted': '#9aa3ad',
      accent: '#e6e8eb',
      danger: '#f97066',
      link: '#58a6ff',
    },
  },
  {
    // After Solarized (Ethan Schoonover): its base tones and its blue and red
    id: 'cream',
    name: 'Cream',
    light: {
      bg: '#fdf6e3',
      panel: '#f5eedb',
      line: '#e6dfc8',
      hover: '#eee8d5',
      'text-main': '#4a5a61',
      'text-muted': '#7d8b8f',
      accent: '#586e75',
      danger: '#dc322f',
      link: '#268bd2',
    },
    dark: {
      bg: '#002b36',
      panel: '#04313d',
      line: '#0e4251',
      hover: '#073642',
      'text-main': '#a3b1b1',
      'text-muted': '#6f8589',
      accent: '#93a1a1',
      danger: '#e0605d',
      link: '#4fa8e6',
    },
  },
  {
    // A soft gray paper, and after the Dark Dimmed theme of GitHub at night
    id: 'gray',
    name: 'Gray',
    light: {
      bg: '#ebebed',
      panel: '#e3e3e6',
      line: '#d2d2d7',
      hover: '#dcdce0',
      'text-main': '#2b2b30',
      'text-muted': '#63636b',
      accent: '#3a3a40',
      danger: '#b42318',
      link: '#2f6fbf',
    },
    dark: {
      bg: '#22272e',
      panel: '#2a3038',
      line: '#3b434d',
      hover: '#323942',
      'text-main': '#c5d1de',
      'text-muted': '#8b98a6',
      accent: '#c5d1de',
      danger: '#e5534b',
      link: '#6cb6ff',
    },
  },
]

export const themeOf = (id: ThemeId): Theme =>
  THEMES.find((theme) => theme.id === id) ?? (THEMES[0] as Theme)

export interface ThemeModel {
  theme: ThemeId
  scheme: ColorScheme
}

export const DEFAULT_THEME: ThemeModel = { theme: 'plain', scheme: 'auto' }

const StoredThemeCodec = t.type({
  theme: ThemeIdCodec,
  scheme: ColorSchemeCodec,
})
const STORAGE_KEY = 'rss-reader:theme:v1'

export const decodeTheme = (raw: string | null): ThemeModel => {
  if (raw === null) {
    return DEFAULT_THEME
  }
  try {
    const decoded = StoredThemeCodec.decode(JSON.parse(raw))
    return isRight(decoded) ? decoded.right : DEFAULT_THEME
  } catch {
    return DEFAULT_THEME
  }
}

export const loadTheme = (): ThemeModel =>
  decodeTheme(localStorage.getItem(STORAGE_KEY))

const systemIsDark = () =>
  window.matchMedia('(prefers-color-scheme: dark)').matches

export const resolveIsDark = (scheme: ColorScheme, systemDark: boolean) =>
  scheme === 'dark' || (scheme === 'auto' && systemDark)

export const paletteOf = (model: ThemeModel, systemDark: boolean): Palette => {
  const theme = themeOf(model.theme)
  return resolveIsDark(model.scheme, systemDark) ? theme.dark : theme.light
}

// Writes the palette into the CSS variables of the page, with the color
// scheme of the browser (scrollbars, form fields) to match
export const injectTheme = (model: ThemeModel): void => {
  const root = document.documentElement
  const dark = resolveIsDark(model.scheme, systemIsDark())
  const palette = paletteOf(model, systemIsDark())
  for (const [name, color] of Object.entries(palette)) {
    root.style.setProperty(`--color-${name}`, color)
  }
  root.style.colorScheme = dark ? 'dark' : 'light'
}

// In auto, the page follows the system when it turns light or dark. The
// listener reads the kept choice, so it lives outside the program, set up
// once on boot
export const followSystemScheme = (): void => {
  window
    .matchMedia('(prefers-color-scheme: dark)')
    .addEventListener('change', () => {
      const model = loadTheme()
      if (model.scheme === 'auto') {
        injectTheme(model)
      }
    })
}

export type ThemeMsg =
  | { _tag: 'SetTheme'; theme: ThemeId }
  | { _tag: 'SetScheme'; scheme: ColorScheme }
  | { _tag: 'Applied' }

// Keeps the choice, then writes it into the page
const applyCmd = (model: ThemeModel): Cmd<ThemeMsg> =>
  Task.attempt(
    Task.fromLambda(() => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(model))
      injectTheme(model)
    }),
    (): ThemeMsg => ({ _tag: 'Applied' }),
  )

export const themeUpdate = (
  msg: ThemeMsg,
  model: ThemeModel,
): [ThemeModel, Cmd<ThemeMsg>] => {
  switch (msg._tag) {
    case 'SetTheme': {
      const next = { ...model, theme: msg.theme }
      return [next, applyCmd(next)]
    }
    case 'SetScheme': {
      const next = { ...model, scheme: msg.scheme }
      return [next, applyCmd(next)]
    }
    case 'Applied':
      return [model, Cmd.none()]
  }
}
