/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { modelWith } from '../src/renderer/update'
import {
  type AppUrl,
  appUrlOf,
  decodeAppUrl,
  encodeAppUrl,
} from '../src/renderer/url'

describe('the URL of a place', () => {
  it('spells each place in the query string and fragment, and reads it back', () => {
    const places: [AppUrl, string][] = [
      [{ book: null }, ''],
      [{ book: { id: 'a', at: null } }, '?book=a'],
      [
        { book: { id: 'a', at: { chapter: 3, target: { _tag: 'Top' } } } },
        '?book=a&chapter=3',
      ],
      [
        {
          book: {
            id: 'a',
            at: { chapter: 0, target: { _tag: 'Progress', progress: 0.4213 } },
          },
        },
        '?book=a&chapter=0&at=0.4213',
      ],
      [
        {
          book: {
            id: 'a',
            at: { chapter: 2, target: { _tag: 'Fragment', id: 'note 1' } },
          },
        },
        '?book=a&chapter=2#note%201',
      ],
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
      })
    expect(at(0.123456)).toBe('?book=a&chapter=1&at=0.1235')
    expect(at(0)).toBe('?book=a&chapter=1')
    expect(at(0.00001)).toBe('?book=a&chapter=1')
  })

  it('leaves out what it does not know', () => {
    expect(decodeAppUrl('?book=&chapter=2')).toEqual({ book: null })
    expect(decodeAppUrl('?other=1')).toEqual({ book: null })
    expect(decodeAppUrl('?book=a&chapter=-1')).toEqual({
      book: { id: 'a', at: null },
    })
    expect(decodeAppUrl('?book=a&chapter=1&at=2')).toEqual({
      book: { id: 'a', at: { chapter: 1, target: { _tag: 'Top' } } },
    })
    expect(decodeAppUrl('?book=a&chapter=1&at=x#')).toEqual({
      book: { id: 'a', at: { chapter: 1, target: { _tag: 'Top' } } },
    })
    expect(decodeAppUrl('?book=a&chapter=1#%E0')).toEqual({
      book: { id: 'a', at: { chapter: 1, target: { _tag: 'Top' } } },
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
          position: { chapter: 4, progress: 0.5 },
          read: [],
          chapters: [0, 1, 2, 3, 4],
        },
      ]),
      opening: { _tag: 'Wanted' as const, id: 'a', at: null },
    }
    expect(encodeAppUrl(appUrlOf(model))).toBe('?book=a&chapter=4&at=0.5')
    expect(encodeAppUrl(appUrlOf(modelWith()))).toBe('')
  })
})
