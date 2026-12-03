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
import { isPrivateUrl, servedLocally } from 'reader-ui/html/address'
import { type DragHandle, DragHandleEq } from 'reader-ui/layout/view'
import { SCROLLBAR } from 'reader-ui/style'
import { TooltipTrigger, tip } from 'reader-ui/tooltip/view'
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

// An article as its row and the reader show it: its source (the name and
// favicon of its feed), its date and the summary worth showing
// (`articleItemOf`)
export interface ArticleItem {
  article: Article
  feedTitle: string | null
  // The favicon of the site of the feed, none when it failed or the page
  // may not ask for it: the first letter of the feed shows instead
  icon: string | null
  // The summary under the title, none when it says nothing more
  // (`shownSummary`)
  summary: string | null
  date: string
}

export const ArticleItemEq: EqClass.Eq<ArticleItem> =
  EqClass.struct<ArticleItem>({
    article: ArticleEq,
    feedTitle: NullableEq(S.Eq),
    icon: NullableEq(S.Eq),
    summary: NullableEq(S.Eq),
    date: S.Eq,
  })

// The favicon a site keeps at its root, asked of the site itself (no
// service of a third party learns what the reader follows). A site of the
// device or its network is asked only by a page served there, as for its
// feed (`fetchText`)
export const iconOf = (
  feed: Feed,
  allowLocal: boolean = servedLocally(),
): string | null => {
  const site = urlOf(feed.siteUrl ?? feed.url)
  return site === null ||
    (site.protocol !== 'http:' && site.protocol !== 'https:') ||
    (!allowLocal && isPrivateUrl(site))
    ? null
    : `${site.origin}/favicon.ico`
}

const urlOf = (text: string): URL | null => {
  try {
    return new URL(text)
  } catch {
    return null
  }
}

// The words of a text, to compare two texts whatever their case and
// punctuation (the vowel signs of a script such as Khmer or Hindi stay:
// they tell words apart)
const wordsOf = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()

// What some feeds give as the whole summary: the label of a link (Hacker
// News gives "Comments")
const LINK_LABELS = new Set([
  'comments',
  'comment',
  'discuss',
  'discussion',
  'link',
  'permalink',
  'source',
  'more',
  'read more',
  'continue reading',
  'article url',
])

// The summary of an article, unless it says nothing more than its title:
// empty, a link label, a bare address, or the title again (whole or cut
// off)
export const shownSummary = (article: Article): string | null => {
  const summary = wordsOf(article.summary)
  const title = wordsOf(article.title)
  return summary === '' ||
    LINK_LABELS.has(summary) ||
    /^\d+ comments?$/.test(summary) ||
    /^https?:\/\/\S+$/.test(article.summary.trim()) ||
    title.startsWith(summary)
    ? null
    : article.summary
}

// The feed of an article as its source line shows it: worked out once per
// feed, not once per article
export interface Source {
  title: string
  icon: string | null
}

export const sourceOf = (feed: Feed, failedIcons: string[]): Source => {
  const icon = iconOf(feed)
  return {
    title: feed.title,
    icon: icon !== null && failedIcons.includes(icon) ? null : icon,
  }
}

// The date is worked out here, not in a view: it reads the year of today,
// which a memo view would not see change
export const articleItemOf = (
  article: Article,
  source: Source | null,
): ArticleItem => ({
  article,
  feedTitle: source?.title ?? null,
  icon: source?.icon ?? null,
  summary: shownSummary(article),
  date: dateLabel(articleTime(article)),
})

// The letter that stands for a feed with no favicon: the first letter or
// digit of its name, as the reader sees one character (a grapheme, so a
// Khmer or Hindi cluster stays whole; `[Blog]` gives B). Firefox has
// `Intl.Segmenter` only since 125, after browsers the build still
// targets: there it takes the first letter or digit with its marks
const GRAPHEMES =
  'Segmenter' in Intl
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null

export const letterOf = (
  title: string | null,
  graphemes: Intl.Segmenter | null = GRAPHEMES,
): string =>
  title === null
    ? ''
    : graphemes !== null
      ? (Array.from(graphemes.segment(title), (each) => each.segment).find(
          (grapheme) => /^[\p{L}\p{N}]/u.test(grapheme),
        ) ?? '')
      : (title.match(/[\p{L}\p{N}]\p{M}*/u)?.[0] ?? '')

