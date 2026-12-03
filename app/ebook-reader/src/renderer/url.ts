/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'
import { phoneDepthOf, phonePanelOf, screenOf } from 'reader-ui/layout/layout'
import { queryWords } from 'reader-ui/search/match'
import { type Store } from 'reader-ui/store'

import { LAYOUT } from './app'
import { START } from './library'
import { type Model, type Msg, type Place, type Target, openIdOf } from './type'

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
//   (a link or an entry of the contents) until the chapter scrolls again;
// - on a phone, `&view=` the page on top (`PhonePage`), so each page of a
//   phone is an entry of the history, and back, the back button of a page
//   and a swipe from its left edge all go to the page before. The contents
//   of a book spell no place in it: going back to them leaves the place
//   reached in the reader as it is.

// The page a phone shows over the library: the table of contents of the
// book, or the reader. The reading settings are a sheet over the reader,
// not a page, so they have no entry of their own (`&view=reading` of an
// earlier release reads as none, which shows the reader)
export type PhonePage = 'contents' | 'reader'

const PHONE_PAGES: readonly PhonePage[] = ['contents', 'reader']

export interface AppUrl {
  // The book and the place in it; no place for where it was left
  book: { id: string; at: Place | null } | null
  // The page on top on a phone, none on a desktop
  page: PhonePage | null
}

// The place reached in a book, as kept on this device
const savedPlace = (model: Model, id: string): Place => {
  const position = model.books.find((book) => book.id === id)?.position ?? START
  return {
    chapter: position.chapter,
    target: { _tag: 'Progress', progress: position.progress },
  }
}

// The page on top of a phone, none on a desktop
const phonePageOf = (model: Model): PhonePage | 'library' | null => {
  if (!screenOf(model.layout).phone) {
    return null
  }
  switch (phonePanelOf(model.layout, LAYOUT)) {
    case 'books':
      return 'library'
    case 'toc':
      return 'contents'
    case 'content':
      return 'reader'
  }
}

// Where the reader is, read from the model, never stored. A book still
// being opened is at the place it opens at. On a phone the library names
// no book (one still open closes once its contents slid away), and the
// contents name no place
export const appUrlOf = (model: Model): AppUrl => {
  const page = phonePageOf(model)
  switch (page) {
    case 'library':
      return { book: null, page: null }
    case 'contents': {
      const id = openIdOf(model)
      return { book: id === null ? null : { id, at: null }, page }
    }
    case 'reader':
    case null:
      return placeOf(model, page)
  }
}

const placeOf = (model: Model, page: PhonePage | null): AppUrl => {
  switch (model.opening._tag) {
    case 'None':
      return { book: null, page }
    case 'Wanted':
    case 'Opening':
      return {
        book: {
          id: model.opening.id,
          at: model.opening.at ?? savedPlace(model, model.opening.id),
        },
        page,
      }
    case 'Open': {
      const { book } = model.opening
      return {
        book: {
          id: book.id,
          at: { chapter: book.chapter, target: book.target },
        },
        page,
      }
    }
  }
}

// --- Where the window was left

// A start of the app has no URL of its own, so the book and, on a phone,
// the page on top of each place written to the URL are kept on this device
// with it (`last-open:v1`, by `urlCmd` of `src/renderer/update.ts`, after
// the entries of the history): none for the library. The window opens
// there again after a restart. The place in the book is not kept here: the
// book opens where it was left (`position` of `Book`), which sync may have
// moved on meanwhile
export const LastOpenCodec = t.union([
  t.null,
  t.type({
    book: t.string,
    page: t.union([t.literal('contents'), t.literal('reader'), t.null]),
  }),
])
export type LastOpen = t.TypeOf<typeof LastOpenCodec>

const LAST_OPEN_KEY = 'last-open:v1'

export const lastOpenOf = (appUrl: AppUrl): LastOpen =>
  appUrl.book === null ? null : { book: appUrl.book.id, page: appUrl.page }

// What is kept, or the library for nothing kept or nothing this release
// can read
export const decodeLastOpen = (raw: string | null): LastOpen => {
  if (raw === null) {
    return null
  }
  try {
    const decoded = LastOpenCodec.decode(JSON.parse(raw))
    return isRight(decoded) ? decoded.right : null
  } catch {
    return null
  }
}

export const loadLastOpen = (store: Store): LastOpen =>
  decodeLastOpen(store.read(LAST_OPEN_KEY))

// Keeps the book and the page of a place written to the URL (its query
// string and fragment), only when they changed, as most writes are a
// scroll in the same chapter
export const keepLastOpen = (store: Store, place: string): void => {
  // A share link being taken names no book yet
  if (sharedUrlOf(place) !== null) {
    return
  }
  const last = lastOpenOf(decodeAppUrl(place))
  if (store.read(LAST_OPEN_KEY) !== JSON.stringify(last)) {
    store.write(LAST_OPEN_KEY, last)
  }
}

