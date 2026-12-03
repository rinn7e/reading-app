/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import * as t from 'io-ts'
import { Cmd, Task } from 'tea-cup-fp'

import { type Store } from '../store'

// The color theme of the whole page, like a color theme of an editor: it
// changes colors only. Each theme is a preset with a light and a dark
// palette, and the color scheme picks one of them (light, dark, or auto,
// which follows the system). The palette is written into the CSS variables
// of the page (`injectTheme`), on boot too, so the page never flashes
// another theme. A child TEA component, kept on this device, and in the box
// of the sync key as settings of the account (`reader-ui/sync/settings`)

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
  // The darker main text of each palette, drawn instead of its own while
  // `darkerText` is on: near black on a light background and near white on
  // a dark one, as Apple Books draws a book on white. The muted text keeps
  // its own shade either way
  darkerText: { light: string; dark: string }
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
    // Pitch black, for OLED screens and reading in the dark: neutral greys
    // with no tint, the panels a shade off black and hairline borders
    // keeping them apart
    dark: {
      bg: '#000000',
      panel: '#0a0a0a',
      line: '#222222',
      hover: '#161616',
      'text-main': '#e6e6e6',
      'text-muted': '#8f8f8f',
      accent: '#e6e8eb',
      danger: '#f97066',
      link: '#58a6ff',
    },
    darkerText: { light: '#000000', dark: '#f5f5f5' },
  },
  {
    // Solarized Light and Dark (Ethan Schoonover), as the presets of the
    // Claude Desktop Theme Tuner tune them
    id: 'cream',
    name: 'Solarized',
    light: {
      bg: '#fdf6e3',
      panel: '#eee8d5',
      line: '#e4ddc8',
      hover: '#f5efdc',
      'text-main': '#073642',
      'text-muted': '#455f67',
      accent: '#ad461b',
      danger: '#dc322f',
      link: '#ad461b',
    },
    dark: {
      bg: '#002b36',
      panel: '#00212b',
      line: '#0d4251',
      hover: '#073642',
      'text-main': '#eee8d5',
      'text-muted': '#93a1a1',
      accent: '#e0703f',
      danger: '#dc322f',
      link: '#e0703f',
    },
    darkerText: { light: '#0a0a0a', dark: '#fdf6e3' },
  },
  {
    // One Light and One Dark Pro (after Atom One), as the presets of the
    // Claude Desktop Theme Tuner tune them
    id: 'gray',
    name: 'One',
    light: {
      bg: '#fafafa',
      panel: '#eaeaeb',
      line: '#dededf',
      hover: '#eaeaeb',
      'text-main': '#383a42',
      'text-muted': '#65666c',
      accent: '#5168dc',
      danger: '#e34948',
      link: '#5168dc',
    },
    dark: {
      bg: '#282c34',
      panel: '#21252b',
      line: '#3e4451',
      hover: '#2c313a',
      'text-main': '#dcdfe4',
      'text-muted': '#abb2bf',
      accent: '#61afef',
      danger: '#e34948',
      link: '#61afef',
    },
    darkerText: { light: '#1e1f24', dark: '#eef0f3' },
  },
]

export const themeOf = (id: ThemeId): Theme =>
  THEMES.find((theme) => theme.id === id) ?? (THEMES[0] as Theme)

export interface ThemeModel {
  theme: ThemeId
  scheme: ColorScheme
  // The font size of the app, in pixels: the size of plain text, which the
  // rest of the interface is sized from (the root size, that 1rem is). The
  // reader keeps its own size (`READING_BASE_PX`)
  fontSize: number
  // The main text of every theme in its darker shade (`darkerText` of
  // `Theme`), off by default; it draws all the text of the app, the reader
  // too. A setting of the sync account, which a device can keep for itself
  // (a phone on and a computer off, `reader-ui/sync/settings`)
  darkerText: boolean
  // The ebook reader adds an entry to the contents of a book for each
  // chapter the book leaves out of them, on by default; off, the contents
  // are the entries of the book alone. A setting of the sync account, as
  // the darker text is; the RSS reader, which has no contents, keeps it
  // and never shows it
  addMissingChapters: boolean
}

// The switch of the chapters missing from the contents, as the Customize
// tab and Kept on this device name it
export const ADD_MISSING_CHAPTERS = 'Add chapters missing from the contents'

export const ThemeModelEq: EqClass.Eq<ThemeModel> = EqClass.struct<ThemeModel>({
  theme: S.Eq,
  scheme: S.Eq,
  fontSize: N.Eq,
  darkerText: B.Eq,
  addMissingChapters: B.Eq,
})

export const FONT_SIZE_PX = { min: 12, max: 20, default: 16 }

export const DEFAULT_THEME: ThemeModel = {
  theme: 'plain',
  scheme: 'auto',
  fontSize: FONT_SIZE_PX.default,
  darkerText: false,
  addMissingChapters: true,
}

// A theme kept before the font size existed reads with the default size,
// one kept before the darker text was a choice reads with it off, and one
// kept before the chapters missing from the contents were a choice reads
// with them added, so no step of the app data format
const StoredThemeCodec = t.intersection([
  t.type({ theme: ThemeIdCodec, scheme: ColorSchemeCodec }),
  t.partial({
    fontSize: t.number,
    darkerText: t.boolean,
    addMissingChapters: t.boolean,
  }),
])

