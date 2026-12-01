/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways, NullableEq } from '@rinn7e/tea-cup-prelude'
import { IconAlertCircle, IconCheck, IconTrash } from '@tabler/icons-react'
import clsx from 'clsx'
import * as A from 'fp-ts/Array'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as S from 'fp-ts/string'
import { memo } from 'react'
import { type DragHandle, DragHandleEq } from 'reader-ui/layout/view'
import { SCROLLBAR } from 'reader-ui/style'
import {
  UNREAD_TITLE,
  markIconView,
  markLabel,
  unreadDotView,
} from 'reader-ui/unread'
import { type Dispatcher } from 'tea-cup-fp'

import {
  type Article,
  ArticleEq,
  type Feed,
  FeedEq,
  articleTime,
} from '../common/type/feed'
import { PANEL_HEADER, dateLabel } from '../style'
import { type Model, type Msg } from '../type'
import { feedOf, libraryOf, selectionTitle, visibleArticles } from '../update'

// The Articles panel: the articles of the selection, newest first

// An article as its row and the reader show it, with the name of its feed
// and its date (`articleItemOf`)
export interface ArticleItem {
  article: Article
  feedTitle: string | null
  date: string
}

export const ArticleItemEq: EqClass.Eq<ArticleItem> =
  EqClass.struct<ArticleItem>({
    article: ArticleEq,
    feedTitle: NullableEq(S.Eq),
    date: S.Eq,
  })

// The date is worked out here, not in a view: it reads the year of today,
// which a memo view would not see change
export const articleItemOf = (
  article: Article,
  feedTitle: string | null,
): ArticleItem => ({
  article,
  feedTitle,
  date: dateLabel(articleTime(article)),
})

export interface ArticleRowProps {
  item: ArticleItem
  selected: boolean
  dispatch: Dispatcher<Msg>
}

export const ArticleRowPropsEq: EqClass.Eq<ArticleRowProps> =
  EqClass.struct<ArticleRowProps>({
    item: ArticleItemEq,
    selected: B.Eq,
    dispatch: EqAlways,
  })

const ArticleRowView = ({
  item: { article, feedTitle, date },
  selected,
  dispatch,
}: ArticleRowProps) => (
  <li
    className={clsx(
      'border-theme-line group relative border-b',
      selected && 'bg-theme-hover',
    )}
  >
    <button
      type='button'
      aria-current={selected ? 'true' : undefined}
      onClick={() => dispatch({ _tag: 'SelectArticle', id: article.id })}
      className='hover:bg-theme-hover flex w-full gap-2.5 py-3 pr-10 pl-3 text-left'
    >
      <span className='pt-1.5' aria-hidden='true'>
        {unreadDotView(article.read)}
      </span>
      <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
        <span className={clsx('text-sm', !article.read && UNREAD_TITLE)}>
          {article.title}
        </span>
        <span className='text-theme-text-muted text-xs'>
          {feedTitle} · {date}
        </span>
        {article.summary !== '' && (
          <span className='text-theme-text-muted line-clamp-2 text-xs'>
            {article.summary}
          </span>
        )}
      </span>
    </button>
    <button
      type='button'
      aria-label={markLabel(article.read)}
      title={markLabel(article.read)}
      onClick={() => dispatch({ _tag: 'ToggleRead', id: article.id })}
      className='text-theme-text-muted hover:text-theme-text-main hover:bg-theme-bg absolute top-2.5 right-2 flex h-7 w-7 items-center justify-center rounded-md opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
    >
      {markIconView(article.read)}
    </button>
  </li>
)

export const ArticleRowMemo = memo(ArticleRowView, ArticleRowPropsEq.equals)

const emptyView = (text: string) => (
  <p className='text-theme-text-muted p-8 text-center text-sm'>{text}</p>
)

