/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as t from 'io-ts'

import { START } from './library'
import { type Model, type Msg, type Place, type Target } from './type'

// The URL of the window is a thin wrapper around the model, as in the RSS
// reader: it is not state. Where the reader is (the book open, its chapter
// and the place in it) is read from the model (`appUrlOf`) and written to
// the URL after every step (`withUrl` in `src/renderer/update.ts`), the way the view
// is drawn from the model. The URL is only read back on start and on back
// and forward (`UrlChanged`). Only this module knows how a place is
// spelled, in the query string and the fragment, so it works the same on
// the file the app loads and on the dev server:
// - `?book=<id>&chapter=<n>` for a book and its chapter (in reading order,
//   from 0), nothing with no book open;
// - then `&at=<progress>` for how far down the chapter (0 at its top to 1
//   at its end, left out at the top), or `#<id>` for a place of the book
//   (a link or an entry of the contents) until the chapter scrolls again.

export interface AppUrl {
  // The book and the place in it; no place for where it was left
  book: { id: string; at: Place | null } | null
}

// The place reached in a book, as kept on this device
const savedPlace = (model: Model, id: string): Place => {
  const position = model.books.find((book) => book.id === id)?.position ?? START
  return {
    chapter: position.chapter,
    target: { _tag: 'Progress', progress: position.progress },
  }
}

// Where the reader is, read from the model, never stored. A book still
// being opened is at the place it opens at
export const appUrlOf = (model: Model): AppUrl => {
  switch (model.opening._tag) {
    case 'None':
      return { book: null }
    case 'Wanted':
    case 'Opening':
      return {
        book: {
          id: model.opening.id,
          at: model.opening.at ?? savedPlace(model, model.opening.id),
        },
      }
    case 'Open': {
      const { book } = model.opening
      return {
        book: {
          id: book.id,
          at: { chapter: book.chapter, target: book.target },
        },
      }
    }
  }
}

// Four digits keep the place to a line in a long chapter
const progressText = (progress: number): string =>
  String(Number(progress.toFixed(4)))

// The query string and fragment of a place, empty with no book open
export const encodeAppUrl = (appUrl: AppUrl): string => {
  if (appUrl.book === null) {
    return ''
  }
  const params = new URLSearchParams({ book: appUrl.book.id })
  const at = appUrl.book.at
  if (at === null) {
    return `?${params.toString()}`
  }
  params.set('chapter', String(at.chapter))
  const target = at.target
  if (target._tag === 'Progress' && progressText(target.progress) !== '0') {
    params.set('at', progressText(target.progress))
  }
  const fragment =
    target._tag === 'Fragment' ? `#${encodeURIComponent(target.id)}` : ''
  return `?${params.toString()}${fragment}`
}

