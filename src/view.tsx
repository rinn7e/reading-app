/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import {
  IconAlertCircle,
  IconCheck,
  IconCircle,
  IconCircleFilled,
  IconDownload,
  IconInbox,
  IconList,
  IconLoader2,
  IconPlus,
  IconRefresh,
  IconTrash,
  IconUpload,
  IconX,
} from '@tabler/icons-react'
import clsx from 'clsx'
import { type Dispatcher } from 'tea-cup-fp'

import { type Article, articleTime } from './common/type/feed'
import { type Model, type Msg, type Selection } from './type'
import { feedOf, selectionTitle, unreadCount, visibleArticles } from './update'

interface Props {
  model: Model
  dispatch: Dispatcher<Msg>
}

const isSelected = (model: Model, selection: Selection) =>
  model.selection._tag === selection._tag &&
  (selection._tag !== 'Feed' ||
    (model.selection._tag === 'Feed' && model.selection.url === selection.url))

const SIDE_ROW =
  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-theme-hover'
const BUTTON =
  'border-theme-line hover:bg-theme-hover flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs disabled:opacity-50'

const countView = (count: number) =>
  count > 0 && (
    <span className='text-theme-text-muted text-xs tabular-nums'>{count}</span>
  )

// One row of the sidebar: All, Unread or a feed
const sideRowView = ({
  dispatch,
  model,
  selection,
  icon,
  label,
  count,
  detail,
}: Props & {
  selection: Selection
  icon: React.ReactNode
  label: string
  count: number
  detail?: React.ReactNode
}) => (
  <button
    type='button'
    aria-current={isSelected(model, selection) ? 'page' : undefined}
    onClick={() => dispatch({ _tag: 'Select', selection })}
    className={clsx(
      SIDE_ROW,
      isSelected(model, selection) && 'bg-theme-hover font-medium',
    )}
  >
    {icon}
    <span className='min-w-0 flex-1 truncate'>{label}</span>
    {detail}
    {countView(count)}
  </button>
)

// The form that adds a feed, from its address or the address of its site
const addFormView = ({ model, dispatch }: Props) => (
  <form
    className='flex flex-col gap-1.5'
    onSubmit={(event) => {
      event.preventDefault()
      dispatch({ _tag: 'AddSubmitted' })
    }}
  >
    <div className='flex gap-1.5'>
      <input
        type='text'
        inputMode='url'
        autoComplete='off'
        aria-label='The address of a feed or a site'
        placeholder='Feed or site address'
        value={model.addUrl}
        onChange={(event) =>
          dispatch({ _tag: 'AddUrlChanged', url: event.target.value })
        }
        className='border-theme-line focus:border-theme-text-muted min-w-0 flex-1 rounded-md border bg-transparent px-2 py-1 text-sm outline-none'
      />
      <button
        type='submit'
        aria-label='Add the feed'
        disabled={model.adding._tag === 'Adding'}
        className={BUTTON}
      >
        {model.adding._tag === 'Adding' ? (
          <IconLoader2 size='0.875rem' aria-label='Adding' />
        ) : (
          <IconPlus size='0.875rem' />
        )}
      </button>
    </div>
    {model.adding._tag === 'Failed' && (
      <p className='text-theme-danger text-xs'>{model.adding.error}</p>
    )}
  </form>
)

const sidebarView = ({ model, dispatch }: Props) => (
  <aside className='bg-theme-panel border-theme-line flex min-h-0 w-[17rem] shrink-0 flex-col gap-3 border-r p-3'>
    <h1 className='px-2 text-sm font-semibold'>RSS Reader</h1>
    {addFormView({ model, dispatch })}
    <nav aria-label='Articles' className='flex flex-col gap-0.5'>
      {sideRowView({
        model,
        dispatch,
        selection: { _tag: 'All' },
        icon: <IconList size='0.875rem' className='shrink-0' />,
        label: 'All articles',
        count: 0,
      })}
      {sideRowView({
        model,
        dispatch,
        selection: { _tag: 'Unread' },
        icon: <IconInbox size='0.875rem' className='shrink-0' />,
        label: 'Unread',
        count: unreadCount(model),
      })}
    </nav>
    <h2 className='text-theme-text-muted px-2 text-xs'>Feeds</h2>
    <nav
      aria-label='Feeds'
      className='flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto'
    >
      {model.feeds.map((feed) => (
        <span key={feed.url} className='contents'>
          {sideRowView({
            model,
            dispatch,
            selection: { _tag: 'Feed', url: feed.url },
            icon: model.fetching.includes(feed.url) ? (
              <IconLoader2
                size='0.875rem'
                aria-label='Reading'
                className='text-theme-text-muted shrink-0'
              />
            ) : (
              <IconCircle
                size='0.875rem'
                className='text-theme-text-muted shrink-0'
              />
            ),
            label: feed.title,
            count: unreadCount(model, feed.url),
            detail: feed.error !== null && (
              <span title={feed.error} className='text-theme-danger shrink-0'>
                <IconAlertCircle size='0.875rem' aria-label={feed.error} />
              </span>
            ),
          })}
        </span>
      ))}
    </nav>
    <div className='flex flex-wrap gap-1.5'>
      <button
        type='button'
        onClick={() => dispatch({ _tag: 'RefreshAll' })}
        disabled={model.feeds.length === 0}
        className={BUTTON}
      >
        <IconRefresh size='0.875rem' />
        Refresh
      </button>
      <label className={BUTTON}>
        <IconUpload size='0.875rem' />
        Import
        <input
          type='file'
          accept='.opml,.xml,text/xml,text/x-opml,application/xml'
          className='sr-only'
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file !== undefined) {
              dispatch({ _tag: 'ImportOpml', file })
            }
          }}
        />
      </label>
      <button
        type='button'
        onClick={() => dispatch({ _tag: 'ExportOpml' })}
        disabled={model.feeds.length === 0}
        className={BUTTON}
      >
        <IconDownload size='0.875rem' />
        Export
      </button>
    </div>
  </aside>
)

const dateFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
})
const dateYearFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

const dateLabel = (time: number) =>
  new Date(time).getFullYear() === new Date().getFullYear()
    ? dateFormat.format(time)
    : dateYearFormat.format(time)

// One article: its title opens it in a new tab and marks it read
const articleRowView = ({
  model,
  dispatch,
  article,
}: Props & { article: Article }) => {
  const open = () => dispatch({ _tag: 'OpenArticle', id: article.id })
  return (
    <li className='border-theme-line group flex gap-3 border-b px-5 py-3'>
      <span className='pt-1.5' aria-hidden='true'>
        {article.read ? (
          <IconCircle size='0.5rem' className='text-transparent' />
        ) : (
          <IconCircleFilled size='0.5rem' className='text-theme-accent' />
        )}
      </span>
      <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
        {article.link === null ? (
          <span className={clsx('text-sm', !article.read && 'font-semibold')}>
            {article.title}
          </span>
        ) : (
          <a
            href={article.link}
            target='_blank'
            rel='noopener noreferrer'
            onClick={open}
            onAuxClick={(event) => event.button === 1 && open()}
            className={clsx(
              'text-sm hover:underline',
              !article.read && 'font-semibold',
            )}
          >
            {article.title}
          </a>
        )}
        <span className='text-theme-text-muted text-xs'>
          {feedOf(model, article.feedUrl)?.title} ·{' '}
          {dateLabel(articleTime(article))}
        </span>
        {article.summary !== '' && (
          <p className='text-theme-text-muted line-clamp-2 text-xs'>
            {article.summary}
          </p>
        )}
      </div>
      <button
        type='button'
        aria-label={article.read ? 'Mark as unread' : 'Mark as read'}
        title={article.read ? 'Mark as unread' : 'Mark as read'}
        onClick={() => dispatch({ _tag: 'ToggleRead', id: article.id })}
        className='text-theme-text-muted hover:text-theme-text-main hover:bg-theme-hover flex h-7 w-7 shrink-0 items-center justify-center self-center rounded-md opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
      >
        {article.read ? (
          <IconCircleFilled size='0.875rem' />
        ) : (
          <IconCheck size='0.875rem' />
        )}
      </button>
    </li>
  )
}

const emptyView = (text: string) => (
  <p className='text-theme-text-muted p-10 text-center text-sm'>{text}</p>
)

const mainView = ({ model, dispatch }: Props) => {
  const articles = visibleArticles(model)
  const selection = model.selection
  const feed = selection._tag === 'Feed' ? feedOf(model, selection.url) : null
  return (
    <main className='flex min-h-0 min-w-0 flex-1 flex-col'>
      <header className='border-theme-line flex items-center gap-3 border-b px-5 py-3'>
        <div className='flex min-w-0 flex-1 flex-col'>
          <h2 className='truncate font-semibold'>
            {selectionTitle(model, selection)}
          </h2>
          {feed?.siteUrl != null && (
            <a
              href={feed.siteUrl}
              target='_blank'
              rel='noopener noreferrer'
              className='text-theme-text-muted truncate text-xs hover:underline'
            >
              {feed.siteUrl}
            </a>
          )}
          {feed?.error != null && (
            <span className='text-theme-danger text-xs'>{feed.error}</span>
          )}
        </div>
        <button
          type='button'
          onClick={() => dispatch({ _tag: 'MarkAllRead' })}
          disabled={!articles.some((article) => !article.read)}
          className={BUTTON}
        >
          <IconCheck size='0.875rem' />
          Mark all read
        </button>
        {feed != null && (
          <button
            type='button'
            onClick={() =>
              window.confirm(`Stop following ${feed.title}?`) &&
              dispatch({ _tag: 'RemoveFeed', url: feed.url })
            }
            className={BUTTON}
          >
            <IconTrash size='0.875rem' />
            Remove
          </button>
        )}
      </header>
      {model.notice !== null && (
        <div
          role='status'
          className='bg-theme-panel border-theme-line flex items-center gap-2 border-b px-5 py-2 text-xs'
        >
          <span className='flex-1'>{model.notice}</span>
          <button
            type='button'
            aria-label='Close'
            onClick={() => dispatch({ _tag: 'CloseNotice' })}
            className='hover:bg-theme-hover rounded p-0.5'
          >
            <IconX size='0.75rem' />
          </button>
        </div>
      )}
      <div className='min-h-0 flex-1 overflow-y-auto'>
        {model.load._tag === 'Loading' ? (
          emptyView('Reading your feeds…')
        ) : model.load._tag === 'Failed' ? (
          emptyView(`Could not read your feeds (${model.load.error})`)
        ) : model.feeds.length === 0 ? (
          emptyView(
            'Add a feed to start: paste the address of a feed or of a site on the left, or import an OPML file from another reader.',
          )
        ) : articles.length === 0 ? (
          emptyView(
            selection._tag === 'Unread'
              ? 'All read.'
              : model.fetching.length > 0
                ? 'Reading…'
                : 'No articles here yet.',
          )
        ) : (
          <ul>
            {articles.map((article) => (
              <span key={article.id} className='contents'>
                {articleRowView({ model, dispatch, article })}
              </span>
            ))}
          </ul>
        )}
      </div>
    </main>
  )
}

export const appView = ({ model, dispatch }: Props) => (
  <div className='flex h-full'>
    {sidebarView({ model, dispatch })}
    {mainView({ model, dispatch })}
  </div>
)
