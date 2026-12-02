/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { READING_DEFAULTS } from 'reader-ui/reading/reading'
import { type Cmd } from 'tea-cup-fp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  type Book,
  LIBRARY_KEY,
  START,
  mergeBook,
  withFollowedBooks,
} from '../src/renderer/library'
import {
  CURRENT_SCHEMA_VERSION,
  STORAGE_PREFIX,
} from '../src/renderer/storage/schema'
import { storageMsg } from '../src/renderer/subscription'
import { type Model, type Msg } from '../src/renderer/type'
import { modelWith, update } from '../src/renderer/update'
import {
  EMPTY_WEB,
  WEB_KEY,
  type WebLibrary,
  withWebBook,
  withoutWebBook,
} from '../src/renderer/web'

// Tabs of one browser running the web release: each keeps its own copy of
// the books and of the books of the web, and follows what another stored

const book = (id: string, changes: Partial<Book> = {}): Book => ({
  id,
  title: id,
  author: null,
  addedAt: 0,
  position: START,
  read: [],
  marks: {},
  chapters: null,
  contentsScroll: { progress: 0, at: 0 },
  bookmarks: { kept: {}, removed: {} },
  ...changes,
})

const ref = (id: string) => ({
  id,
  url: `https://books.example.org/${id}.epub`,
  size: null,
})

// The writes a step makes to the storage of the browser
const writesOf = async (cmd: Cmd<Msg>): Promise<string[]> => {
  const writes = vi.spyOn(Storage.prototype, 'setItem')
  cmd.execute(() => undefined)
  await new Promise((done) => setTimeout(done, 0))
  const keys = writes.mock.calls.map(([key]) => key)
  writes.mockRestore()
  return keys
}

// Stored in the format of this build, which the store writes to only
beforeEach(() => {
  localStorage.setItem(
    `${STORAGE_PREFIX}schema`,
    String(CURRENT_SCHEMA_VERSION),
  )
})

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('one book as two tabs keep it', () => {
  it('takes the later place and each chapter as it was marked last', () => {
    const here = book('a', {
      position: { chapter: 3, progress: 0.5, at: 10 },
      read: [1, 2],
      marks: { '1': 5, '2': 20 },
    })
    const there = book('a', {
      position: { chapter: 7, progress: 0.1, at: 30 },
      // Chapter 1 marked not read later, chapter 2 earlier, 4 read before
      // marks had a time
      read: [3, 4],
      marks: { '1': 8, '2': 15, '3': 9 },
    })
    const merged = mergeBook(here, there)
    expect(merged.position).toEqual({ chapter: 7, progress: 0.1, at: 30 })
    expect(merged.read).toEqual([2, 3, 4])
    expect(merged.marks).toEqual({ '1': 8, '2': 20, '3': 9 })
    // The same, whichever tab merges
    expect(mergeBook(there, here).read).toEqual([2, 3, 4])
    expect(mergeBook(there, here).position).toEqual(merged.position)
  })

  it('is the same whichever tab merges, also on a tie in time', () => {
    const here = book('a', {
      title: 'From the file',
      addedAt: 4,
      position: { chapter: 3, progress: 0.4, at: 10 },
      contentsScroll: { progress: 0.2, at: 7 },
      read: [1],
      marks: { '1': 5 },
      chapters: [0, 1, 2],
    })
    const there = book('a', {
      title: 'From the box',
      addedAt: 2,
      position: { chapter: 3, progress: 0.41, at: 10 },
      contentsScroll: { progress: 0.3, at: 7 },
      read: [],
      marks: { '1': 5 },
      chapters: [0, 1, 2, 3],
    })
    expect(mergeBook(here, there)).toEqual(mergeBook(there, here))
  })

  it('takes the bookmarks of both, a removal of one tab leaving the other', () => {
    const mark = {
      chapter: 1,
      progress: 0.2,
      words: 'Words',
      name: null,
      at: 5,
    }
    const here = book('a', {
      bookmarks: { kept: { b1: mark, b2: { ...mark, at: 6 } }, removed: {} },
    })
    const there = book('a', {
      bookmarks: { kept: { b1: mark }, removed: { b2: 7 } },
    })
    const merged = mergeBook(here, there)
    expect(merged.bookmarks).toEqual({ kept: { b1: mark }, removed: { b2: 7 } })
    expect(mergeBook(there, here)).toEqual(merged)
  })

  it('keeps the books of both tabs', () => {
    expect(
      withFollowedBooks([book('a')], [book('b'), book('a')]).map(
        (each) => each.id,
      ),
    ).toEqual(['a', 'b'])
  })
})

