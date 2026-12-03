/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { memoryStore } from 'reader-ui/store'
import { describe, expect, it } from 'vitest'

import {
  KEPT_SECTION_BOOKS,
  decodeKeptSections,
  loadKeptSections,
  saveKeptSections,
  sectionLabelsOf,
  withSectionLabelsKept,
} from '../src/renderer/sections'

describe('the labels kept of the chapters the contents skip', () => {
  it('are the ones of the file as it is, added to as they are read', () => {
    const kept = withSectionLabelsKept([], 'a', 10, { 'c1.xhtml': 'One' })
    const more = withSectionLabelsKept(kept, 'a', 10, { 'c2.xhtml': '' })
    expect(sectionLabelsOf(more, 'a', 10)).toEqual({
      'c1.xhtml': 'One',
      'c2.xhtml': '',
    })
    // The file changed since: read again, the old labels let go
    expect(sectionLabelsOf(more, 'a', 11)).toEqual({})
    expect(
      sectionLabelsOf(
        withSectionLabelsKept(more, 'a', 11, { 'c2.xhtml': 'Two' }),
        'a',
        11,
      ),
    ).toEqual({ 'c2.xhtml': 'Two' })
    expect(sectionLabelsOf(more, 'b', 10)).toEqual({})
  })

  it('keep the books read last only', () => {
    const many = Array.from({ length: KEPT_SECTION_BOOKS + 5 }, (_, index) =>
      String(index),
    ).reduce(
      (kept, book) => withSectionLabelsKept(kept, book, 0, { 'c.xhtml': book }),
      withSectionLabelsKept([], 'first', 0, {}),
    )
    expect(many).toHaveLength(KEPT_SECTION_BOOKS)
    expect(many[0]?.book).toBe(String(KEPT_SECTION_BOOKS + 4))
    expect(many.some((each) => each.book === 'first')).toBe(false)
  })

  it('read as none when missing or not understood', () => {
    expect(decodeKeptSections(null)).toEqual([])
    expect(decodeKeptSections('{"not": "a list"}')).toEqual([])
    expect(decodeKeptSections('not json')).toEqual([])
  })

  it('read again the labels of the first release, whose rule named fewer chapters', () => {
    const store = memoryStore()
    const old = [{ book: 'a', modifiedAt: 0, labels: { 'c.xhtml': '' } }]
    store.write('sections:v1', old)
    expect(loadKeptSections(store)).toEqual([])
    const kept = withSectionLabelsKept([], 'a', 0, {
      'c.xhtml': 'The Garden Gate',
    })
    saveKeptSections(store, kept)
    expect(loadKeptSections(store)).toEqual(kept)
    expect(store.read('sections:v1')).toBeNull()
  })
})