// Where the window opens: the place of its URL (a reload, or back and
// forward of the dev server), or with none the book and the pages left
// open, at the place reached in the book
export const startUrlOf = (url: AppUrl, last: LastOpen): AppUrl =>
  url.book !== null || last === null
    ? url
    : { book: { id: last.book, at: null }, page: last.page }

// Four digits keep the place to a line in a long chapter
const progressText = (progress: number): string =>
  String(Number(progress.toFixed(4)))

// --- A share link

// A link of the web release that adds a book of the web to the library of
// whoever opens it, and opens it: `?url=<the URL of the EPUB>` at the
// address of the web release, in the query string as every place is. The
// window takes it on start (`startShare` of `src/renderer/update.ts`), and
// spells it in its URL only while it is being taken (`sharing` of the
// model), so the place of the book then replaces it in the history
export const shareLinkOf = (base: string, url: string): string =>
  `${base}${shareQueryOf(url)}`

const shareQueryOf = (url: string): string =>
  `?${new URLSearchParams({ url }).toString()}`

// The URL of the book a share link names (`location.search` and
// `location.hash` together), none for any other place
export const sharedUrlOf = (url: string): string | null => {
  const hashAt = url.indexOf('#')
  const shared = new URLSearchParams(
    hashAt < 0 ? url : url.slice(0, hashAt),
  ).get('url')
  return shared === null || shared === '' ? null : shared
}

// The query string and fragment of the place of the model: the share link
// being taken while its book is the one opening (or not named yet), or
// where the reader is. Another book opened meanwhile takes its place, and
// the book of the link is only added
export const placeTextOf = (model: Model): string =>
  model.sharing !== null &&
  (model.sharing._tag === 'Naming' || openIdOf(model) === model.sharing.id)
    ? shareQueryOf(model.sharing.url)
    : encodeAppUrl(appUrlOf(model))

// The query string and fragment of a place, empty with no book open
export const encodeAppUrl = (appUrl: AppUrl): string => {
  if (appUrl.book === null) {
    return ''
  }
  const params = new URLSearchParams({ book: appUrl.book.id })
  const at = appUrl.book.at
  if (at === null) {
    if (appUrl.page !== null) {
      params.set('view', appUrl.page)
    }
    return `?${params.toString()}`
  }
  params.set('chapter', String(at.chapter))
  const target = at.target
  if (
    (target._tag === 'Progress' || target._tag === 'Text') &&
    progressText(target.progress) !== '0'
  ) {
    params.set('at', progressText(target.progress))
  }
  // The words of a bookmark it was opened at, so back and a reload find
  // the same text whatever the text size
  if (target._tag === 'Text') {
    params.set('text', target.words)
  }
  // The words of a search it was opened from, so back returns to them
  if (target._tag === 'Match') {
    params.set('find', target.words.join(' '))
  }
  if (appUrl.page !== null) {
    params.set('view', appUrl.page)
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
    return { book: null, page: null }
  }
  const view = params.get('view')
  const page = PHONE_PAGES.find((each) => each === view) ?? null
  const chapterText = params.get('chapter') ?? ''
  const chapter = /^\d+$/.test(chapterText) ? Number(chapterText) : null
  if (chapter === null) {
    return { book: { id, at: null }, page }
  }
  const fragment = hashAt < 0 ? null : fragmentOf(url.slice(hashAt))
  const progress = Number(params.get('at') ?? '0')
  const words = queryWords(params.get('find') ?? '')
  const text = (params.get('text') ?? '').trim()
  const atProgress = Number.isFinite(progress) && progress > 0 && progress <= 1
  const target: Target =
    fragment !== null
      ? { _tag: 'Fragment', id: fragment }
      : words.length > 0
        ? { _tag: 'Match', words }
        : text !== ''
          ? { _tag: 'Text', progress: atProgress ? progress : 0, words: text }
          : atProgress
            ? { _tag: 'Progress', progress }
            : { _tag: 'Top' }
  return { book: { id, at: { chapter, target } }, page }
}

// How the history of the window follows a step. A push first writes the
// place left on the entry it leaves, as the scroll there may not be
// written yet. Back is a page of a phone closed onto the entry before (it
// first writes the place left on its entry too, for forward),
// which holds the page under it: the window goes back to it, and its
// `popstate` then shows it (`UrlChanged`), so the entry left stays for
// forward
export type UrlWrite =
  | { _tag: 'PushUrl'; left: string; place: string }
  | { _tag: 'ReplaceUrl'; place: string }
  | { _tag: 'BackUrl'; left: string }