const fragmentOf = (hash: string): string | null => {
  try {
    const id = decodeURIComponent(hash.replace(/^#/, ''))
    return id === '' ? null : id
  } catch {
    return null
  }
}

// The place of a query string and fragment (`location.search` and
// `location.hash` together); anything it does not know is left out
export const decodeAppUrl = (url: string): AppUrl => {
  const hashAt = url.indexOf('#')
  const search = hashAt < 0 ? url : url.slice(0, hashAt)
  const params = new URLSearchParams(search)
  const id = params.get('book')
  if (id === null || id === '') {
    return { book: null }
  }
  const chapterText = params.get('chapter') ?? ''
  const chapter = /^\d+$/.test(chapterText) ? Number(chapterText) : null
  if (chapter === null) {
    return { book: { id, at: null } }
  }
  const fragment = hashAt < 0 ? null : fragmentOf(url.slice(hashAt))
  const progress = Number(params.get('at') ?? '0')
  const target: Target =
    fragment !== null
      ? { _tag: 'Fragment', id: fragment }
      : Number.isFinite(progress) && progress > 0 && progress <= 1
        ? { _tag: 'Progress', progress }
        : { _tag: 'Top' }
  return { book: { id, at: { chapter, target } } }
}

// How the history of the window follows a step. A push first writes the
// place left on the entry it leaves, as the scroll there may not be
// written yet
export type UrlWrite =
  | { _tag: 'PushUrl'; left: string; place: string }
  | { _tag: 'ReplaceUrl'; place: string }

// The steps that move the reader somewhere, by the hand of the user: each
// gets an entry in the history, so back returns to the place before. Any
// other step that changes the place (a book opened once read, a scroll, a
// book moved to the Trash) only corrects the entry shown
const MOVES: Msg['_tag'][] = ['OpenBook', 'ShowChapter', 'NextChapter', 'GoTo']

// The write after a step, from the place before and after it
export const urlWriteOf = (
  msg: Msg,
  before: Model,
  after: Model,
): UrlWrite | null => {
  const place = encodeAppUrl(appUrlOf(after))
  switch (msg._tag) {
    // Back or forward has its entry already: it is written again with the
    // place shown, which is not the one it landed on for a book that is
    // gone, and a scroll written just before the step may have overwritten
    // it (`popstate` reaches the update one task late)
    case 'UrlChanged':
      return { _tag: 'ReplaceUrl', place }
    // A scroll is written once it stops, so a burst of scroll events never
    // runs into the limit browsers put on history writes
    case 'Scrolled':
    case 'Placed':
      return null
    case 'PositionDue':
      return msg.seq === after.positionSeq
        ? { _tag: 'ReplaceUrl', place }
        : null
  }
  const left = encodeAppUrl(appUrlOf(before))
  if (place === left) {
    return null
  }
  return MOVES.includes(msg._tag)
    ? { _tag: 'PushUrl', left, place }
    : { _tag: 'ReplaceUrl', place }
}

// Where the window is in its history, for the back and forward buttons:
// the index of the entry shown, from 0 at the first entry the app wrote,
// and of the last entry after it that forward reaches (never before the
// one shown: `historyAfter` and `historyLanded` keep `index <= last`)
export interface HistoryPlace {
  index: number
  last: number
}

export const FIRST_ENTRY: HistoryPlace = { index: 0, last: 0 }

export const canGoBack = (history: HistoryPlace): boolean => history.index > 0

export const canGoForward = (history: HistoryPlace): boolean =>
  history.index < history.last

// The state of an entry of the history: its place and its index. The
// release before kept the place alone, as a string, so an entry it wrote
// reads with no index
const EntryState = t.type({ place: t.string, index: t.number })
export type EntryState = t.TypeOf<typeof EntryState>

export const readEntryState = (
  state: unknown,
): { place: string | null; index: number | null } => {
  if (typeof state === 'string') {
    return { place: state, index: null }
  }
  const decoded = EntryState.decode(state)
  if (decoded._tag === 'Left') {
    return { place: null, index: null }
  }
  const { place, index } = decoded.right
  return {
    place,
    index: Number.isInteger(index) && index >= 0 ? index : null,
  }
}

// What a write does to the history of the window, in order: each entry
// replaced or pushed with its state and the query string and fragment of
// its URL. A push first writes the place left on the entry it leaves,
// which keeps its own index
export interface EntryWrite {
  _tag: 'Replace' | 'Push'
  state: EntryState
  url: string
}

export const entryWrites = (
  write: UrlWrite,
  before: HistoryPlace,
  after: HistoryPlace,
): EntryWrite[] => {
  switch (write._tag) {
    case 'PushUrl':
      return [
        {
          _tag: 'Replace',
          state: { place: write.left, index: before.index },
          url: write.left,
        },
        {
          _tag: 'Push',
          state: { place: write.place, index: after.index },
          url: write.place,
        },
      ]
    case 'ReplaceUrl':
      return [
        {
          _tag: 'Replace',
          state: { place: write.place, index: after.index },
          url: write.place,
        },
      ]
  }
}

// A push makes a new entry after the one shown, and drops the entries that
// were after it, as the browser does
export const historyAfter = (
  history: HistoryPlace,
  write: UrlWrite,
): HistoryPlace =>
  write._tag === 'PushUrl'
    ? { index: history.index + 1, last: history.index + 1 }
    : history

// Back or forward landed on the entry of this index. An entry with no index
// (written by the release before) counts as the first, so back stops there
export const historyLanded = (
  history: HistoryPlace,
  index: number | null,
): HistoryPlace => {
  const landed = index ?? 0
  return { index: landed, last: Math.max(history.last, landed) }
}

// The window opened on an entry with this state (a reload keeps it): it
// keeps the index of its entry, but not the entries after it, which
// forward shows once back has gone there again
export const historyOnLoad = (state: unknown): HistoryPlace => {
  const index = readEntryState(state).index ?? 0
  return { index, last: index }
}
