/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { unzipSync } from 'fflate'

import { type BookSource } from '../src/renderer/epub/epub'

// A book read from the bytes of its zip as the app reads it, one file at a
// time (`book_entries`, `book_entry`), with the files asked in order
export const zipSource = (
  bytes: Uint8Array,
): BookSource & { asked: string[] } => {
  const files = unzipSync(bytes)
  const asked: string[] = []
  return {
    names: Object.keys(files),
    asked,
    read: (path) => {
      asked.push(path)
      const file = files[path]
      return file === undefined
        ? Promise.reject(new Error(`The book has no file ${path}`))
        : Promise.resolve(file)
    },
  }
}