// The steps that move the reader somewhere, by the hand of the user: each
// gets an entry in the history, so back returns to the place before. Any
// other step that changes the place (a book opened once read, a scroll, a
// book moved to the Trash) only corrects the entry shown. A download asked
// for, or tried again, opens its book as `OpenBook` does
const MOVES: Msg['_tag'][] = [
  'OpenBook',
  'ShowChapter',
  'NextChapter',
  'GoTo',
  'ContinueReading',
  'GoToBookmark',
  'GoToPage',
  'DownloadBook',
  'RetryDownload',
]

// A result of a search picked is a move too: on a desktop back returns to
// where the search was opened; on a phone, whose history holds a page per
// entry, it opens the reader page as an entry picked in the contents does,
// or corrects the entry of the reader page shown, as a link does
const isMove = (msg: Msg): boolean =>
  MOVES.includes(msg._tag) || (msg._tag === 'Search' && msg.msg._tag === 'Pick')

// The write after a step, from the place before and after it
export const urlWriteOf = (
  msg: Msg,
  before: Model,
  after: Model,
): UrlWrite | null => {
  const place = placeTextOf(after)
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
  const left = placeTextOf(before)
  if (place === left) {
    return null
  }
  // A share link taken leaves no entry of its own, so neither back nor a
  // reload takes it again
  if (sharedUrlOf(left) !== null) {
    return { _tag: 'ReplaceUrl', place }
  }
  // On a phone the history holds a page per entry: a page opened over
  // another pushes one, a page closed (back, a swipe) goes back to the
  // entry before when that entry holds the page under it, and a move inside
  // a page (a link, the next chapter) corrects its entry. When the entry
  // before holds another place (written on a desktop, by an earlier load of
  // the window, which this one does not know, or none at all), the page
  // under is pushed, as any move is
  if (screenOf(before.layout).phone && screenOf(after.layout).phone) {
    const from = phoneDepthOf(before.layout)
    const to = phoneDepthOf(after.layout)
    return to > from
      ? { _tag: 'PushUrl', left, place }
      : to < from
        ? placeBelow(after.history) === place
          ? { _tag: 'BackUrl', left }
          : { _tag: 'PushUrl', left, place }
        : { _tag: 'ReplaceUrl', place }
  }
  return isMove(msg)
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
  // The place of each entry this load of the window wrote, by index: none
  // for an entry it did not write (of an earlier load)
  places: (string | null)[]
}

export const FIRST_ENTRY: HistoryPlace = { index: 0, last: 0, places: [] }

// The place of the entry before the one shown, when this load wrote it
const placeBelow = (history: HistoryPlace): string | null =>
  history.places[history.index - 1] ?? null

const withPlaceAt = (
  places: (string | null)[],
  index: number,
  place: string,
): (string | null)[] =>
  Array.from({ length: Math.max(places.length, index + 1) }, (_, at) =>
    at === index ? place : (places[at] ?? null),
  )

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
    // The entry left keeps the place reached, for forward; the entry
    // before is written already
    case 'BackUrl':
      return [
        {
          _tag: 'Replace',
          state: { place: write.left, index: before.index },
          url: write.left,
        },
      ]
  }
}

// A push makes a new entry after the one shown, and drops the entries that
// were after it, as the browser does
export const historyAfter = (
  history: HistoryPlace,
  write: UrlWrite,
): HistoryPlace => {
  switch (write._tag) {
    case 'PushUrl':
      return {
        index: history.index + 1,
        last: history.index + 1,
        places: [
          ...withPlaceAt(
            history.places.slice(0, history.index),
            history.index,
            write.left,
          ),
          write.place,
        ],
      }
    case 'ReplaceUrl':
      return {
        ...history,
        places: withPlaceAt(history.places, history.index, write.place),
      }
    // The landing moves the index (`historyLanded`)
    case 'BackUrl':
      return {
        ...history,
        places: withPlaceAt(history.places, history.index, write.left),
      }
  }
}

// Back or forward landed on the entry of this index. An entry with no index
// (written by the release before) counts as the first, so back stops there
export const historyLanded = (
  history: HistoryPlace,
  index: number | null,
): HistoryPlace => {
  const landed = index ?? 0
  return {
    index: landed,
    last: Math.max(history.last, landed),
    places: history.places,
  }
}

// The window opened on an entry with this state (a reload keeps it): it
// keeps the index of its entry, but not the entries after it, which
// forward shows once back has gone there again
export const historyOnLoad = (state: unknown): HistoryPlace => {
  const index = readEntryState(state).index ?? 0
  return { index, last: index, places: [] }
}
