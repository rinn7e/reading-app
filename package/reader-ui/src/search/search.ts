/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import * as EqClass from 'fp-ts/Eq'
import * as A from 'fp-ts/ReadonlyArray'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { Cmd, Task, Time } from 'tea-cup-fp'

import { type Segment, SegmentEq, queryWords } from './match'

// The search of an app, a child TEA component kept in the root model of the
// app for the life of the page, so its dialog opens again as it was left
// (`reopenSearch`): what is typed, where it searches (everything, or one
// source: a feed, a book) and in what (the title, the content or both), and
// the results as they come. The app gives the search itself
// (`SearchEnv`): a step searches some of the sources and says where the
// next one starts, so a long search goes on in steps and the page stays
// responsive between them, and a search asked after it drops the answers
// of the one before (`seq`)

export type SearchField = 'both' | 'title' | 'content'

export const SEARCH_FIELDS: { field: SearchField; label: string }[] = [
  { field: 'both', label: 'Title and content' },
  { field: 'title', label: 'Title' },
  { field: 'content', label: 'Content' },
]

// A result: its title and an excerpt with the words found marked, where it
// is (the feed, or the book and its chapter), and what picking it opens
export interface SearchHit<T> {
  // Unique among the results
  key: string
  title: Segment[]
  where: string
  // None when only the title matched
  excerpt: Segment[] | null
  target: T
}

export const getSearchHitEq = <T>(
  targetEq: EqClass.Eq<T>,
): EqClass.Eq<SearchHit<T>> =>
  EqClass.struct<SearchHit<T>>({
    key: S.Eq,
    title: A.getEq(SegmentEq),
    where: S.Eq,
    excerpt: NullableEq(A.getEq(SegmentEq)),
    target: targetEq,
  })

// What one search looks for
export interface SearchRequest {
  // Folded, each once (`queryWords`)
  words: string[]
  // A source (a feed, a book) by its id, none for everything
  scope: string | null
  field: SearchField
}

export const SearchRequestEq: EqClass.Eq<SearchRequest> =
  EqClass.struct<SearchRequest>({
    words: A.getEq(S.Eq),
    scope: NullableEq(S.Eq),
    field: S.Eq,
  })

// What a step of the search found: its results, how many sources are
// searched now, how many were left out (a book of Google Drive not
// downloaded here), and where the next step starts, none at the end
export interface SearchBatch<T> {
  hits: SearchHit<T>[]
  searched: number
  skipped: number
  next: number | null
}

// The search as the user sees it: nothing typed, a pause after typing (the
// results of the search before stay, with the request they were found
// with), on its way, or done. A search owns what it goes through: the
// sources, by their id, taken once when it starts (`sources` of
// `SearchEnv`), so a library that changes meanwhile (a feed read again, a
// scan) never shifts the steps that are left
export type SearchRun<T> =
  | { _tag: 'Idle' }
  | { _tag: 'Waiting'; request: SearchRequest; hits: SearchHit<T>[] }
  | {
      _tag: 'Searching'
      request: SearchRequest
      sources: string[]
      hits: SearchHit<T>[]
      searched: number
      skipped: number
    }
  | {
      _tag: 'Done'
      request: SearchRequest
      hits: SearchHit<T>[]
      total: number
      skipped: number
    }

export interface SearchModel<T> {
  query: string
  scope: string | null
  field: SearchField
  // Counts the searches asked, so only the answers of the last one count
  seq: number
  run: SearchRun<T>
  // The result picked last, by its key, marked in the list; none once a
  // new search starts
  picked: string | null
  // How far down the list of results was scrolled, in pixels, taken when
  // the dialog opens again
  scroll: number
}

// A search opens on a source, or on everything
export const initSearch = <T>(scope: string | null): SearchModel<T> => ({
  query: '',
  scope,
  field: 'both',
  seq: 0,
  run: { _tag: 'Idle' },
  picked: null,
  scroll: 0,
})

// So many results are shown at most: a search that finds more stops there
export const MAX_HITS = 200

// The pause after a key typed before the search starts, so typing a word
// searches once
export const SEARCH_DELAY_MS = 250

export const hitsOf = <T>(run: SearchRun<T>): SearchHit<T>[] =>
  run._tag === 'Idle' ? [] : run.hits

// The words the results shown were found with, which a result picked marks:
// during the pause after typing, the results are still those of the words
// before
export const foundWordsOf = <T>(run: SearchRun<T>): string[] =>
  run._tag === 'Idle' ? [] : run.request.words

export const requestOf = <T>(model: SearchModel<T>): SearchRequest => ({
  words: queryWords(model.query),
  scope: model.scope,
  field: model.field,
})

