/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type LayoutConfig } from 'reader-ui/layout/layout'
import { type ProfileEnv } from 'reader-ui/profile/profile'

import { rssStore } from './storage/schema'

// What makes the shared reader (`reader-ui`) the RSS reader: its name, its
// panels, and where it keeps its settings

export const APP_NAME = 'R7E RSS Reader'

// The normal panels of the page: the feeds, the articles and the reader
export type NormalPanel = 'feeds' | 'articles' | 'content'

export const LAYOUT: LayoutConfig<NormalPanel> = {
  panels: ['feeds', 'articles', 'content'],
  content: 'content',
  defaultOrder: ['feeds', 'articles', 'content'],
  defaultWidths: { feeds: 20, articles: 28, content: 40 },
  growing: ['content', 'articles', 'feeds'],
  storageKey: 'layout:v1',
  // On a phone each panel takes the place of the one before
  phonePage: 'InPlace',
  phoneFloating: 'InPlace',
  phoneDragEdge: {},
}

// The settings of the shared components, kept as `rss-reader:<key>`
export const STORE = rssStore()

export const PROFILE_ENV: ProfileEnv = { store: STORE, appName: APP_NAME }

// The logo shown, one of the variants in `public/logo/` (variant 1 the
// orange of the RSS logo, 2 amber, 3 bright orange). Switching it also
// takes the favicons of `public/` exported from that variant
export const LOGO_VARIANT: 'variant-1' | 'variant-2' | 'variant-3' = 'variant-2'
