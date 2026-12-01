/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type Model, type Msg, type Selection } from './type'

// The URL of the page is a thin wrapper around the model: it is not state.
// Where the reader is (the articles on screen and the article open) is read
// from the model (`appUrlOf`) and written to the URL after every step
// (`withUrl` in `src/update.ts`), the way the view is drawn from the model.
// The URL is only read back on boot and on the back and forward of the
// browser (`UrlChanged`). Only this module knows how a place is spelled:
// in the query string, so the page works under any path (a GitHub Pages
// subpath) with no server rule:
// - `?unread` for the unread articles, `?folder=<id>` for the feeds of a
//   folder, `?feed=<address>` for one feed, nothing for all of them;
// - `&article=<id>` for the article open.

export interface AppUrl {
  selection: Selection
  article: string | null
}

// Where the reader is, read from the model, never stored
export const appUrlOf = (model: Model): AppUrl => ({
  selection: model.selection,
  article: model.selectedArticle?.id ?? null,
})

// The query string of a place, empty for all the articles with none open
export const encodeAppUrl = (appUrl: AppUrl): string => {
  const params = new URLSearchParams()
  switch (appUrl.selection._tag) {
    case 'All':
      break
    case 'Unread':
      params.set('unread', '')
      break
    case 'Folder':
      params.set('folder', appUrl.selection.id)
      break
    case 'Feed':
      params.set('feed', appUrl.selection.url)
      break
  }
  if (appUrl.article !== null) {
    params.set('article', appUrl.article)
  }
  // `?unread=` reads better as `?unread`
  const query = params.toString().replace(/^unread=(?=&|$)/, 'unread')
  return query === '' ? '' : `?${query}`
}

// The place of a query string; anything it does not know is left out
export const decodeAppUrl = (search: string): AppUrl => {
  const params = new URLSearchParams(search)
  const feed = params.get('feed')
  const folder = params.get('folder')
  return {
    selection:
      feed !== null && feed !== ''
        ? { _tag: 'Feed', url: feed }
        : folder !== null && folder !== ''
          ? { _tag: 'Folder', id: folder }
          : params.has('unread')
            ? { _tag: 'Unread' }
            : { _tag: 'All' },
    article: params.get('article') || null,
  }
}

// How the history of the browser follows a step
export type UrlWrite =
  { _tag: 'PushUrl'; search: string } | { _tag: 'ReplaceUrl'; search: string }

// The steps that move the reader somewhere, by the hand of the user: each
// gets an entry in the history, so the back of the browser (or of a phone)
// returns to the place before. Any other step that changes the place (the
// feeds loading, a feed removed, sync removing the feed on screen) only
// corrects the entry shown
const MOVES: Msg['_tag'][] = ['Select', 'SelectArticle', 'FeedAdded']

// A result of a search picked is a move too: back returns to where the
// search was opened
const isMove = (msg: Msg): boolean =>
  MOVES.includes(msg._tag) || (msg._tag === 'Search' && msg.msg._tag === 'Pick')

// The write after a step, from the place before and after it. A back or
// forward of the browser (`UrlChanged`) has its entry already: it is only
// corrected when the place shown is not the one it landed on (a feed that
// is gone)
export const urlWriteOf = (
  msg: Msg,
  before: Model,
  after: Model,
): UrlWrite | null => {
  const search = encodeAppUrl(appUrlOf(after))
  if (msg._tag === 'UrlChanged') {
    return search === encodeAppUrl(msg.appUrl)
      ? null
      : { _tag: 'ReplaceUrl', search }
  }
  if (search === encodeAppUrl(appUrlOf(before))) {
    return null
  }
  return isMove(msg)
    ? { _tag: 'PushUrl', search }
    : { _tag: 'ReplaceUrl', search }
}