export type SearchMsg<T> =
  | { _tag: 'QueryChanged'; query: string }
  | { _tag: 'ScopeChanged'; scope: string | null }
  | { _tag: 'FieldChanged'; field: SearchField }
  // The pause after typing is over
  | { _tag: 'Due'; seq: number }
  // A step, with the search and the place it was asked for: taken only by
  // that search at that place, also while its dialog is closed, so a
  // search goes on behind it
  | {
      _tag: 'Found'
      seq: number
      request: SearchRequest
      from: number
      batch: SearchBatch<T>
    }
  // A result picked: the app opens it (`update` of each app looks at the
  // message too); the search marks it as the one picked last
  | { _tag: 'Pick'; hit: SearchHit<T> }
  // The list of results scrolled, once it stops, with the request its
  // results were found with: taken only while they are still the ones shown
  | { _tag: 'Scrolled'; top: number; request: SearchRequest }

// What an app gives the search: the sources a request goes through, by
// their id, in the order of the results, and one source searched. A source
// gone meanwhile, or one that cannot be read, is left out (`skipped`); a
// step goes through at most `per` sources, or about `budgetMs`
export interface SearchEnv<T> {
  sources: (request: SearchRequest) => string[]
  search: (source: string, request: SearchRequest) => Promise<SourceFound<T>>
  per: number
  budgetMs: number
  // The turn of the event loop before each step, a stand-in in the tests
  turn?: () => Promise<void>
}

const stepCmd = <T>(
  env: SearchEnv<T>,
  seq: number,
  request: SearchRequest,
  sources: string[],
  from: number,
): Cmd<SearchMsg<T>> =>
  Task.attempt(
    Task.fromPromise(() =>
      stepOver(sources, from, (source) => env.search(source, request), env),
    ),
    (result): SearchMsg<T> => ({
      _tag: 'Found',
      seq,
      request,
      from,
      // `stepOver` catches the failure of a source: a step never fails
      batch: result.match(
        (batch) => batch,
        (): SearchBatch<T> => ({
          hits: [],
          searched: sources.length,
          skipped: 0,
          next: null,
        }),
      ),
    }),
  )

// A new search, now: the results of the one before go
const start = <T>(
  model: SearchModel<T>,
  env: SearchEnv<T>,
): [SearchModel<T>, Cmd<SearchMsg<T>>] => {
  const seq = model.seq + 1
  const request = requestOf(model)
  const fresh = { ...model, seq, picked: null, scroll: 0 }
  if (request.words.length === 0) {
    return [{ ...fresh, run: { _tag: 'Idle' } }, Cmd.none()]
  }
  const sources = env.sources(request)
  return [
    {
      ...fresh,
      run: {
        _tag: 'Searching',
        request,
        sources,
        hits: [],
        searched: 0,
        skipped: 0,
      },
    },
    stepCmd(env, seq, request, sources, 0),
  ]
}

const found = <T>(
  model: SearchModel<T>,
  msg: Extract<SearchMsg<T>, { _tag: 'Found' }>,
  env: SearchEnv<T>,
): [SearchModel<T>, Cmd<SearchMsg<T>>] => {
  const run = model.run
  if (
    run._tag !== 'Searching' ||
    msg.seq !== model.seq ||
    msg.from !== run.searched ||
    !SearchRequestEq.equals(msg.request, run.request)
  ) {
    return [model, Cmd.none()]
  }
  const { batch } = msg
  const hits = [...run.hits, ...batch.hits].slice(0, MAX_HITS)
  const skipped = run.skipped + batch.skipped
  return batch.next === null || hits.length >= MAX_HITS
    ? [
        {
          ...model,
          run: {
            _tag: 'Done',
            request: run.request,
            hits,
            total: run.sources.length,
            skipped,
          },
        },
        Cmd.none(),
      ]
    : [
        { ...model, run: { ...run, hits, searched: batch.searched, skipped } },
        stepCmd(env, model.seq, run.request, run.sources, batch.next),
      ]
}

export const searchUpdate = <T>(
  msg: SearchMsg<T>,
  model: SearchModel<T>,
  env: SearchEnv<T>,
): [SearchModel<T>, Cmd<SearchMsg<T>>] => {
  switch (msg._tag) {
    case 'QueryChanged': {
      const typed = { ...model, query: msg.query, seq: model.seq + 1 }
      const run = model.run
      return queryWords(msg.query).length === 0
        ? [
            { ...typed, run: { _tag: 'Idle' }, picked: null, scroll: 0 },
            Cmd.none(),
          ]
        : [
            {
              ...typed,
              run:
                run._tag === 'Idle'
                  ? { _tag: 'Waiting', request: requestOf(typed), hits: [] }
                  : { _tag: 'Waiting', request: run.request, hits: run.hits },
            },
            Task.perform(Time.in(SEARCH_DELAY_MS), (): SearchMsg<T> => ({
              _tag: 'Due',
              seq: typed.seq,
            })),
          ]
    }
    case 'ScopeChanged':
      return start({ ...model, scope: msg.scope }, env)
    case 'FieldChanged':
      return start({ ...model, field: msg.field }, env)
    case 'Due':
      return msg.seq === model.seq && model.run._tag === 'Waiting'
        ? start(model, env)
        : [model, Cmd.none()]
    case 'Found':
      return found(model, msg, env)
    case 'Pick':
      return [{ ...model, picked: msg.hit.key }, Cmd.none()]
    case 'Scrolled':
      return model.run._tag !== 'Idle' &&
        SearchRequestEq.equals(msg.request, model.run.request)
        ? [{ ...model, scroll: msg.top }, Cmd.none()]
        : [model, Cmd.none()]
  }
}