// The site of a feed (or the feed itself when it names none), after its
// name: short, cut off when long, opened in a new tab
const feedLinkView = (feed: Feed) => {
  const href = feed.siteUrl ?? feed.url
  return (
    <span className='text-theme-text-muted flex min-w-0 text-xs'>
      (
      <a
        href={href}
        target='_blank'
        rel='noreferrer'
        title={href}
        className='truncate hover:underline'
      >
        {href.replace(/^https?:\/\//, '').replace(/\/$/, '')}
      </a>
      )
    </span>
  )
}

export interface ArticlesPanelProps {
  handle: DragHandle
  title: string
  // The feed selected, none for all, the unread or a folder
  feed: Feed | null
  items: ArticleItem[]
  // Why there is no list (still reading, no feed yet, all read), none when
  // there is one
  empty: string | null
  selectedId: string | null
  dispatch: Dispatcher<Msg>
}

export const ArticlesPanelPropsEq: EqClass.Eq<ArticlesPanelProps> =
  EqClass.struct<ArticlesPanelProps>({
    handle: DragHandleEq,
    title: S.Eq,
    feed: NullableEq(FeedEq),
    items: A.getEq(ArticleItemEq),
    empty: NullableEq(S.Eq),
    selectedId: NullableEq(S.Eq),
    dispatch: EqAlways,
  })

const ArticlesPanelView = ({
  handle,
  title,
  feed,
  items,
  empty,
  selectedId,
  dispatch,
}: ArticlesPanelProps) => (
  <>
    <header {...handle} className={PANEL_HEADER}>
      <div className='flex min-w-0 flex-1 items-baseline gap-1.5'>
        <h2 className='max-w-[70%] shrink-0 truncate text-sm font-semibold'>
          {title}
        </h2>
        {feed !== null && feedLinkView(feed)}
      </div>
      <button
        type='button'
        aria-label='Mark all read'
        title='Mark every article here read'
        onClick={() => dispatch({ _tag: 'MarkAllRead' })}
        disabled={!items.some((item) => !item.article.read)}
        className='hover:bg-theme-hover rounded-md p-1.5 disabled:opacity-50'
      >
        <IconCheck size='0.875rem' />
      </button>
      {feed !== null && (
        <button
          type='button'
          aria-label={`Stop following ${feed.title}`}
          title='Stop following this feed'
          onClick={() =>
            dispatch({
              _tag: 'OpenDialog',
              dialog: { _tag: 'RemoveFeed', url: feed.url },
            })
          }
          className='hover:bg-theme-hover rounded-md p-1.5'
        >
          <IconTrash size='0.875rem' />
        </button>
      )}
    </header>
    {/* Why the feed could not be read, under the header */}
    {feed?.error != null && (
      <p
        role='status'
        title={feed.error}
        className='text-theme-danger bg-theme-panel border-theme-line flex shrink-0 items-center gap-1.5 border-b px-4 py-1.5 text-xs'
      >
        <IconAlertCircle size='0.875rem' className='shrink-0' />
        <span className='truncate'>{feed.error}</span>
      </p>
    )}
    <div className={clsx('min-h-0 flex-1', SCROLLBAR)}>
      {empty !== null ? (
        emptyView(empty)
      ) : (
        <ul>
          {items.map((item) => (
            <ArticleRowMemo
              key={item.article.id}
              item={item}
              selected={item.article.id === selectedId}
              dispatch={dispatch}
            />
          ))}
        </ul>
      )}
    </div>
  </>
)

export const ArticlesPanelMemo = memo(
  ArticlesPanelView,
  ArticlesPanelPropsEq.equals,
)

// Why there are no articles on screen, none when there are
const emptyText = (model: Model, articles: Article[]): string | null => {
  switch (model.load._tag) {
    case 'Loading':
      return 'Reading your feeds…'
    case 'Failed':
      return `Could not read your feeds (${model.load.error})`
    case 'Ready':
      return model.load.library.feeds.length === 0
        ? 'No feeds yet: add one with the + of the Feeds panel, or import an OPML file from another reader.'
        : articles.length === 0
          ? model.selection._tag === 'Unread'
            ? 'All read.'
            : model.fetching.length > 0
              ? 'Reading…'
              : 'No articles here yet.'
          : null
  }
}

// What the Articles panel shows of the model
export const articlesPanelProps = (
  model: Model,
  handle: DragHandle,
  dispatch: Dispatcher<Msg>,
): ArticlesPanelProps => {
  const articles = visibleArticles(model)
  const selection = model.selection
  const titles = new Map(
    libraryOf(model).feeds.map((feed) => [feed.url, feed.title]),
  )
  return {
    handle,
    title: selectionTitle(model, selection),
    feed:
      selection._tag === 'Feed' ? (feedOf(model, selection.url) ?? null) : null,
    items: articles.map((article) =>
      articleItemOf(article, titles.get(article.feedUrl) ?? null),
    ),
    empty: emptyText(model, articles),
    selectedId: model.selectedArticle?.id ?? null,
    dispatch,
  }
}
