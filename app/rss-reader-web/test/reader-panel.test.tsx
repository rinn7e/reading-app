/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { layoutWith } from 'reader-ui/layout/layout'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { LAYOUT } from '../src/app'
import { type Article, articleIdOf } from '../src/common/type/feed'
import { ReaderPanelMemo, readerPanelProps } from '../src/panel/reader'
import { type Model } from '../src/type'
import { modelWith } from '../src/update'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const FEED = 'https://a.example/feed.xml'

// An article whose feed gives a summary alone, no content
const SUMMARY_ONLY: Article = {
  id: articleIdOf(FEED, 'g1'),
  feedUrl: FEED,
  title: 'A note',
  link: null,
  summary: 'Use <b> for a perfect bold',
  published: 1000,
  fetchedAt: 0,
  read: false,
}

const opened = (marks: string[]): Model => ({
  ...modelWith(layoutWith(null, LAYOUT)),
  load: {
    _tag: 'Ready',
    library: {
      feeds: [
        {
          url: FEED,
          title: 'A',
          siteUrl: null,
          addedAt: 0,
          lastFetchedAt: 0,
          error: null,
        },
      ],
      articles: [SUMMARY_ONLY],
      readMarks: {},
      feedRemovals: {},
      folders: [],
      folderRemovals: {},
    },
  },
  selectedArticle: { id: SUMMARY_ONLY.id, copied: false, marks },
})

let container: HTMLElement | null = null

afterEach(() => {
  container?.remove()
  container = null
  vi.unstubAllGlobals()
})

const render = (model: Model) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const element = document.createElement('div')
  document.body.append(element)
  container = element
  act(() =>
    createRoot(element).render(
      <ReaderPanelMemo
        {...readerPanelProps(model, { draggable: false }, () => undefined)}
      />,
    ),
  )
  return element
}

describe('an article whose feed gives a summary alone', () => {
  it('shows the summary as its text, whatever it holds', () => {
    const element = render(opened([]))
    const text = element.querySelector('.article-content')
    expect(text?.textContent).toBe('Use <b> for a perfect bold')
    expect(text?.querySelector('b')).toBeNull()
  })

  it('takes the marks of the search it was opened from', () => {
    const highlights = new Map<string, { ranges: Range[] }>()
    vi.stubGlobal('CSS', { highlights })
    vi.stubGlobal(
      'Highlight',
      class {
        ranges: Range[]
        constructor(...ranges: Range[]) {
          this.ranges = ranges
        }
      },
    )
    // jsdom lays nothing out: the jump to the word measures it all as 0
    Range.prototype.getBoundingClientRect = () => new DOMRect()
    try {
      render(opened(['perfect']))
    } finally {
      Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
    }
    expect(
      highlights.get('search-match')?.ranges.map((range) => range.toString()),
    ).toEqual(['perfect'])
  })
})
