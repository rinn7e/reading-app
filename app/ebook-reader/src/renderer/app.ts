/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type LayoutConfig } from 'reader-ui/layout/layout'
import { type TitleBar } from 'reader-ui/layout/view'
import { BACK_EDGE_PX } from 'reader-ui/overlay/overlay'
import { type ProfileEnv } from 'reader-ui/profile/profile'
import {
  READING_DEFAULTS,
  type ReadingDefaults,
  withReadingMode,
} from 'reader-ui/reading/reading'
import { storeOf } from 'reader-ui/storage/schema'

import { EBOOK_SCHEMA } from './storage/schema'

// What makes the shared reader (`reader-ui`) the ebook reader: its name, its
// panels, and where it keeps its settings

export const APP_NAME = 'R7E Ebook Reader'

// The normal panels: the books, the reader, and the contents of the book
export type Panel = 'books' | 'content' | 'toc'

export const LAYOUT: LayoutConfig<Panel> = {
  // A phone goes from the books to the contents to the reader
  panels: ['books', 'toc', 'content'],
  content: 'content',
  // The books, then the contents of the book open beside them, then the
  // reader, as the maintainer set them up on a wide screen
  defaultOrder: ['books', 'toc', 'content'],
  defaultWidths: { books: 22.5, content: 40, toc: 31.25 },
  growing: ['content', 'books', 'toc'],
  storageKey: 'layout:v1',
  // On a phone each page slides in over the one before, and a swipe from
  // its left edge goes back
  phonePage: 'SidePage',
  // The reading settings, a sheet over the chapter, which shows each
  // change as it is made
  phoneFloating: 'BottomSheet',
  // The reader turns its pages with a swipe: it goes back to the contents
  // only from its left edge, as the back swipe of iOS
  phoneDragEdge: { content: BACK_EDGE_PX },
}

// The settings of the shared components, kept as `ebook-reader:<key>`
export const STORE = storeOf(EBOOK_SCHEMA)

// The profile, kept as `ebook-reader:profile:v1`, named after the app when
// no name is typed
export const PROFILE_ENV: ProfileEnv = { store: STORE, appName: APP_NAME }

// The logo shown, one of the variants in `public/logo/`: a diamond in a
// diamond with twin hooks, in the style of the logo of the RSS reader
// (variant 1 a light green, 2 a deeper green, 3 a dark slate)
export const LOGO_VARIANT: 'variant-1' | 'variant-2' | 'variant-3' = 'variant-2'

// On macOS the window has no title bar of its own (`create_window` in
// `src-tauri/src/lib.rs`): the top bar takes its place, at a height the
// window buttons are centred in (`TRAFFIC_LIGHTS_Y`), with room for them on
// its left, kept in fullscreen too. Windows and Linux keep the title bar of
// the system, and so would an iPhone or iPad, whose user agent says "like
// Mac OS X" but not "Macintosh"
const IN_MAC_WINDOW =
  '__TAURI_INTERNALS__' in window && navigator.userAgent.includes('Macintosh')

export const TITLE_BAR: TitleBar | undefined = IN_MAC_WINDOW
  ? {
      // 40 pixels and the border, as tall as the top bar elsewhere at the
      // default font size of the app
      height: 41,
      // The buttons take 14 to 74 pixels from the left
      // (`TRAFFIC_LIGHTS_X`), and as much room again after them
      inset: 88,
    }
  : undefined

// The iPhone app: its library is the Documents folder of the app, which the
// Files app shows, with no library folders and no Trash, and Google Drive
// only through the connection the sync key brings, with no Connect or
// Import (`documents` of `App` in `src-tauri/src/lib.rs`)
export const ON_PHONE =
  '__TAURI_INTERNALS__' in window &&
  /\b(iPhone|iPod)\b/.test(navigator.userAgent)

// The web release (`https://reader.rinn7e.com/ebook/`), built with
// `--mode web`: the browser plays the app (`browser/books.ts`), its library
// only the books added from a URL, kept in the storage of the browser
export const ON_WEB = import.meta.env.MODE === 'web'

// The reading settings of a new reader of each kind: Scroll mode in the
// web release, as a page in a browser scrolls, and pages in the apps. A
// browser and the desktop app are both a computer, so the sync never sends
// a mode no user picked (`PICKED_ONLY` of `reader-ui/sync/settings`)
export const APP_READING_DEFAULTS: ReadingDefaults = ON_WEB
  ? withReadingMode(READING_DEFAULTS, 'scroll')
  : READING_DEFAULTS

// The address of the web release the share link of a book opens
// (`shareLinkOf`): the page itself in the web release (the dev server
// while developing), the published one from the apps
export const SHARE_BASE = ON_WEB
  ? `${window.location.origin}${window.location.pathname}`
  : 'https://reader.rinn7e.com/ebook/'

// The name of the Documents folder of the app, as the Files app shows it
export const PHONE_FOLDER = 'On My iPhone'

// The key Command [ and ] are pressed with, named in the titles of back and
// forward: Command on a Mac, Control elsewhere (`historyKey` takes both)
export const HISTORY_KEY = navigator.userAgent.includes('Macintosh')
  ? 'Command'
  : 'Control'