describe('two tabs of the web release', () => {
  const told = (key: string, value: unknown) =>
    storageMsg(
      READING_DEFAULTS.computer,
      `${STORAGE_PREFIX}${key}`,
      JSON.stringify(value),
    )

  it('follow the places and chapters read of the other', async () => {
    const here: Model = {
      ...modelWith(),
      books: [book('a', { position: { chapter: 1, progress: 0, at: 10 } })],
    }
    const there = [
      book('a', { position: { chapter: 5, progress: 0, at: 20 } }),
      book('b'),
    ]
    const [followed, cmd] = update(told(LIBRARY_KEY, { books: there }), here)
    expect(followed.books.map((each) => each.id)).toEqual(['a', 'b'])
    expect(followed.books[0]?.position.chapter).toBe(5)
    // Nothing newer here: nothing written back
    expect(await writesOf(cmd)).toEqual([])
  })

  it('write back only what this tab holds newer', async () => {
    const here: Model = {
      ...modelWith(),
      books: [book('a', { position: { chapter: 9, progress: 0, at: 50 } })],
    }
    const [, cmd] = update(
      told(LIBRARY_KEY, {
        books: [book('a', { position: { chapter: 1, progress: 0, at: 20 } })],
      }),
      here,
    )
    expect(await writesOf(cmd)).toEqual([`${STORAGE_PREFIX}${LIBRARY_KEY}`])
  })

  it('stop writing to each other once a place ties in time', async () => {
    const place = (progress: number) =>
      book('b', { position: { chapter: 3, progress, at: 10 } })
    // Tab A jumped to the place kept, landing a little further at its width
    const tabB: Model = { ...modelWith(), books: [place(0.4)] }
    const [followedB, cmdB] = update(
      told(LIBRARY_KEY, { books: [place(0.41)] }),
      tabB,
    )
    const written = await writesOf(cmdB)
    // Tab A takes what B wrote back, if anything, and writes no more
    const tabA: Model = { ...modelWith(), books: [place(0.41)] }
    const [, cmdA] = update(told(LIBRARY_KEY, { books: followedB.books }), tabA)
    expect([...written, ...(await writesOf(cmdA))].length).toBeLessThan(2)
  })

  it('never lose a book of the web the other tab added, when this one removes another', async () => {
    // This tab knew of `y` only; the other added `x` and stored it
    const here: Model = {
      ...modelWith(),
      web: withWebBook(EMPTY_WEB, ref('url:y'), 1),
    }
    const there: WebLibrary = withWebBook(
      withWebBook(EMPTY_WEB, ref('url:y'), 1),
      ref('url:x'),
      2,
    )
    const [followed] = update(told(WEB_KEY, there), here)
    expect(Object.keys(followed.web.books).sort()).toEqual(['url:x', 'url:y'])
    // And a removal there leaves here too
    const [removed] = update(
      told(WEB_KEY, withoutWebBook(there, 'url:y', 3)),
      followed,
    )
    expect(removed.web.removed).toEqual({ 'url:y': 3 })
  })

  it('leave a key removed (Log out) to the format of the page', () => {
    expect(
      storageMsg(
        READING_DEFAULTS.computer,
        `${STORAGE_PREFIX}${WEB_KEY}`,
        null,
      ),
    ).toEqual({
      _tag: 'NoOp',
    })
  })
})
