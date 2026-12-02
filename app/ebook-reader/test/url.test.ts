/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { modelWith } from '../src/renderer/update'
import {
  type AppUrl,
  FIRST_ENTRY,
  appUrlOf,
  canGoBack,
  canGoForward,
  decodeAppUrl,
  decodeLastOpen,
  encodeAppUrl,
  entryWrites,
  historyAfter,
  historyLanded,
  historyOnLoad,
  keepLastOpen,
  lastOpenOf,
  placeTextOf,
  readEntryState,
  shareLinkOf,
  sharedUrlOf,
  startUrlOf,
} from '../src/renderer/url'

describe('the share link of a book of the web', () => {
  const BOOK = 'https://example.org/books/Le Rouge.epub?x=1&y=2#c'

  it('spells the URL of the book at the address of the web release, and reads it back', () => {
    const link = shareLinkOf('https://reader.rinn7e.com/ebook/', BOOK)
    expect(link).toBe(
      'https://reader.rinn7e.com/ebook/?url=https%3A%2F%2Fexample.org%2Fbooks%2FLe+Rouge.epub%3Fx%3D1%26y%3D2%23c',
    )
    const url = new URL(link)
    expect(sharedUrlOf(`${url.search}${url.hash}`)).toBe(BOOK)
  })

  it('reads no share link from any other place', () => {
    expect(sharedUrlOf('')).toBeNull()
    expect(sharedUrlOf('?book=a&chapter=2')).toBeNull()
    expect(sharedUrlOf('?url=')).toBeNull()
    expect(sharedUrlOf('#url=https://example.org/a.epub')).toBeNull()
  })

  it('stays in the URL only while it is taken', () => {
    const model = modelWith()
    expect(placeTextOf(model)).toBe('')
    expect(
      placeTextOf({ ...model, sharing: { _tag: 'Naming', url: BOOK } }),
    ).toBe(shareLinkOf('', BOOK))
  })
})

describe('the URL of a place', () => {
  it('spells each place in the query string and fragment, and reads it back', () => {
    const places: [AppUrl, string][] = [
      [{ book: null, page: null }, ''],
      [{ book: { id: 'a', at: null }, page: null }, '?book=a'],
      [
        {
          book: { id: 'a', at: { chapter: 3, target: { _tag: 'Top' } } },
          page: null,
        },
        '?book=a&chapter=3',
      ],
      [
        {
          book: {
            id: 'a',
            at: { chapter: 0, target: { _tag: 'Progress', progress: 0.4213 } },
          },
          page: null,
        },
        '?book=a&chapter=0&at=0.4213',
      ],
      [
        {
          book: {
            id: 'a',
            at: { chapter: 2, target: { _tag: 'Fragment', id: 'note 1' } },
          },
          page: null,
        },
        '?book=a&chapter=2#note%201',
      ],
      // The words of a bookmark, found again whatever the text size
      [
        {
          book: {
            id: 'a',
            at: {
              chapter: 2,
              target: {
                _tag: 'Text',
                progress: 0.4,
                words: 'It was a dark night',
              },
            },
          },
          page: null,
        },
        '?book=a&chapter=2&at=0.4&text=It+was+a+dark+night',
      ],
      [
        {
          book: {
            id: 'a',
            at: {
              chapter: 0,
              target: { _tag: 'Text', progress: 0, words: 'Chapter One' },
            },
          },
          page: null,
        },
        '?book=a&chapter=0&text=Chapter+One',
      ],
      // The page of a phone on top
      [
        {
          book: { id: 'a', at: { chapter: 1, target: { _tag: 'Top' } } },
          page: 'contents',
        },
        '?book=a&chapter=1&view=contents',
      ],
      [
        {
          book: {
            id: 'a',
            at: { chapter: 2, target: { _tag: 'Fragment', id: 'n' } },
          },
          page: 'reader',
        },
        '?book=a&chapter=2&view=reader#n',
      ],
      [{ book: { id: 'a', at: null }, page: 'reader' }, '?book=a&view=reader'],
    ]
    for (const [place, url] of places) {
      expect(encodeAppUrl(place)).toBe(url)
      expect(decodeAppUrl(url)).toEqual(place)
    }
  })

  it('keeps four digits of the progress, and leaves out the top', () => {
    const at = (progress: number) =>
      encodeAppUrl({
        book: {
          id: 'a',
          at: { chapter: 1, target: { _tag: 'Progress', progress } },
        },
        page: null,
      })
    expect(at(0.123456)).toBe('?book=a&chapter=1&at=0.1235')
    expect(at(0)).toBe('?book=a&chapter=1')
    expect(at(0.00001)).toBe('?book=a&chapter=1')
  })

  it('leaves out what it does not know', () => {
    expect(decodeAppUrl('?book=&chapter=2')).toEqual({ book: null, page: null })
    expect(decodeAppUrl('?other=1')).toEqual({ book: null, page: null })
    expect(decodeAppUrl('?book=a&chapter=-1')).toEqual({
      book: { id: 'a', at: null },
      page: null,
    })
    expect(decodeAppUrl('?book=a&chapter=1&at=2')).toEqual({
      book: { id: 'a', at: { chapter: 1, target: { _tag: 'Top' } } },
      page: null,
    })
    expect(decodeAppUrl('?book=a&chapter=1&at=x#')).toEqual({
      book: { id: 'a', at: { chapter: 1, target: { _tag: 'Top' } } },
      page: null,
    })
    expect(decodeAppUrl('?book=a&view=other').page).toBeNull()
    expect(decodeAppUrl('?book=a&chapter=1#%E0')).toEqual({
      book: { id: 'a', at: { chapter: 1, target: { _tag: 'Top' } } },
      page: null,
    })
  })

  it('reads a book still to open at the place it was left', () => {
    const model = {
      ...modelWith([
        {
          id: 'a',
          title: 'A',
          author: null,
          addedAt: 0,
          position: { chapter: 4, progress: 0.5, at: 0 },
          read: [],
          marks: {},
          chapters: [0, 1, 2, 3, 4],
          contentsScroll: { progress: 0, at: 0 },
          bookmarks: { kept: {}, removed: {} },
        },
      ]),
      opening: { _tag: 'Wanted' as const, id: 'a', at: null },
    }
    expect(encodeAppUrl(appUrlOf(model))).toBe('?book=a&chapter=4&at=0.5')
    expect(encodeAppUrl(appUrlOf(modelWith()))).toBe('')
  })
})