// What is still here, for a search that opens again: a source by its id,
// and the target of a result
export interface SearchHere<T> {
  isSource: (id: string) => boolean
  isFound: (target: T) => boolean
}

// The search as its dialog opens: the one kept, as it was left, with no new
// search. A search with no words opens on the source on screen (`here`),
// keeping its field; a scope whose source is gone (a book or feed removed
// meanwhile) falls back to everything, and results whose target is gone
// are searched again, so no result shown leads nowhere
export const reopenSearch = <T>(
  kept: SearchModel<T>,
  here: string | null,
  still: SearchHere<T>,
  env: SearchEnv<T>,
): [SearchModel<T>, Cmd<SearchMsg<T>>] => {
  if (queryWords(kept.query).length === 0) {
    return [{ ...kept, scope: here }, Cmd.none()]
  }
  if (kept.scope !== null && !still.isSource(kept.scope)) {
    return searchUpdate({ _tag: 'ScopeChanged', scope: null }, kept, env)
  }
  return hitsOf(kept.run).every((hit) => still.isFound(hit.target))
    ? [kept, Cmd.none()]
    : start(kept, env)
}

const SearchRunEq = <T>(
  hitEq: EqClass.Eq<SearchHit<T>>,
): EqClass.Eq<SearchRun<T>> => {
  const hitsEq = A.getEq(hitEq)
  const sourcesEq = A.getEq(S.Eq)
  return EqClass.fromEquals((x, y) => {
    switch (x._tag) {
      case 'Idle':
        return y._tag === 'Idle'
      case 'Waiting':
        return (
          y._tag === 'Waiting' &&
          SearchRequestEq.equals(x.request, y.request) &&
          hitsEq.equals(x.hits, y.hits)
        )
      case 'Searching':
        return (
          y._tag === 'Searching' &&
          SearchRequestEq.equals(x.request, y.request) &&
          sourcesEq.equals(x.sources, y.sources) &&
          hitsEq.equals(x.hits, y.hits) &&
          x.searched === y.searched &&
          x.skipped === y.skipped
        )
      case 'Done':
        return (
          y._tag === 'Done' &&
          SearchRequestEq.equals(x.request, y.request) &&
          hitsEq.equals(x.hits, y.hits) &&
          x.total === y.total &&
          x.skipped === y.skipped
        )
    }
  })
}

export const getSearchModelEq = <T>(
  targetEq: EqClass.Eq<T>,
): EqClass.Eq<SearchModel<T>> =>
  EqClass.struct<SearchModel<T>>({
    query: S.Eq,
    scope: NullableEq(S.Eq),
    field: S.Eq,
    seq: N.Eq,
    run: SearchRunEq(getSearchHitEq(targetEq)),
    picked: NullableEq(S.Eq),
    scroll: N.Eq,
  })

// --- The steps of an app: the sources one after the other

// A turn of the event loop, so the page draws the results so far and takes
// a key typed before the next step
const nextTurn = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })

// What one source gave: its results, and whether part of it was left out
// (the text of a book of Google Drive not downloaded here, found by its
// title alone)
export interface SourceFound<T> {
  hits: SearchHit<T>[]
  skipped: boolean
}

// One step over a list of sources, each searched by `search` (a source
// that throws is left out and counted as skipped), at most `per` sources
// or until `budgetMs` is spent, whichever comes first, so the first results
// come soon and the page gets a turn between steps
export const stepOver = async <Source, T>(
  sources: Source[],
  from: number,
  search: (source: Source) => Promise<SourceFound<T>>,
  options: {
    per: number
    budgetMs: number
    now?: () => number
    turn?: () => Promise<void>
  },
): Promise<SearchBatch<T>> => {
  await (options.turn ?? nextTurn)()
  const now = options.now ?? (() => performance.now())
  const began = now()
  const hits: SearchHit<T>[] = []
  let skipped = 0
  let at = from
  while (
    at < sources.length &&
    at - from < options.per &&
    (at === from || now() - began < options.budgetMs)
  ) {
    const source = sources[at]
    at += 1
    if (source === undefined) {
      continue
    }
    const found = await search(source).catch((): SourceFound<T> => ({
      hits: [],
      skipped: true,
    }))
    hits.push(...found.hits)
    if (found.skipped) {
      skipped += 1
    }
  }
  return {
    hits,
    searched: at,
    skipped,
    next: at < sources.length ? at : null,
  }
}
