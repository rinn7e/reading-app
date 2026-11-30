/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type LayoutConfig } from 'reader-ui/layout/layout'
import { storeOf } from 'reader-ui/storage/schema'

import { EBOOK_SCHEMA } from './storage/schema'

// What makes the shared reader (`reader-ui`) the ebook reader: its name, its
// panels, and where it keeps its settings

export const APP_NAME = 'Ebook Reader'

// The normal panels: the books, the reader, and the contents of the book
export type Panel = 'books' | 'content' | 'toc'

export const LAYOUT: LayoutConfig<Panel> = {
  // A phone goes from the books to the contents to the reader
  panels: ['books', 'toc', 'content'],
  content: 'content',
  defaultOrder: ['books', 'content', 'toc'],
  defaultWidths: { books: 16, content: 40, toc: 16 },
  growing: ['content', 'books', 'toc'],
  storageKey: 'layout:v1',
}

// The settings of the shared components, kept as `ebook-reader:<key>`
export const STORE = storeOf(EBOOK_SCHEMA)

// The logo shown, one of the variants in `public/logo/`: a diamond in a
// diamond with twin hooks, in the style of the logo of the RSS reader
// (variant 1 a light green, 2 a deeper green, 3 a dark slate)
export const LOGO_VARIANT: 'variant-1' | 'variant-2' | 'variant-3' = 'variant-2'
