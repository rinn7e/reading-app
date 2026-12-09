/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { IconSearch } from '@tabler/icons-react'
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import * as S from 'fp-ts/string'
import { useLayoutEffect, useRef } from 'react'
import { type Dispatcher } from 'tea-cup-fp'

import { type DialogParts } from '../layout/view'
import { SCROLLBAR_SMALL } from '../style'
import { TooltipTrigger, tip } from '../tooltip/view'
import { type Segment } from './match'
import {
  MAX_HITS,
  SEARCH_FIELDS,
  type SearchHit,
  type SearchModel,
  type SearchMsg,
  type SearchRequest,
  type SearchRun,
  hitsOf,
} from './search'

// The search dialog of an app: the words to find, where (everything or one
// source) and in what, a line on how far it is, and the results. Each app
// draws it in its dialog, a dialog on a desktop and a sheet on a phone
// (`dialogOnView`), with its sources and its words

// A source the search can be narrowed to: a feed, a book
export interface SearchSource {
  id: string
  name: string
}

export const SearchSourceEq: EqClass.Eq<SearchSource> =
  EqClass.struct<SearchSource>({ id: S.Eq, name: S.Eq })

// The words of an app: everything it searches, and what a source is
// (`3 of 10 books`), and what a source left out is
export interface SearchTexts {
  everything: string
  sourceOne: string
  sourceMany: string
  skippedOne: string
  skippedMany: string
}

export const SearchTextsEq: EqClass.Eq<SearchTexts> =
  EqClass.struct<SearchTexts>({
    everything: S.Eq,
    sourceOne: S.Eq,
    sourceMany: S.Eq,
    skippedOne: S.Eq,
    skippedMany: S.Eq,
  })

