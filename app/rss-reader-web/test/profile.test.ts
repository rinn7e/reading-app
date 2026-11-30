/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { toOpml } from '../src/common/feed/opml'
import {
  NAME_MAX_LENGTH,
  PICTURE_SIZE,
  decodeProfile,
  exportFileName,
  pageTitle,
  pictureOf,
  profileUpdate,
  randomName,
} from '../src/profile/profile'

describe('the picture of a profile', () => {
  it('is the same for the same seed', () => {
    expect(pictureOf(42)).toEqual(pictureOf(42))
  })

  it('differs from one seed to another', () => {
    expect(pictureOf(1)).not.toEqual(pictureOf(2))
  })

  it('is a square grid whose right half mirrors the left', () => {
    const { cells } = pictureOf(7)
    expect(cells).toHaveLength(PICTURE_SIZE)
    for (const row of cells) {
      expect(row).toHaveLength(PICTURE_SIZE)
      expect(row).toEqual([...row].reverse())
    }
  })
})

describe('the name of a profile', () => {
  it('is two words when made at random', () => {
    expect(randomName()).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
  })

  it('names the page and the exported file', () => {
    const work = { name: 'Work News', seed: 1, introduced: true }
    expect(pageTitle(work)).toBe('Work News - RSS Reader')
    expect(exportFileName(work)).toBe('work-news-feeds.opml')
  })

  it('falls back to the name of the app when empty', () => {
    const empty = { name: '  ', seed: 1, introduced: true }
    expect(pageTitle(empty)).toBe('RSS Reader')
    expect(exportFileName(empty)).toBe('rss-reader-feeds.opml')
  })

  it('is cut to its longest length', () => {
    const [next] = profileUpdate(
      { _tag: 'SetName', name: 'x'.repeat(NAME_MAX_LENGTH + 10) },
      { name: '', seed: 1, introduced: true },
    )
    expect(next.name).toHaveLength(NAME_MAX_LENGTH)
  })

  it('titles the exported OPML file', () => {
    expect(toOpml([], 'Work & play feeds')).toContain(
      '<title>Work &amp; play feeds</title>',
    )
  })
})

describe('the kept profile', () => {
  it('reads back what was kept', () => {
    expect(
      decodeProfile('{"name":"Quiet Owl","seed":3,"introduced":true}'),
    ).toEqual({ name: 'Quiet Owl', seed: 3, introduced: true })
  })

  it('reads one kept before the settings were tracked as not opened yet', () => {
    expect(decodeProfile('{"name":"Quiet Owl","seed":3}')).toEqual({
      name: 'Quiet Owl',
      seed: 3,
      introduced: false,
    })
  })

  it('is introduced once the settings open, and stays so', () => {
    const fresh = { name: 'Quiet Owl', seed: 3, introduced: false }
    const [opened] = profileUpdate({ _tag: 'SettingsOpened' }, fresh)
    expect(opened.introduced).toBe(true)
    const [again] = profileUpdate({ _tag: 'SettingsOpened' }, opened)
    expect(again).toBe(opened)
  })

  it('is none when missing or broken, so a new one is made', () => {
    expect(decodeProfile(null)).toBeNull()
    expect(decodeProfile('{"name":3}')).toBeNull()
    expect(decodeProfile('not json')).toBeNull()
  })
})