describe('where the window is in its history', () => {
  const push = { _tag: 'PushUrl' as const, left: '', place: '?book=a' }
  const replace = { _tag: 'ReplaceUrl' as const, place: '?book=a' }

  it('has nowhere to go at its first entry', () => {
    expect(canGoBack(FIRST_ENTRY)).toBe(false)
    expect(canGoForward(FIRST_ENTRY)).toBe(false)
  })

  it('makes each push the last entry, and leaves a replace where it is', () => {
    const two = historyAfter(historyAfter(FIRST_ENTRY, push), push)
    expect(two).toMatchObject({ index: 2, last: 2 })
    expect(historyAfter(two, replace)).toEqual(two)
    // A push after going back drops the entries that were after it
    expect(historyAfter(historyLanded(two, 0), push)).toMatchObject({
      index: 1,
      last: 1,
    })
  })

  it('goes back and forward over the entries pushed', () => {
    const two = { index: 2, last: 2, places: [] }
    const back = historyLanded(two, 1)
    expect(back).toMatchObject({ index: 1, last: 2 })
    expect(canGoBack(back)).toBe(true)
    expect(canGoForward(back)).toBe(true)
    const first = historyLanded(back, 0)
    expect(canGoBack(first)).toBe(false)
    expect(canGoForward(first)).toBe(true)
    expect(canGoForward(historyLanded(first, 2))).toBe(false)
  })

  it('learns of an entry further on from a reload that went back', () => {
    // A reload knows only the index of its entry
    expect(historyLanded({ index: 1, last: 1, places: [] }, 3)).toMatchObject({
      index: 3,
      last: 3,
    })
  })

  it('counts an entry of the release before as the first', () => {
    expect(
      historyLanded({ index: 2, last: 4, places: [] }, null),
    ).toMatchObject({
      index: 0,
      last: 4,
    })
  })
})

describe('the state of an entry of the history', () => {
  it('holds the place and the index', () => {
    expect(readEntryState({ place: '?book=a', index: 3 })).toEqual({
      place: '?book=a',
      index: 3,
    })
  })

  it('reads the place alone of the release before', () => {
    expect(readEntryState('?book=a&chapter=1')).toEqual({
      place: '?book=a&chapter=1',
      index: null,
    })
  })

  it('leaves out what it does not know', () => {
    expect(readEntryState(null)).toEqual({ place: null, index: null })
    expect(readEntryState({ place: 1, index: 1 })).toEqual({
      place: null,
      index: null,
    })
    expect(readEntryState({ place: '?book=a', index: -1 })).toEqual({
      place: '?book=a',
      index: null,
    })
    expect(readEntryState({ place: '', index: 1.5 })).toEqual({
      place: '',
      index: null,
    })
  })
})