const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`

// How far the search is, in one line
export const searchStatusText = <T,>(
  run: SearchRun<T>,
  texts: SearchTexts,
): string => {
  const skipped = (n: number) =>
    n === 0 ? '' : ` (${count(n, texts.skippedOne, texts.skippedMany)})`
  switch (run._tag) {
    case 'Idle':
      return 'Type the words to find: every one must be in what is found.'
    case 'Waiting':
      return 'Searching…'
    case 'Searching':
      return `Searching: ${run.searched.toLocaleString()} of ${count(run.sources.length, texts.sourceOne, texts.sourceMany)}${skipped(run.skipped)}`
    case 'Done':
      // Stopped at the most results it shows: not every source was searched
      return run.hits.length >= MAX_HITS
        ? `The first ${MAX_HITS} results`
        : `${run.hits.length === 0 ? 'No results' : count(run.hits.length, 'result', 'results')} in ${count(run.total, texts.sourceOne, texts.sourceMany)}${skipped(run.skipped)}`
  }
}

const segmentsView = (segments: Segment[]) =>
  segments.map((segment, index) =>
    segment.marked ? (
      <mark key={index} className='search-mark'>
        {segment.text}
      </mark>
    ) : (
      <span key={index}>{segment.text}</span>
    ),
  )

// Up and down move between the field and the results, as in a menu: the
// focus moves, the model has no part in it
const moveFocus = (event: React.KeyboardEvent<HTMLElement>) => {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
    return
  }
  const stops = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>('[data-search-stop]'),
  )
  const at = stops.findIndex((stop) => stop === document.activeElement)
  if (at < 0) {
    return
  }
  const next = stops[event.key === 'ArrowDown' ? at + 1 : at - 1]
  if (next !== undefined) {
    event.preventDefault()
    next.focus()
  }
}

const hitView = <T,>(
  hit: SearchHit<T>,
  picked: boolean,
  onPick: () => void,
) => (
  <li key={hit.key}>
    <button
      type='button'
      data-search-stop=''
      aria-current={picked ? 'true' : undefined}
      onClick={onPick}
      className={clsx(
        'hover:bg-theme-hover focus-visible:bg-theme-hover flex w-full flex-col gap-0.5 rounded-md border px-2 py-1.5 text-left',
        picked ? 'border-theme-line bg-theme-hover' : 'border-transparent',
      )}
    >
      <span className='text-sm font-semibold'>{segmentsView(hit.title)}</span>
      <span className='text-theme-text-muted flex min-w-0 justify-between gap-2 text-xs'>
        <span className='truncate'>{hit.where}</span>
        {picked && <span className='shrink-0'>Opened last</span>}
      </span>
      {hit.excerpt !== null && (
        <span className='text-sm'>{segmentsView(hit.excerpt)}</span>
      )}
    </button>
  </li>
)

// The pause after the list stops scrolling before it says how far down it
// is, so a scroll is one message
const SCROLL_SETTLE_MS = 150

// The list of results, which scrolls inside the dialog under the field, so
// the dialog opens again at the place of the list it was left at
const ResultsList = <T,>({
  search,
  dispatch,
}: {
  search: SearchModel<T>
  dispatch: Dispatcher<SearchMsg<T>>
}) => {
  const list = useRef<HTMLUListElement | null>(null)
  // The scroll not told yet, and its timer, told at once when the dialog
  // goes
  const pending = useRef<{
    top: number
    request: SearchRequest
    timer: number
  } | null>(null)
  const told = useRef(dispatch)
  told.current = dispatch
  // Where it was left, once, as the dialog opens
  const opened = useRef(search.scroll)
  useLayoutEffect(() => {
    if (list.current !== null) {
      list.current.scrollTop = opened.current
    }
    return () => {
      const left = pending.current
      if (left !== null) {
        window.clearTimeout(left.timer)
        told.current({ _tag: 'Scrolled', top: left.top, request: left.request })
      }
    }
  }, [])
  const run = search.run
  if (run._tag === 'Idle') {
    return null
  }
  const { request } = run
  return (
    <ul
      ref={list}
      aria-label='Results'
      onScroll={(event) => {
        const top = event.currentTarget.scrollTop
        if (pending.current !== null) {
          window.clearTimeout(pending.current.timer)
        }
        pending.current = {
          top,
          request,
          timer: window.setTimeout(() => {
            pending.current = null
            told.current({ _tag: 'Scrolled', top, request })
          }, SCROLL_SETTLE_MS),
        }
      }}
      className={clsx(
        'flex min-h-0 flex-col gap-0.5 overflow-y-auto',
        SCROLLBAR_SMALL,
        run._tag === 'Waiting' && 'opacity-60',
      )}
    >
      {run.hits.map((hit) =>
        hitView(hit, hit.key === search.picked, () =>
          dispatch({ _tag: 'Pick', hit }),
        ),
      )}
    </ul>
  )
}

// The field of the words: it opens with its words selected, so typing
// starts a new search and Enter picks a result of the one kept
const SearchField = ({
  query,
  onQuery,
  onEnter,
}: {
  query: string
  onQuery: (query: string) => void
  onEnter: (event: React.KeyboardEvent<HTMLInputElement>) => void
}) => {
  const field = useRef<HTMLInputElement | null>(null)
  useLayoutEffect(() => {
    field.current?.select()
  }, [])
  return (
    <input
      ref={field}
      type='search'
      // The dialog opens to type at once
      autoFocus
      data-autofocus=''
      data-search-stop=''
      aria-label='Words to find'
      placeholder='Words to find'
      value={query}
      onChange={(event) => onQuery(event.target.value)}
      onKeyDown={onEnter}
      className='min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none'
    />
  )
}

const EVERYTHING = ''

// What the search dialog holds: its parts, for `dialogView` or
// `sheetDialogView`
export const searchDialogParts = <T,>({
  search,
  sources,
  texts,
  dispatch,
  onClose,
}: {
  search: SearchModel<T>
  sources: SearchSource[]
  texts: SearchTexts
  dispatch: Dispatcher<SearchMsg<T>>
  onClose: () => void
}): DialogParts => {
  const hits = hitsOf(search.run)
  return {
    title: 'Search',
    onClose,
    wide: true,
    closeButton: true,
    children: (
      // As tall as most of the screen of a phone from the start, so the
      // sheet does not grow under the finger as the results come; the
      // results scroll inside it, under the field. Over the keyboard of
      // iOS the screen is the area above it (`--screen-height`)
      <div
        className='flex min-h-0 flex-col gap-3 max-md:h-[calc(var(--screen-height)*0.65)]'
        onKeyDown={moveFocus}
      >
        <label className='border-theme-line focus-within:border-theme-text-muted flex items-center gap-2 rounded-md border px-2'>
          <IconSearch size='1rem' className='text-theme-text-muted shrink-0' />
          <SearchField
            query={search.query}
            onQuery={(query) => dispatch({ _tag: 'QueryChanged', query })}
            onEnter={(event) => {
              const first = hits[0]
              if (event.key === 'Enter' && first !== undefined) {
                event.preventDefault()
                dispatch({ _tag: 'Pick', hit: first })
              }
            }}
          />
        </label>
        {/* Where and in what, side by side, each the full width of a
            phone */}
        <div className='flex flex-wrap items-center gap-2'>
          <select
            aria-label='Where to search'
            value={search.scope ?? EVERYTHING}
            onChange={(event) =>
              dispatch({
                _tag: 'ScopeChanged',
                scope:
                  event.target.value === EVERYTHING ? null : event.target.value,
              })
            }
            className='border-theme-line bg-theme-bg min-w-0 flex-1 basis-48 truncate rounded-md border px-1.5 py-1 text-xs'
          >
            <option value={EVERYTHING}>{texts.everything}</option>
            {/* A source removed while the dialog is open (by sync) stays
                the one searched, so the picker says so */}
            {search.scope !== null &&
              !sources.some((source) => source.id === search.scope) && (
                <option value={search.scope}>No longer here</option>
              )}
            {sources.map((source) => (
              <option key={source.id} value={source.id}>
                {source.name}
              </option>
            ))}
          </select>
          <div
            role='radiogroup'
            aria-label='What to search'
            className='grid min-w-0 flex-1 basis-64 grid-cols-[2fr_1fr_1fr] gap-1'
          >
            {SEARCH_FIELDS.map(({ field, label }) => (
              <button
                key={field}
                type='button'
                role='radio'
                aria-checked={field === search.field}
                onClick={() => dispatch({ _tag: 'FieldChanged', field })}
                className={clsx(
                  'truncate rounded-md border px-2 py-1 text-xs whitespace-nowrap',
                  field === search.field
                    ? 'bg-theme-accent text-theme-bg border-transparent'
                    : 'border-theme-line hover:bg-theme-hover',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <p
          role='status'
          // The count of each step is not read out as it climbs: the line
          // is announced once the search is done
          aria-live={search.run._tag === 'Searching' ? 'off' : 'polite'}
          className='text-theme-text-muted text-xs'
        >
          {searchStatusText(search.run, texts)}
        </p>
        {hits.length > 0 && <ResultsList search={search} dispatch={dispatch} />}
      </div>
    ),
  }
}

// The search icon of the top bar
export const searchButtonView = ({
  open,
  onClick,
}: {
  open: boolean
  onClick: () => void
}) => (
  <TooltipTrigger
    id='bar:search'
    content={tip('Search', 'The titles and the text')}
  >
    <button
      type='button'
      aria-label='Search'
      aria-pressed={open}
      onClick={onClick}
      className={clsx(
        'flex h-8 w-8 items-center justify-center rounded-md border border-transparent',
        open
          ? 'bg-theme-accent text-theme-bg'
          : 'text-theme-text-main hover:bg-theme-hover',
      )}
    >
      <IconSearch size='1rem' />
    </button>
  </TooltipTrigger>
)