// A size within the limits, in whole pixels
export const clampFontSize = (size: number): number =>
  Math.min(FONT_SIZE_PX.max, Math.max(FONT_SIZE_PX.min, Math.round(size)))
// Where the theme is kept, in the store of the app
export const THEME_KEY = 'theme:v1'
const STORAGE_KEY = THEME_KEY

export const decodeTheme = (raw: string | null): ThemeModel => {
  if (raw === null) {
    return DEFAULT_THEME
  }
  try {
    const decoded = StoredThemeCodec.decode(JSON.parse(raw))
    return isRight(decoded)
      ? {
          theme: decoded.right.theme,
          scheme: decoded.right.scheme,
          fontSize: clampFontSize(
            decoded.right.fontSize ?? FONT_SIZE_PX.default,
          ),
          darkerText: decoded.right.darkerText ?? false,
          addMissingChapters: decoded.right.addMissingChapters ?? true,
        }
      : DEFAULT_THEME
  } catch {
    return DEFAULT_THEME
  }
}

export const loadTheme = (store: Store): ThemeModel =>
  decodeTheme(store.read(STORAGE_KEY))

const systemIsDark = () =>
  window.matchMedia('(prefers-color-scheme: dark)').matches

export const resolveIsDark = (scheme: ColorScheme, systemDark: boolean) =>
  scheme === 'dark' || (scheme === 'auto' && systemDark)

// The palette on screen, with the main text in the shade the switch picks
export const paletteOf = (
  model: Pick<ThemeModel, 'theme' | 'scheme' | 'darkerText'>,
  systemDark: boolean,
): Palette => {
  const theme = themeOf(model.theme)
  const scheme = resolveIsDark(model.scheme, systemDark) ? 'dark' : 'light'
  const palette = theme[scheme]
  return model.darkerText
    ? { ...palette, 'text-main': theme.darkerText[scheme] }
    : palette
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
  // The quotes of an article or a book: softer than the text, unless the
  // switch asks for darker text, which reaches them too
  root.style.setProperty(
    '--color-text-quote',
    model.darkerText ? palette['text-main'] : palette['text-muted'],
  )
  root.style.colorScheme = dark ? 'dark' : 'light'
  // The size the whole interface is measured from (`reader.css`, which
  // measures a phone from the text size of the system instead)
  root.style.setProperty('--app-font-size', `${model.fontSize}px`)
}

// In auto, the page follows the system when it turns light or dark. The
// listener reads the kept choice, so it lives outside the program, set up
// once on boot
export const followSystemScheme = (store: Store): void => {
  window
    .matchMedia('(prefers-color-scheme: dark)')
    .addEventListener('change', () => {
      const model = loadTheme(store)
      if (model.scheme === 'auto') {
        injectTheme(model)
      }
    })
}

export type ThemeMsg =
  | { _tag: 'SetTheme'; theme: ThemeId }
  | { _tag: 'SetScheme'; scheme: ColorScheme }
  | { _tag: 'SetFontSize'; size: number }
  | { _tag: 'SetDarkerText'; on: boolean }
  | { _tag: 'SetAddMissingChapters'; on: boolean }
  // Back to the defaults: the theme, the scheme, the font size, the
  // darker text and the chapters missing from the contents
  | { _tag: 'Reset' }
  // The settings of the account, from the box of the sync key
  | { _tag: 'Synced'; theme: ThemeModel }
  // Another tab stored this theme: shown here, not written again
  | { _tag: 'Followed'; theme: ThemeModel }
  | { _tag: 'Applied' }

// Keeps the choice, then writes it into the page
const applyCmd = (store: Store, model: ThemeModel): Cmd<ThemeMsg> =>
  Task.attempt(
    Task.fromLambda(() => {
      store.write(STORAGE_KEY, model)
      injectTheme(model)
    }),
    (): ThemeMsg => ({ _tag: 'Applied' }),
  )

export const themeUpdate = (
  msg: ThemeMsg,
  model: ThemeModel,
  store: Store,
): [ThemeModel, Cmd<ThemeMsg>] => {
  switch (msg._tag) {
    case 'SetTheme': {
      const next = { ...model, theme: msg.theme }
      return [next, applyCmd(store, next)]
    }
    case 'SetScheme': {
      const next = { ...model, scheme: msg.scheme }
      return [next, applyCmd(store, next)]
    }
    case 'SetFontSize': {
      const next = { ...model, fontSize: clampFontSize(msg.size) }
      return [next, applyCmd(store, next)]
    }
    case 'SetDarkerText': {
      const next = { ...model, darkerText: msg.on }
      return [next, applyCmd(store, next)]
    }
    case 'SetAddMissingChapters': {
      const next = { ...model, addMissingChapters: msg.on }
      return [next, applyCmd(store, next)]
    }
    case 'Reset':
      return [DEFAULT_THEME, applyCmd(store, DEFAULT_THEME)]
    case 'Synced': {
      const next = { ...msg.theme, fontSize: clampFontSize(msg.theme.fontSize) }
      return [next, applyCmd(store, next)]
    }
    case 'Followed':
      return [
        msg.theme,
        Task.attempt(
          Task.fromLambda(() => injectTheme(msg.theme)),
          (): ThemeMsg => ({ _tag: 'Applied' }),
        ),
      ]
    case 'Applied':
      return [model, Cmd.none()]
  }
}
