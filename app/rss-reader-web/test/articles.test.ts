/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { layoutWith } from 'reader-ui/layout/layout'
import { describe, expect, it } from 'vitest'

import { LAYOUT } from '../src/app'
import { type Article, type Feed, articleIdOf } from '../src/common/type/feed'
import {
  articlesPanelProps,
  iconOf,
  letterOf,
  shownSummary,
} from '../src/panel/articles'
import { type Model } from '../src/type'
import { modelWith, update } from '../src/update'

const FEED = 'https://a.example/feed.xml'

const feed: Feed = {
  url: FEED,
  title: 'A',
  siteUrl: 'https://www.a.example/blog/',
  addedAt: 0,
  lastFetchedAt: 0,
  error: null,
}

const article = (title: string, summary: string): Article => ({
  id: articleIdOf(FEED, title),
  feedUrl: FEED,
  title,
  link: null,
  summary,
  published: 1000,
  fetchedAt: 0,
  read: false,
})

const ready: Model = {
  ...modelWith(layoutWith(null, LAYOUT)),
  load: {
    _tag: 'Ready',
    library: {
      feeds: [feed],
      articles: [article('One', 'The first')],
      readMarks: {},
      feedRemovals: {},
      folders: [],
      folderRemovals: {},
    },
  },
}

const itemsOf = (model: Model) =>
  articlesPanelProps(
    model,
    { title: 'Articles', draggable: false },
    () => undefined,
  ).items

describe('the summary of an article in its row', () => {
  it('is shown when it says more than the title', () => {
    expect(
      shownSummary(article('A new release', 'It adds folders to the feeds.')),
    ).toBe('It adds folders to the feeds.')
  })

  it('is shown when it starts with the title and adds more', () => {
    expect(
      shownSummary(article('A reader', 'A reader for feeds, with folders.')),
    ).toBe('A reader for feeds, with folders.')
  })

  it('tells apart words that differ only in their vowel signs', () => {
    expect(shownSummary(article('हिंदी समाचार', 'हां'))).toBe('हां')
    expect(shownSummary(article('ការអាន', 'កើរ'))).toBe('កើរ')
  })

  it('is left out when empty or blank', () => {
    expect(shownSummary(article('One', ''))).toBeNull()
    expect(shownSummary(article('One', '  \n '))).toBeNull()
  })

  it('is left out when it only repeats the title, whole or cut off', () => {
    expect(
      shownSummary(article('Show HN: A reader', 'Show HN: A reader')),
    ).toBeNull()
    expect(shownSummary(article('A reader', 'a reader.'))).toBeNull()
    expect(
      shownSummary(article('A long title that goes on', 'A long title th…')),
    ).toBeNull()
  })

  it('is left out when it is a bare link label or address', () => {
    expect(shownSummary(article('One', 'Comments'))).toBeNull()
    expect(shownSummary(article('One', 'Read more »'))).toBeNull()
    expect(shownSummary(article('One', '12 comments'))).toBeNull()
    expect(shownSummary(article('One', 'https://a.example/1'))).toBeNull()
  })

  it('reaches the row as the item', () => {
    expect(itemsOf(ready)[0]?.summary).toBe('The first')
  })
})

describe('the letter of a feed with no favicon', () => {
  it('is the first letter or digit of its name, with its marks', () => {
    expect(letterOf('Julia Evans')).toBe('J')
    expect(letterOf('[Blog] News')).toBe('B')
    expect(letterOf('  9to5Mac')).toBe('9')
    expect(letterOf('កើត')).toBe('កើ')
    expect(letterOf('हिंदी')).toBe('हिं')
    expect(letterOf('ក្រុម')).toBe('ក្រុ')
    expect(letterOf('क्षमा')).toBe('क्ष')
    expect(letterOf('***')).toBe('')
    expect(letterOf(null)).toBe('')
  })

  it('is the first letter or digit with its marks where the browser cannot segment', () => {
    expect(letterOf('[Blog] News', null)).toBe('B')
    expect(letterOf('हिंदी', null)).toBe('हिं')
    expect(letterOf('***', null)).toBe('')
  })
})

describe('the icon of the source of an article', () => {
  it('is the favicon at the root of the site of the feed', () => {
    expect(iconOf(feed, false)).toBe('https://www.a.example/favicon.ico')
    expect(iconOf({ ...feed, siteUrl: null }, false)).toBe(
      'https://a.example/favicon.ico',
    )
  })

  it('is none for an address that does not parse or is not http or https', () => {
    for (const siteUrl of [
      'not a url',
      'javascript:alert(1)',
      'data:image/png;base64,AA',
      'ftp://a.example/',
    ]) {
      expect(iconOf({ ...feed, siteUrl }, true)).toBeNull()
    }
  })

  it('is none for a site of the device or its network, on a published page', () => {
    const local = { ...feed, siteUrl: 'http://192.168.1.2/' }
    expect(iconOf(local, false)).toBeNull()
    expect(iconOf(local, true)).toBe('http://192.168.1.2/favicon.ico')
  })

  it('falls back to the letter once it failed, for every article of its site', () => {
    const icon = 'https://www.a.example/favicon.ico'
    expect(itemsOf(ready)[0]?.icon).toBe(icon)
    const [failed] = update({ _tag: 'IconFailed', icon }, ready)
    expect(itemsOf(failed)[0]?.icon).toBeNull()
    // Failing again changes nothing, so nothing redraws
    expect(update({ _tag: 'IconFailed', icon }, failed)[0]).toBe(failed)
  })
})
