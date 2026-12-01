/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { layoutWith, phonePanelOf } from 'reader-ui/layout/layout'
import { describe, expect, it } from 'vitest'

import { LAYOUT } from '../src/app'
import { type Feed } from '../src/common/type/feed'
import { type Model } from '../src/type'
import { modelWith, showPlace, update } from '../src/update'
import { decodeAppUrl, encodeAppUrl, urlWriteOf } from '../src/url'

const FEED = 'https://example.com/feed?x=1&y=2'

const feed: Feed = {
  url: FEED,
  title: 'A',
  siteUrl: null,
  addedAt: 0,
  lastFetchedAt: 0,
  error: null,
}

const ready: Model = {
  ...modelWith(layoutWith(null, LAYOUT)),
  load: {
    _tag: 'Ready',
    library: {
      feeds: [feed],
      articles: [
        {
          id: `${FEED}\ng1`,
          feedUrl: FEED,
          title: 'One',
          link: null,
          summary: '',
          published: 1,
          fetchedAt: 0,
          read: false,
        },
      ],
      readMarks: {},
      feedRemovals: {},
      folders: [],
      folderRemovals: {},
    },
  },
}

describe('the URL of a place', () => {
  it('spells each place in the query string, and reads it back', () => {
    const places = [
      { selection: { _tag: 'All' as const }, article: null },
      { selection: { _tag: 'Unread' as const }, article: null },
      {
        selection: { _tag: 'Feed' as const, url: FEED },
        article: `${FEED}\ng1`,
      },
      { selection: { _tag: 'Folder' as const, id: 'f-news' }, article: null },
      {
        selection: { _tag: 'Folder' as const, id: 'f-news' },
        article: `${FEED}\ng1`,
      },
    ]
    expect(places.map(encodeAppUrl)[0]).toBe('')
    expect(places.map(encodeAppUrl)[1]).toBe('?unread')
    expect(places.map(encodeAppUrl)[3]).toBe('?folder=f-news')
    for (const place of places) {
      expect(decodeAppUrl(encodeAppUrl(place))).toEqual(place)
    }
    expect(decodeAppUrl('?nonsense=1')).toEqual({
      selection: { _tag: 'All' },
      article: null,
    })
  })

  it('pushes an entry for a move of the user, and corrects one otherwise', () => {
    const select = {
      _tag: 'Select' as const,
      selection: { _tag: 'Unread' as const },
    }
    const after = update(select, ready)[0]
    expect(urlWriteOf(select, ready, after)).toEqual({
      _tag: 'PushUrl',
      search: '?unread',
    })
    const removed = { _tag: 'RemoveFeed' as const, url: FEED }
    const inFeed: Model = { ...ready, selection: { _tag: 'Feed', url: FEED } }
    expect(urlWriteOf(removed, inFeed, update(removed, inFeed)[0])).toEqual({
      _tag: 'ReplaceUrl',
      search: '',
    })
    // Nothing moved: nothing written
    expect(urlWriteOf({ _tag: 'NoOp' }, ready, ready)).toBeNull()
  })

  it('follows the back of the browser, correcting a place that is gone', () => {
    const back = {
      _tag: 'UrlChanged' as const,
      appUrl: {
        selection: { _tag: 'Feed' as const, url: 'https://gone.example' },
        article: null,
      },
    }
    const after = update(back, ready)[0]
    expect(after.selection).toEqual({ _tag: 'All' })
    expect(urlWriteOf(back, ready, after)).toEqual({
      _tag: 'ReplaceUrl',
      search: '',
    })
  })

  it('opens an article on a phone in the reader, and goes back to the list', () => {
    const open = showPlace(ready, {
      selection: { _tag: 'Feed', url: FEED },
      article: `${FEED}\ng1`,
    })
    expect(phonePanelOf(open.layout, LAYOUT)).toBe('content')
    expect(
      phonePanelOf(
        showPlace(open, {
          selection: { _tag: 'Feed', url: FEED },
          article: null,
        }).layout,
        LAYOUT,
      ),
    ).toBe('articles')
  })
})
