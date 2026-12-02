/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { mobiToEpub } from 'reader-ui/mobi/convert'

import { type BooksApi, NOT_CONVERTED } from '../shared/api'

// Kindle books (MOBI 6, KF8) read as EPUB books: the window converts one
// once on each device (`mobiToEpub` of `reader-ui/mobi/convert`), the app
// or the browser keeps the converted copy, and every read of the book reads
// that copy, so the rest of the window reads a Kindle book as any EPUB
// (`entries`, `entry` and `search` of `BooksApi`). A book with DRM is never
// converted: its reads answer `KINDLE_DRM`, shown on its row

// The name of a book file: an EPUB (a file, or a folder as Apple Books
// keeps it), or a Kindle book (`.mobi`, `.azw3`, files only: a drop takes
// only an EPUB as a folder, `readDropped`)
export const isBookName = (name: string): boolean =>
  /.\.(epub|mobi|azw3)$/i.test(name)

// What the app does for a Kindle book: reads its file whole, and keeps the
// EPUB converted from it
export interface KindleApp {
  original: (id: string) => Promise<Uint8Array>
  keep: (id: string, epub: Uint8Array) => Promise<void>
}

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

export const isNotConverted = (error: unknown): boolean =>
  errorText(error).startsWith(NOT_CONVERTED)

type Reads = Pick<BooksApi, 'entries' | 'entry' | 'search'>

// The reads of a book, which convert a Kindle book first when the app says
// it has no copy of this converter (`NOT_CONVERTED`), then read again. One
// conversion runs at a time, as a library scan reads many books at once,
// and each book is converted once however many reads wait for it
export const convertingReads = (
  reads: Reads,
  app: KindleApp,
  convert: (bytes: Uint8Array) => Promise<Uint8Array> = mobiToEpub,
): Reads => {
  const running = new Map<string, Promise<void>>()
  let queue: Promise<unknown> = Promise.resolve()
  const converted = (id: string): Promise<void> => {
    const known = running.get(id)
    if (known !== undefined) {
      return known
    }
    const done = queue
      .catch(() => undefined)
      .then(async () => app.keep(id, await convert(await app.original(id))))
      .finally(() => running.delete(id))
    queue = done
    running.set(id, done)
    return done
  }
  const reading =
    <A extends unknown[], T>(read: (id: string, ...rest: A) => Promise<T>) =>
    async (id: string, ...rest: A): Promise<T> => {
      try {
        return await read(id, ...rest)
      } catch (error) {
        if (!isNotConverted(error)) {
          throw error
        }
        await converted(id)
        return read(id, ...rest)
      }
    }
  return {
    entries: reading(reads.entries),
    entry: reading(reads.entry),
    search: reading(reads.search),
  }
}
