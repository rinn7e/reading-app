/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type StoredData } from './schema'

// Migration steps that more than one app runs, each with the key of its
// app. A step that has shipped is never edited (`MigrationStep`), so it
// stays here as it shipped, apart from the types it once matched

// App data format 5 of the RSS reader and the ebook reader, which named the
// fonts of the reader: the serif of before (`serif`) is Iowan, so a reader
// keeps the font they chose. `key` is the key of the reading settings, with
// the prefix of the app
export const readingFontByName =
  (key: string) =>
  (stored: StoredData): StoredData => {
    const reading = stored[key]
    if (
      typeof reading !== 'object' ||
      reading === null ||
      !('font' in reading) ||
      reading.font !== 'serif'
    ) {
      // Nothing kept, the sans, or nothing this step can read: left as it
      // is, and the decoder falls back to the default
      return stored
    }
    return { ...stored, [key]: { ...reading, font: 'iowan' } }
  }
