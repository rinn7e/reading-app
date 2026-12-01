/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { layoutWith } from 'reader-ui/layout/layout'
import { type SearchHit, type SearchRequest } from 'reader-ui/search/search'
import { type Cmd } from 'tea-cup-fp'
import { describe, expect, it } from 'vitest'

import { LAYOUT } from '../src/app'
import { type Article, type Feed, articleIdOf } from '../src/common/type/feed'
import { articleHit, searchEnvOf, searchedArticles } from '../src/search'
import { type Library, type Model, type Msg, dialogOf } from '../src/type'
import { modelWith, update } from '../src/update'
import { urlWriteOf } from '../src/url'

const FEED = 'https://a.example/feed.xml'
const OTHER = 'https://b.example/feed.xml'

const feed = (url: string, title: string): Feed => ({
  url,
  title,
  siteUrl: null,
  addedAt: 0,
  lastFetchedAt: 0,
  error: null,
})

const article = (
  feedUrl: string,
  n: number,
  title: string,
  content: string | undefined,
  summary = '',
): Article => ({
  id: articleIdOf(feedUrl, `g${n}`),
  feedUrl,
  title,
  link: null,
  summary,
  content,
  published: n * 1000,
  fetchedAt: 0,
  read: false,
})

const DATING = article(
  FEED,
  1,
  'Dating Perfect 10s',
  '<p>A long <strong>essay</strong> about Crème brûlée.</p>',
)
const COOKING = article(
  FEED,
  2,
  'Cooking at home',
  '<p>The perfect crème brûlée, and dating its recipe.</p>',
)
const SUMMARY = article(OTHER, 3, 'News', undefined, 'A perfect summary')

const library: Library = {
  feeds: [feed(FEED, 'A'), feed(OTHER, 'B')],
  articles: [DATING, COOKING, SUMMARY],
  readMarks: {},
  feedRemovals: {},
  folders: [],
  folderRemovals: {},
}

const ready: Model = {
  ...modelWith(layoutWith(null, LAYOUT)),
  load: { _tag: 'Ready', library },
}

const request = (
  words: string[],
  field: SearchRequest['field'] = 'both',
  scope: string | null = null,
): SearchRequest => ({ words, field, scope })

const keysOf = (hits: (SearchHit<string> | null)[]) =>
  hits.flatMap((hit) => (hit === null ? [] : [hit.target]))

describe('the articles a search goes through', () => {
  it('are every article, or the articles of one feed, newest first', () => {
    expect(searchedArticles(library, null).map((a) => a.id)).toEqual([
      SUMMARY.id,
      COOKING.id,
      DATING.id,
    ])
    expect(searchedArticles(library, OTHER).map((a) => a.id)).toEqual([
      SUMMARY.id,
    ])
  })
})

describe('an article found', () => {
  const hitsFor = (search: SearchRequest) =>
    keysOf(library.articles.map((each) => articleHit(each, search, 'A'))).sort()

  it('has every word in its title, its content or both together', () => {
    expect(hitsFor(request(['perfect', 'dating']))).toEqual(
      [DATING.id, COOKING.id].sort(),
    )
    expect(hitsFor(request(['perfect', 'dating'], 'title'))).toEqual([
      DATING.id,
    ])
    expect(hitsFor(request(['perfect', 'dating'], 'content'))).toEqual([
      COOKING.id,
    ])
    // Across the title and the content, only in both
    expect(hitsFor(request(['dating', 'essay']))).toEqual([DATING.id])
    expect(hitsFor(request(['dating', 'essay'], 'title'))).toEqual([])
  })

  it('reads the HTML of the content as text, and the summary with none', () => {
    // Words parted by a tag are found, the names of tags are not
    expect(hitsFor(request(['long', 'essay'], 'content'))).toEqual([DATING.id])
    expect(hitsFor(request(['strong'], 'content'))).toEqual([])
    expect(hitsFor(request(['summary'], 'content'))).toEqual([SUMMARY.id])
  })

  it('shows its title and an excerpt with the words marked, and its feed', () => {
    const hit = articleHit(COOKING, request(['creme', 'perfect']), 'A')
    expect(hit?.where).toBe('A')
    expect(hit?.title.filter((s) => s.marked).map((s) => s.text)).toEqual([])
    expect(hit?.excerpt?.filter((s) => s.marked).map((s) => s.text)).toEqual([
      'perfect',
      'crème',
    ])
    // A search of the titles shows no excerpt
    expect(
      articleHit(DATING, request(['perfect'], 'title'), 'A')?.excerpt,
    ).toBe(null)
  })
})

describe('the search of the articles kept here', () => {
  it('goes through them in steps, the results of each as they come', async () => {
    const env = searchEnvOf(library)
    const ids = env.sources(request(['perfect']))
    expect(ids).toEqual([SUMMARY.id, COOKING.id, DATING.id])
    const found = await Promise.all(
      ids.map((id) => env.search(id, request(['perfect']))),
    )
    expect(found.map((each) => each.hits.map((hit) => hit.where))).toEqual([
      ['B'],
      ['A'],
      ['A'],
    ])
    // An article gone since the search started is left out
    expect(await env.search('gone', request(['perfect']))).toEqual({
      hits: [],
      skipped: true,
    })
  })
})