// The icon of a feed: its favicon, or the first letter of its name when
// it has none or it fails to load (`IconFailed`)
const feedIconView = (
  feedTitle: string | null,
  icon: string | null,
  dispatch: Dispatcher<Msg>,
) =>
  icon !== null ? (
    <img
      src={icon}
      alt=''
      aria-hidden='true'
      referrerPolicy='no-referrer'
      loading='lazy'
      onError={() => dispatch({ _tag: 'IconFailed', icon })}
      className='h-4 w-4 shrink-0 rounded-sm object-contain'
    />
  ) : (
    // No text under 11pt on a phone (`doc/ios-design.md`)
    <span
      aria-hidden='true'
      className='bg-theme-hover text-theme-text-muted flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-[0.625rem] leading-none font-semibold uppercase max-md:text-[0.6875rem]'
    >
      {letterOf(feedTitle)}
    </span>
  )

// Where an article comes from, the line above its title in its row and in
// the reader: the icon and name of its feed, and its date at the right end
export const sourceView = (
  { feedTitle, icon, date }: ArticleItem,
  dispatch: Dispatcher<Msg>,
) => (
  <span className='flex min-w-0 items-center gap-2.5 text-xs'>
    {feedIconView(feedTitle, icon, dispatch)}
    <span className='text-theme-text-main min-w-0 flex-1 truncate font-medium'>
      {feedTitle}
    </span>
    <span className='text-theme-text-muted shrink-0 tabular-nums'>{date}</span>
  </span>
)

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

const ArticleRowView = ({ item, selected, dispatch }: ArticleRowProps) => (
  <li
    className={clsx(
      'border-theme-line group relative border-b',
      selected && 'bg-theme-hover',
    )}
  >
    <button
      type='button'
      aria-current={selected ? 'true' : undefined}
      onClick={() => dispatch({ _tag: 'SelectArticle', id: item.article.id })}
      // On a phone the mark control is 44pt (`reader.css`): the row ends
      // before it
      className='hover:bg-theme-hover flex w-full flex-col gap-1 py-3 pr-10 pl-3 text-left max-md:pr-[calc(44px+0.25rem)]'
    >
      {sourceView(item, dispatch)}
      {/* The dot sits under the icon of the source, so the title lines up
          with the name of the feed */}
      <span className='flex gap-2.5'>
        <span
          className='flex w-4 shrink-0 justify-center pt-1.5'
          aria-hidden='true'
        >
          {unreadDotView(item.article.read)}
        </span>
        <span className={clsx('text-sm', !item.article.read && UNREAD_TITLE)}>
          {item.article.title}
        </span>
      </span>
      {item.summary !== null && (
        <span className='text-theme-text-muted line-clamp-2 pt-0.5 pl-6.5 text-xs'>
          {item.summary}
        </span>
      )}
    </button>
    <TooltipTrigger
      id={`article:${item.article.id}:mark`}
      content={tip(markLabel(item.article.read))}
      className='absolute top-2.5 right-2 flex max-md:right-0'
    >
      <button
        type='button'
        aria-label={markLabel(item.article.read)}
        onClick={() => dispatch({ _tag: 'ToggleRead', id: item.article.id })}
        className='text-theme-text-muted hover:text-theme-text-main hover:bg-theme-bg flex h-7 w-7 items-center justify-center rounded-md opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
      >
        {markIconView(item.article.read)}
      </button>
    </TooltipTrigger>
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
      <TooltipTrigger
        id='articles:mark-all'
        content={tip(
          'Mark all read',
          items.some((item) => !item.article.read)
            ? 'Every article here'
            : 'Every article here is read already',
        )}
        className='flex'
      >
        <button
          type='button'
          aria-label='Mark all read'
          onClick={() => dispatch({ _tag: 'MarkAllRead' })}
          disabled={!items.some((item) => !item.article.read)}
          className='hover:bg-theme-hover rounded-md p-1.5 disabled:opacity-50'
        >
          <IconCheck size='0.875rem' />
        </button>
      </TooltipTrigger>
      {feed !== null && (
        <TooltipTrigger
          id='articles:remove-feed'
          content={tip('Stop following this feed')}
        >
          <button
            type='button'
            aria-label={`Stop following ${feed.title}`}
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
        </TooltipTrigger>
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
  const sources = new Map(
    libraryOf(model).feeds.map((feed) => [
      feed.url,
      sourceOf(feed, model.failedIcons),
    ]),
  )
  return {
    handle,
    title: selectionTitle(model, selection),
    feed:
      selection._tag === 'Feed' ? (feedOf(model, selection.url) ?? null) : null,
    items: articles.map((article) =>
      articleItemOf(article, sources.get(article.feedUrl) ?? null),
    ),
    empty: emptyText(model, articles),
    selectedId: model.selectedArticle?.id ?? null,
    dispatch,
  }
}