describe('the entries written to the history', () => {
  it('writes the place left with its own index, then pushes the next one', () => {
    const write = {
      _tag: 'PushUrl' as const,
      left: '?book=a&chapter=1&at=0.5',
      place: '?book=a&chapter=3#note',
    }
    const before = { index: 1, last: 1, places: [] }
    expect(entryWrites(write, before, historyAfter(before, write))).toEqual([
      {
        _tag: 'Replace',
        state: { place: '?book=a&chapter=1&at=0.5', index: 1 },
        url: '?book=a&chapter=1&at=0.5',
      },
      {
        _tag: 'Push',
        state: { place: '?book=a&chapter=3#note', index: 2 },
        url: '?book=a&chapter=3#note',
      },
    ])
  })

  it('replaces the entry shown with its index', () => {
    const history = { index: 2, last: 4, places: [] }
    const write = { _tag: 'ReplaceUrl' as const, place: '?book=a' }
    expect(entryWrites(write, history, historyAfter(history, write))).toEqual([
      {
        _tag: 'Replace',
        state: { place: '?book=a', index: 2 },
        url: '?book=a',
      },
    ])
  })

  it('lands back and forward on the index each entry was written with', () => {
    // Three moves from the first entry, each written as the window writes it
    const moves = [
      '?book=a&chapter=0',
      '?book=a&chapter=2',
      '?book=a&chapter=4',
    ]
    const entries: Record<string, unknown>[] = [{ place: '', index: 0 }]
    const shown = moves.reduce((history, place, i) => {
      const write = {
        _tag: 'PushUrl' as const,
        left: moves[i - 1] ?? '',
        place,
      }
      const after = historyAfter(history, write)
      for (const entry of entryWrites(write, history, after)) {
        if (entry._tag === 'Replace') {
          entries[history.index] = entry.state
        } else {
          entries[after.index] = entry.state
        }
      }
      return after
    }, FIRST_ENTRY)
    const land = (history: typeof shown, at: number) => {
      const read = readEntryState(entries[at])
      return historyLanded(history, read.index)
    }
    const back = land(land(land(shown, 2), 1), 0)
    expect(back).toMatchObject({ index: 0, last: 3 })
    expect(canGoBack(back)).toBe(false)
    expect(readEntryState(entries[2]).place).toBe('?book=a&chapter=2')
    const forward = land(back, 3)
    expect(canGoForward(forward)).toBe(false)
    expect(canGoBack(forward)).toBe(true)
  })

  it('opens at the index of its entry on a reload, or at the first', () => {
    expect(historyOnLoad({ place: '?book=a', index: 3 })).toMatchObject({
      index: 3,
      last: 3,
    })
    expect(historyOnLoad('?book=a')).toEqual(FIRST_ENTRY)
    expect(historyOnLoad(null)).toEqual(FIRST_ENTRY)
  })
})

describe('the book and the page left open', () => {
  it('reads what was kept, and the library for anything it cannot read', () => {
    expect(decodeLastOpen('{"book":"a","page":"contents"}')).toEqual({
      book: 'a',
      page: 'contents',
    })
    expect(decodeLastOpen('{"book":"a","page":null}')).toEqual({
      book: 'a',
      page: null,
    })
    expect(decodeLastOpen('null')).toBeNull()
    expect(decodeLastOpen(null)).toBeNull()
    expect(decodeLastOpen('{"book":')).toBeNull()
    expect(decodeLastOpen('{"book":"a","page":"x"}')).toBeNull()
    expect(decodeLastOpen('{"page":"reader"}')).toBeNull()
    expect(decodeLastOpen('[1]')).toBeNull()
  })

  it('keeps the book and the page of a place, writing only a change', () => {
    const kept = new Map<string, string>()
    const writes: string[] = []
    const store = {
      read: (key: string) => kept.get(key) ?? null,
      write: (key: string, value: unknown) => {
        writes.push(key)
        kept.set(key, JSON.stringify(value))
      },
      remove: (key: string) => {
        kept.delete(key)
      },
    }
    keepLastOpen(store, '?book=a&chapter=2&at=0.5&view=reader')
    expect(decodeLastOpen(kept.get('last-open:v1') ?? null)).toEqual({
      book: 'a',
      page: 'reader',
    })
    keepLastOpen(store, '?book=a&chapter=3&view=reader')
    expect(writes).toHaveLength(1)
    keepLastOpen(store, '')
    expect(kept.get('last-open:v1')).toBe('null')
    expect(writes).toHaveLength(2)
    // A share link being taken names no book yet: what was kept stays
    keepLastOpen(store, '?book=b&chapter=0')
    keepLastOpen(store, '?url=https%3A%2F%2Fexample.org%2Fa.epub')
    expect(decodeLastOpen(kept.get('last-open:v1') ?? null)?.book).toBe('b')
  })

  it('opens a start with no place on what was kept, at the place reached', () => {
    const none = decodeAppUrl('')
    expect(startUrlOf(none, { book: 'a', page: 'contents' })).toEqual({
      book: { id: 'a', at: null },
      page: 'contents',
    })
    expect(startUrlOf(none, null)).toEqual(none)
    expect(lastOpenOf(none)).toBeNull()
  })
})