const messagesOf = async (cmd: Cmd<Msg>): Promise<Msg[]> => {
  const sent: Msg[] = []
  cmd.execute((msg) => sent.push(msg))
  await new Promise((done) => setTimeout(done, 0))
  return sent
}

const searchOf = (model: Model) => {
  const dialog = dialogOf(model)
  return dialog?._tag === 'Search' ? dialog.search : null
}

describe('the search dialog', () => {
  const step = (model: Model, msg: Msg) => update(msg, model)[0]
  const open = (model: Model) =>
    step(model, { _tag: 'OpenDialog', dialog: { _tag: 'Search' } })

  it('opens on the feed on screen, or on every feed', () => {
    expect(searchOf(open(ready))?.scope).toBeNull()
    expect(
      searchOf(open({ ...ready, selection: { _tag: 'Feed', url: OTHER } }))
        ?.scope,
    ).toBe(OTHER)
    expect(
      searchOf(open({ ...ready, selection: { _tag: 'Unread' } }))?.scope,
    ).toBeNull()
  })

  it('searches once the typing pauses, and shows the results', async () => {
    const typed = step(open(ready), {
      _tag: 'Search',
      msg: { _tag: 'QueryChanged', query: 'perfect dating' },
    })
    const seq = searchOf(typed)?.seq ?? -1
    const [searching, cmd] = update(
      { _tag: 'Search', msg: { _tag: 'Due', seq } },
      typed,
    )
    expect(searchOf(searching)?.run._tag).toBe('Searching')
    const done = (await messagesOf(cmd)).reduce(step, searching)
    const run = searchOf(done)?.run
    expect(run?._tag).toBe('Done')
    expect(run?._tag === 'Done' && run.hits.map((hit) => hit.target)).toEqual([
      COOKING.id,
      DATING.id,
    ])
  })

  it('opens the article of a result picked, with the words marked, and closes', () => {
    const searching = step(
      open({ ...ready, selection: { _tag: 'Feed', url: OTHER } }),
      {
        _tag: 'Search',
        msg: { _tag: 'QueryChanged', query: 'Crème' },
      },
    )
    const hit: SearchHit<string> = {
      key: COOKING.id,
      title: [],
      where: 'A',
      excerpt: null,
      target: COOKING.id,
    }
    const msg: Msg = { _tag: 'Search', msg: { _tag: 'Pick', hit } }
    const picked = step(searching, msg)
    expect(dialogOf(picked)).toBeNull()
    expect(picked.selectedArticle).toEqual({
      id: COOKING.id,
      copied: false,
      marks: ['creme'],
    })
    // Not among the articles of the feed on screen: its own feed shows
    expect(picked.selection).toEqual({ _tag: 'Feed', url: FEED })
    // Read, as an article opened from the list
    expect(
      picked.load._tag === 'Ready' &&
        picked.load.library.articles.find((a) => a.id === COOKING.id)?.read,
    ).toBe(true)
    // A move: back returns to where the search was opened
    expect(urlWriteOf(msg, searching, picked)?._tag).toBe('PushUrl')
  })

  it('marks the words the results were found with, when picked during the pause after typing', async () => {
    const typed = step(open(ready), {
      _tag: 'Search',
      msg: { _tag: 'QueryChanged', query: 'perfect' },
    })
    const [searching, cmd] = update(
      { _tag: 'Search', msg: { _tag: 'Due', seq: searchOf(typed)?.seq ?? -1 } },
      typed,
    )
    const done = (await messagesOf(cmd)).reduce(step, searching)
    // More words typed: the results of "perfect" still show
    const waiting = step(done, {
      _tag: 'Search',
      msg: { _tag: 'QueryChanged', query: 'perfect cake' },
    })
    const first = searchOf(waiting)?.run
    const hit = first?._tag === 'Waiting' ? first.hits[0] : undefined
    expect(hit).toBeDefined()
    const picked = step(waiting, {
      _tag: 'Search',
      msg: { _tag: 'Pick', hit: hit! },
    })
    expect(picked.selectedArticle?.marks).toEqual(['perfect'])
  })

  it('keeps the articles on screen when they hold the result', () => {
    const searching = open(ready)
    const hit: SearchHit<string> = {
      key: SUMMARY.id,
      title: [],
      where: 'B',
      excerpt: null,
      target: SUMMARY.id,
    }
    const picked = step(searching, {
      _tag: 'Search',
      msg: { _tag: 'Pick', hit },
    })
    expect(picked.selection).toEqual({ _tag: 'All' })
    expect(picked.selectedArticle?.id).toBe(SUMMARY.id)
  })

  it('leaves the marks of a search when the article is opened from the list', () => {
    const marked: Model = {
      ...ready,
      selectedArticle: { id: COOKING.id, copied: false, marks: ['creme'] },
    }
    expect(
      step(marked, { _tag: 'SelectArticle', id: DATING.id }).selectedArticle
        ?.marks,
    ).toEqual([])
  })
})
