/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
  IconAlertCircle,
  IconArticle,
  IconCheck,
  IconCircle,
  IconCircleFilled,
  IconCopy,
  IconDownload,
  IconExternalLink,
  IconInbox,
  IconList,
  IconListDetails,
  IconLoader2,
  IconMinus,
  IconPlus,
  IconRefresh,
  IconRestore,
  IconRss,
  IconSettings,
  IconTrash,
  IconTypography,
  IconUpload,
  IconX,
} from '@tabler/icons-react'
import clsx from 'clsx'
import { type Dispatcher } from 'tea-cup-fp'

import { ArticleContentMemo } from './article-content'
import { SCROLLBAR, SCROLLBAR_SMALL } from './common/style'
import {
  type Article,
  type Feed,
  articleContent,
  articleTime,
} from './common/type/feed'
import { type LayoutMsg, type NormalPanel, isFocused } from './layout/layout'
import {
  type DragHandle,
  type PanelLabel,
  dialogView,
  panelsView,
  topBarView,
} from './layout/view'
import { displayName } from './profile/profile'
import { profileContentView, profilePictureView } from './profile/view'
import {
  FONT_SIZE,
  LINE_HEIGHT,
  POSITION,
  READING_BASE_PX,
  READING_WIDTH,
  type ReadingFont,
  type ReadingMsg,
  type ReadingWidth,
  canGrow,
  canShrink,
} from './reading/reading'
import { CURRENT_SCHEMA_VERSION, formatText } from './storage/schema'
import { SNAPSHOT_VERSION } from './sync/snapshot'
import { syncDialogContentView } from './sync/view'
import {
  type ColorScheme,
  DEFAULT_THEME,
  FONT_SIZE_PX,
  THEMES,
  type ThemeMsg,
  paletteOf,
} from './theme/theme'
import {
  type AddFeedDialog,
  type Model,
  type Msg,
  type Selection,
  type SettingsTab,
} from './type'
import {
  feedOf,
  libraryOf,
  selectionTitle,
  unreadCount,
  visibleArticles,
} from './update'
import {
  APP_COMMIT,
  APP_VERSION,
  BUILD_DATE,
  type WorkerVersion,
  versionText,
} from './version'

interface Props {
  model: Model
  dispatch: Dispatcher<Msg>
}

const PANEL_LABELS: Record<NormalPanel, PanelLabel> = {
  feeds: { label: 'Feeds', icon: <IconRss size='1rem' /> },
  articles: { label: 'Articles', icon: <IconListDetails size='1rem' /> },
  content: { label: 'Reader', icon: <IconArticle size='1rem' /> },
}

// The tabs of the settings dialog, in order
const SETTINGS_TABS: { tab: SettingsTab; label: string }[] = [
  { tab: 'profile', label: 'Profile' },
  { tab: 'customize', label: 'Customize' },
]

const isSelected = (model: Model, selection: Selection) =>
  model.selection._tag === selection._tag &&
  (selection._tag !== 'Feed' ||
    (model.selection._tag === 'Feed' && model.selection.url === selection.url))

const SIDE_ROW =
  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-theme-hover'
const BUTTON =
  'border-theme-line hover:bg-theme-hover flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs disabled:opacity-50'
// The header of a panel, also the handle that drags the panel elsewhere
// (`DragHandle`)
// One height for every panel header, so their bottom lines meet across the
// page: whatever else a panel tells goes under its header
const PANEL_HEADER =
  'border-theme-line flex h-12 shrink-0 cursor-grab items-center gap-2 border-b px-4 active:cursor-grabbing'

const countView = (count: number) =>
  count > 0 && (
    <span className='text-theme-text-muted text-xs tabular-nums'>{count}</span>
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

// --- The feeds panel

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

const feedsPanelView = ({
  model,
  dispatch,
  handle,
}: Props & { handle: DragHandle }) => (
  <>
    <header {...handle} className={PANEL_HEADER}>
      <h2 className='flex-1 text-sm font-semibold'>Feeds</h2>
      <button
        type='button'
        aria-label='Add a feed'
        title='Add a feed'
        onClick={() =>
          dispatch({ _tag: 'OpenDialog', dialog: { _tag: 'AddFeed' } })
        }
        className='hover:bg-theme-hover rounded-md p-1.5'
      >
        <IconPlus size='0.875rem' />
      </button>
      <button
        type='button'
        aria-label='Refresh every feed'
        title='Refresh every feed'
        onClick={() => dispatch({ _tag: 'RefreshAll' })}
        disabled={libraryOf(model).feeds.length === 0}
        className='hover:bg-theme-hover rounded-md p-1.5 disabled:opacity-50'
      >
        <IconRefresh size='0.875rem' />
      </button>
    </header>
    <div className={clsx('flex min-h-0 flex-1 flex-col gap-3 p-2', SCROLLBAR)}>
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
      <nav aria-label='Feeds' className='flex flex-col gap-0.5'>
        {model.load._tag === 'Ready' &&
          model.load.library.feeds.length === 0 && (
            <button
              type='button'
              onClick={() =>
                dispatch({ _tag: 'OpenDialog', dialog: { _tag: 'AddFeed' } })
              }
              className={clsx(SIDE_ROW, 'text-theme-text-muted')}
            >
              <IconPlus size='0.875rem' />
              Add your first feed
            </button>
          )}
        {libraryOf(model).feeds.map((feed) => (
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
                <IconRss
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
    </div>
  </>
)

// --- The articles panel

const articleRowView = ({
  model,
  dispatch,
  article,
}: Props & { article: Article }) => {
  const selected = model.selectedArticle?.id === article.id
  return (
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
          {article.read ? (
            <IconCircle size='0.5rem' className='text-transparent' />
          ) : (
            <IconCircleFilled size='0.5rem' className='text-theme-accent' />
          )}
        </span>
        <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
          <span className={clsx('text-sm', !article.read && 'font-semibold')}>
            {article.title}
          </span>
          <span className='text-theme-text-muted text-xs'>
            {feedOf(model, article.feedUrl)?.title} ·{' '}
            {dateLabel(articleTime(article))}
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
        aria-label={article.read ? 'Mark as unread' : 'Mark as read'}
        title={article.read ? 'Mark as unread' : 'Mark as read'}
        onClick={() => dispatch({ _tag: 'ToggleRead', id: article.id })}
        className='text-theme-text-muted hover:text-theme-text-main hover:bg-theme-bg absolute top-2.5 right-2 flex h-7 w-7 items-center justify-center rounded-md opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
      >
        {article.read ? (
          <IconCircleFilled size='0.75rem' />
        ) : (
          <IconCheck size='0.875rem' />
        )}
      </button>
    </li>
  )
}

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

const articlesPanelView = ({
  model,
  dispatch,
  handle,
}: Props & { handle: DragHandle }) => {
  const articles = visibleArticles(model)
  const selection = model.selection
  const feed = selection._tag === 'Feed' ? feedOf(model, selection.url) : null
  return (
    <>
      <header {...handle} className={PANEL_HEADER}>
        <div className='flex min-w-0 flex-1 items-baseline gap-1.5'>
          <h2 className='max-w-[70%] shrink-0 truncate text-sm font-semibold'>
            {selectionTitle(model, selection)}
          </h2>
          {feed != null && feedLinkView(feed)}
        </div>
        <button
          type='button'
          aria-label='Mark all read'
          title='Mark every article here read'
          onClick={() => dispatch({ _tag: 'MarkAllRead' })}
          disabled={!articles.some((article) => !article.read)}
          className='hover:bg-theme-hover rounded-md p-1.5 disabled:opacity-50'
        >
          <IconCheck size='0.875rem' />
        </button>
        {feed != null && (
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
        {articleListView({ model, dispatch, articles })}
      </div>
    </>
  )
}

// The articles on screen, or why there are none
const articleListView = ({
  model,
  dispatch,
  articles,
}: Props & { articles: Article[] }) => {
  switch (model.load._tag) {
    case 'Loading':
      return emptyView('Reading your feeds…')
    case 'Failed':
      return emptyView(`Could not read your feeds (${model.load.error})`)
    case 'Ready':
      return model.load.library.feeds.length === 0 ? (
        emptyView(
          'No feeds yet: add one with the + of the Feeds panel, or import an OPML file from another reader.',
        )
      ) : articles.length === 0 ? (
        emptyView(
          model.selection._tag === 'Unread'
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
      )
  }
}

// --- The content panel

const contentPanelView = ({
  model,
  dispatch,
  handle,
}: Props & { handle: DragHandle }) => {
  const readingOpen = model.layout.floating.includes('reading')
  return (
    <>
      <header {...handle} className={PANEL_HEADER}>
        <h2 className='flex-1 text-sm font-semibold'>Reader</h2>
        {model.selectedArticle !== null && (
          <button
            type='button'
            aria-label='Copy the article'
            title='Copy the whole article'
            onClick={() =>
              model.selectedArticle !== null &&
              dispatch({ _tag: 'CopyArticle', id: model.selectedArticle.id })
            }
            className='hover:bg-theme-hover rounded-md p-1.5'
          >
            {model.selectedArticle.copied ? (
              <IconCheck size='0.875rem' aria-label='Copied' />
            ) : (
              <IconCopy size='0.875rem' />
            )}
          </button>
        )}
        {/* The settings of the reader belong to it: a floating panel it
            opens itself, closed like the others */}
        <button
          type='button'
          aria-label='Reading settings'
          title='Reading settings'
          aria-pressed={readingOpen}
          data-floating=''
          onClick={() =>
            dispatch({
              _tag: 'Layout',
              msg: { _tag: 'ToggleFloating', panel: 'reading' },
            })
          }
          className={clsx(
            'rounded-md p-1.5',
            readingOpen
              ? 'bg-theme-accent text-theme-bg'
              : 'hover:bg-theme-hover',
          )}
        >
          <IconTypography size='0.875rem' />
        </button>
      </header>
      {readingOpen && (
        <section
          aria-label='Reading settings'
          data-floating=''
          className='bg-theme-bg border-theme-line absolute top-14 right-3 z-20 flex w-80 max-w-[calc(100%-1.5rem)] flex-col gap-3 rounded-xl border p-4 shadow-sm'
        >
          <h2 className='text-sm font-semibold'>Reading</h2>
          {readingView({ model, dispatch })}
        </section>
      )}
      {articleView({ model })}
    </>
  )
}

// The article chosen, whole when its feed gives its content
const articleView = ({ model }: { model: Model }) => {
  const article = libraryOf(model).articles.find(
    (a) => a.id === model.selectedArticle?.id,
  )
  if (article === undefined) {
    return (
      <p className='text-theme-text-muted px-6 py-8 text-center text-sm'>
        Choose an article to read it here.
      </p>
    )
  }
  const feed = feedOf(model, article.feedUrl)
  const content = articleContent(article)
  return (
    <div className={clsx('min-h-0 flex-1', SCROLLBAR)}>
      <article
        className={clsx(
          'px-6 py-8',
          model.reading.font === 'serif' && 'reading-serif',
        )}
        style={{
          '--reading-size': `${model.reading.fontSize * READING_BASE_PX}px`,
          '--reading-leading': model.reading.lineHeight,
        }}
      >
        <div
          className='flex w-full flex-col gap-5'
          style={{
            maxWidth: `${READING_WIDTH[model.reading.width] * READING_BASE_PX}px`,
            // The room the column leaves, shared out by its position: all
            // on the right at 0, half on each side at 0.5
            // (each mode has its own position)
            marginLeft: `calc((100% - min(100%, ${READING_WIDTH[model.reading.width] * READING_BASE_PX}px)) * ${isFocused(model.layout) ? model.reading.focusPosition : model.reading.position})`,
          }}
        >
          <header className='flex flex-col gap-2'>
            <span className='text-theme-text-muted text-xs'>
              {feed?.title} · {dateLabel(articleTime(article))}
            </span>
            <h1 className='reading-title leading-tight font-semibold text-balance'>
              {article.title}
            </h1>
            {article.link !== null && (
              <a
                href={article.link}
                target='_blank'
                rel='noopener noreferrer'
                className={clsx(BUTTON, 'self-start')}
              >
                <IconExternalLink size='0.875rem' />
                Open the original
              </a>
            )}
          </header>
          {content !== '' ? (
            <ArticleContentMemo
              html={content}
              base={article.link ?? article.feedUrl}
              sentenceLines={model.reading.sentenceLines}
            />
          ) : article.summary !== '' ? (
            <p className='article-content'>{article.summary}</p>
          ) : (
            <p className='text-theme-text-muted text-sm'>
              This feed gives no text for its articles: open the original to
              read it.
            </p>
          )}
        </div>
      </article>
    </div>
  )
}

// --- The floating panels

// The settings of the reader, which change the article on screen at once
const stepperView = ({
  label,
  value,
  onLess,
  onMore,
  canLess,
  canMore,
}: {
  label: string
  value: string
  onLess: () => void
  onMore: () => void
  canLess: boolean
  canMore: boolean
}) => (
  <div className='flex items-center gap-2'>
    <span className='flex-1 text-xs'>{label}</span>
    <button
      type='button'
      aria-label={`Less ${label.toLowerCase()}`}
      onClick={onLess}
      disabled={!canLess}
      className={BUTTON}
    >
      <IconMinus size='0.75rem' />
    </button>
    <span className='w-12 text-center text-xs tabular-nums'>{value}</span>
    <button
      type='button'
      aria-label={`More ${label.toLowerCase()}`}
      onClick={onMore}
      disabled={!canMore}
      className={BUTTON}
    >
      <IconPlus size='0.75rem' />
    </button>
  </div>
)

// A choice of a few, as a row of buttons, the one chosen solid
const choiceView = <A extends string>({
  label,
  options,
  value,
  onChoose,
}: {
  label: string
  options: { value: A; label: string }[]
  value: A
  onChoose: (value: A) => void
}) => (
  <div className='flex items-center gap-2'>
    <span className='flex-1 text-xs'>{label}</span>
    <div role='radiogroup' aria-label={label} className='flex gap-1'>
      {options.map((option) => (
        <button
          key={option.value}
          type='button'
          role='radio'
          aria-checked={option.value === value}
          onClick={() => onChoose(option.value)}
          className={clsx(
            'rounded-md border px-2 py-1 text-xs',
            option.value === value
              ? 'bg-theme-accent text-theme-bg border-transparent'
              : 'border-theme-line hover:bg-theme-hover',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  </div>
)

// Where the column sits, as a slider from the left edge to the right one;
// a double click or the reset button beside it puts it back in the middle
const positionView = ({
  label,
  position,
  onChange,
}: {
  label: string
  position: number
  onChange: (position: number) => void
}) => (
  <div className='flex items-center gap-2'>
    <label htmlFor='reading-position' className='flex-1 text-xs'>
      {label}
    </label>
    <span aria-hidden='true' className='text-theme-text-muted text-xs'>
      Left
    </span>
    <input
      id='reading-position'
      type='range'
      min={POSITION.min}
      max={POSITION.max}
      step={POSITION.step}
      value={position}
      title='Double click to put it back in the middle'
      aria-valuetext={
        position === 0.5
          ? 'Middle'
          : `${Math.round(Math.abs(position - 0.5) * 200)}% to the ${position < 0.5 ? 'left' : 'right'}`
      }
      onChange={(event) => onChange(Number(event.target.value))}
      onDoubleClick={() => onChange(0.5)}
      // The slider takes the room the row has left
      className='accent-theme-accent w-28 min-w-0 shrink cursor-pointer'
    />
    <span aria-hidden='true' className='text-theme-text-muted text-xs'>
      Right
    </span>
    <button
      type='button'
      aria-label={`Reset ${label.toLowerCase()} to the middle`}
      title='Back to the middle'
      onClick={() => onChange(0.5)}
      disabled={position === 0.5}
      className='hover:bg-theme-hover text-theme-text-muted rounded-md p-1 disabled:opacity-30'
    >
      <IconRestore size='0.875rem' />
    </button>
  </div>
)

const readingView = ({ model, dispatch }: Props) => {
  const reading = model.reading
  const send = (msg: ReadingMsg) => dispatch({ _tag: 'Reading', msg })
  return (
    <div className='flex flex-col gap-3'>
      {stepperView({
        label: 'Text size',
        value: `${Math.round(reading.fontSize * 100)}%`,
        onLess: () => send({ _tag: 'FontSizeBy', step: -1 }),
        onMore: () => send({ _tag: 'FontSizeBy', step: 1 }),
        canLess: canShrink(reading.fontSize, FONT_SIZE),
        canMore: canGrow(reading.fontSize, FONT_SIZE),
      })}
      {stepperView({
        label: 'Line spacing',
        value: reading.lineHeight.toFixed(1),
        onLess: () => send({ _tag: 'LineHeightBy', step: -1 }),
        onMore: () => send({ _tag: 'LineHeightBy', step: 1 }),
        canLess: canShrink(reading.lineHeight, LINE_HEIGHT),
        canMore: canGrow(reading.lineHeight, LINE_HEIGHT),
      })}
      {choiceView<ReadingWidth>({
        label: 'Width',
        options: [
          { value: 'narrow', label: 'Narrow' },
          { value: 'medium', label: 'Medium' },
          { value: 'wide', label: 'Wide' },
        ],
        value: reading.width,
        onChoose: (width) => send({ _tag: 'SetWidth', width }),
      })}
      {/* Each mode has its own position: the one of the mode on screen */}
      {positionView({
        label: isFocused(model.layout) ? 'Position (focus)' : 'Position',
        position: isFocused(model.layout)
          ? reading.focusPosition
          : reading.position,
        onChange: (position) =>
          send({
            _tag: 'SetPosition',
            position,
            focus: isFocused(model.layout),
          }),
      })}
      {choiceView<ReadingFont>({
        label: 'Font',
        options: [
          { value: 'sans', label: 'Sans' },
          { value: 'serif', label: 'Serif' },
        ],
        value: reading.font,
        onChoose: (font) => send({ _tag: 'SetFont', font }),
      })}
      {choiceView<'flow' | 'lines'>({
        label: 'Sentences',
        options: [
          { value: 'flow', label: 'Flowing' },
          { value: 'lines', label: 'One per line' },
        ],
        value: reading.sentenceLines ? 'lines' : 'flow',
        onChoose: (value) =>
          send({ _tag: 'SetSentenceLines', on: value === 'lines' }),
      })}
      <button
        type='button'
        onClick={() => send({ _tag: 'Reset' })}
        className={clsx(BUTTON, 'self-center')}
      >
        Reset
      </button>
    </div>
  )
}

// The color theme of the page: a tile for each theme, in its own colors
// for the scheme on screen, and the scheme (auto follows the system)
const themeView = ({ model, dispatch }: Props) => {
  const send = (msg: ThemeMsg) => dispatch({ _tag: 'Theme', msg })
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  return (
    <div className='flex flex-col gap-3'>
      <div
        role='radiogroup'
        aria-label='Theme'
        className='grid grid-cols-3 gap-2'
      >
        {THEMES.map((theme) => {
          const palette = paletteOf(
            { theme: theme.id, scheme: model.theme.scheme },
            systemDark,
          )
          const picked = theme.id === model.theme.theme
          return (
            <button
              key={theme.id}
              type='button'
              role='radio'
              aria-checked={picked}
              onClick={() => send({ _tag: 'SetTheme', theme: theme.id })}
              style={{
                backgroundColor: palette.bg,
                color: palette['text-main'],
                borderColor: picked ? palette.accent : palette.line,
              }}
              className={clsx(
                'flex flex-col items-center gap-1 rounded-xl py-3',
                picked ? 'border-2' : 'border',
              )}
            >
              <span className='text-xl font-semibold'>Aa</span>
              <span
                className='text-xs'
                style={{ color: palette['text-muted'] }}
              >
                {theme.name}
              </span>
            </button>
          )
        })}
      </div>
      {choiceView<ColorScheme>({
        label: 'Appearance',
        options: [
          { value: 'auto', label: 'Auto' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ],
        value: model.theme.scheme,
        onChoose: (scheme) => send({ _tag: 'SetScheme', scheme }),
      })}
      {stepperView({
        label: 'Font size',
        value: `${model.theme.fontSize}px`,
        onLess: () =>
          send({ _tag: 'SetFontSize', size: model.theme.fontSize - 1 }),
        onMore: () =>
          send({ _tag: 'SetFontSize', size: model.theme.fontSize + 1 }),
        canLess: model.theme.fontSize > FONT_SIZE_PX.min,
        canMore: model.theme.fontSize < FONT_SIZE_PX.max,
      })}
      <p className='text-theme-text-muted text-xs'>
        The size of the text of the app, which the rest of it follows. The
        reader has its own, in the Aa of its header.
      </p>
      <button
        type='button'
        onClick={() => send({ _tag: 'Reset' })}
        disabled={
          model.theme.theme === DEFAULT_THEME.theme &&
          model.theme.scheme === DEFAULT_THEME.scheme &&
          model.theme.fontSize === DEFAULT_THEME.fontSize
        }
        className={clsx(BUTTON, 'self-center')}
      >
        Reset
      </button>
    </div>
  )
}

// A part of a tab of the settings, under its own heading; a line between
// the parts keeps them from blending together (`divide-y` of the tab)
const settingsSectionView = ({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) => (
  <section className='-mx-5 flex flex-col gap-2 px-5 py-5 first:pt-0 last:pb-0'>
    <h3 className='text-sm font-semibold'>{title}</h3>
    {children}
  </section>
)

// What is yours and goes with you: who this reader is, your feeds as a
// file, and sync
const profileView = ({ model, dispatch }: Props) => (
  <div className='divide-theme-line flex flex-col divide-y'>
    {settingsSectionView({
      title: 'Profile',
      children: profileContentView({
        model: model.profile,
        dispatch: (msg) => dispatch({ _tag: 'Profile', msg }),
      }),
    })}
    {settingsSectionView({
      title: 'Import and export',
      children: transferView({ model, dispatch }),
    })}
    {settingsSectionView({
      title: 'Sync',
      children: (
        <>
          <p className='text-theme-text-muted text-xs'>
            Your feeds and what you have read, on all your devices.
          </p>
          {syncDialogContentView({
            model: model.sync,
            dispatch: (msg) => dispatch({ _tag: 'Sync', msg }),
            onSyncNow: () => dispatch({ _tag: 'SyncNow' }),
          })}
        </>
      ),
    })}
    {settingsSectionView({ title: 'About', children: aboutView(model) })}
  </div>
)

// A line of the About section: what, then which release or format
const aboutRowView = (label: string, value: React.ReactNode) => (
  <p className='text-xs'>
    <span className='text-theme-text-muted'>{label}:</span> {value}
  </p>
)

const workerVersionText = (worker: WorkerVersion): string => {
  switch (worker._tag) {
    case 'Unknown':
    case 'Loading':
      return 'Checking…'
    case 'Known':
      return versionText(worker.deployed.version, worker.deployed.commit)
    case 'Unreachable':
      return 'Cannot be reached'
  }
}

// Which releases run, and the formats of the stored data
const aboutView = (model: Model) => (
  <div className='flex flex-col gap-1.5'>
    {aboutRowView(
      'App version',
      `${versionText(APP_VERSION, APP_COMMIT)}, built ${new Date(BUILD_DATE).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}`,
    )}
    {aboutRowView('App data format', formatText(CURRENT_SCHEMA_VERSION))}
    {aboutRowView('Worker version', workerVersionText(model.workerVersion))}
    {aboutRowView('Worker data format', formatText(SNAPSHOT_VERSION))}
  </div>
)

const transferView = ({ model, dispatch }: Props) => (
  <div className='flex flex-col gap-2'>
    <p className='text-theme-text-muted text-xs'>
      Move your feeds as an OPML file, which every reader can export (in
      NetNewsWire: File, Export Subscriptions) and import.
    </p>
    <div className='flex gap-1.5'>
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
        disabled={libraryOf(model).feeds.length === 0}
        className={BUTTON}
      >
        <IconDownload size='0.875rem' />
        Export
      </button>
    </div>
  </div>
)

// --- The page

// The form of a new feed, in its dialog
const addFeedDialogView = ({
  dispatch,
  form,
}: Pick<Props, 'dispatch'> & { form: AddFeedDialog }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  return dialogView({
    title: 'Add a feed',
    description: 'The address of a feed, or of a site that has one.',
    onClose: close,
    children: (
      <form
        className='flex flex-col gap-3'
        onSubmit={(event) => {
          event.preventDefault()
          dispatch({ _tag: 'AddSubmitted' })
        }}
      >
        <input
          type='text'
          inputMode='url'
          autoComplete='off'
          // The dialog opens to type in it
          autoFocus
          aria-label='The address of a feed or a site'
          placeholder='example.com/feed'
          value={form.url}
          onChange={(event) =>
            dispatch({ _tag: 'AddUrlChanged', url: event.target.value })
          }
          className='border-theme-line focus:border-theme-text-muted rounded-md border bg-transparent px-3 py-2 text-sm outline-none'
        />
        {form.adding._tag === 'Failed' && (
          <p className='text-theme-danger text-center text-xs'>
            {form.adding.error}
          </p>
        )}
        <div className='flex justify-center gap-2'>
          <button type='button' onClick={close} className={BUTTON}>
            Cancel
          </button>
          <button
            type='submit'
            disabled={form.adding._tag === 'Adding'}
            className={BUTTON}
          >
            <IconPlus size='0.875rem' />
            {form.adding._tag === 'Adding' ? 'Adding…' : 'Add'}
          </button>
        </div>
      </form>
    ),
  })
}

const removeFeedDialogView = ({
  model,
  dispatch,
  url,
}: Props & { url: string }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  return dialogView({
    title: 'Stop following this feed?',
    description: `${feedOf(model, url)?.title ?? 'This feed'} and its articles will be removed from this device.`,
    onClose: close,
    actions: (
      <>
        <button type='button' onClick={close} className={BUTTON}>
          Keep it
        </button>
        <button
          type='button'
          // The answer that changes something waits for a choice, so the
          // dialog opens on it
          autoFocus
          onClick={() => dispatch({ _tag: 'RemoveFeed', url })}
          className={clsx(BUTTON, 'text-theme-danger')}
        >
          <IconTrash size='0.875rem' />
          Remove
        </button>
      </>
    ),
  })
}

// What a tab of the settings holds
const settingsTabView = ({
  model,
  dispatch,
  tab,
}: Props & { tab: SettingsTab }) => {
  switch (tab) {
    case 'customize':
      return themeView({ model, dispatch })
    case 'profile':
      return profileView({ model, dispatch })
  }
}

// The settings of the app: the profile (who this reader is, import and
// export, and sync) and the theme, a tab each
const settingsDialogView = ({
  model,
  dispatch,
  tab,
}: Props & { tab: SettingsTab }) =>
  dialogView({
    title: 'Settings',
    wide: true,
    closeButton: true,
    onClose: () => dispatch({ _tag: 'CloseDialog' }),
    children: (
      <div className='flex flex-col gap-4'>
        <div
          role='tablist'
          aria-label='Settings'
          className='bg-theme-panel flex gap-1 rounded-lg p-1'
        >
          {SETTINGS_TABS.map((each) => (
            <button
              key={each.tab}
              type='button'
              role='tab'
              aria-selected={each.tab === tab}
              onClick={() =>
                dispatch({ _tag: 'ShowSettingsTab', tab: each.tab })
              }
              // The same weight chosen or not, and on one line: a bolder
              // label grew wider and wrapped, and the tab grew taller
              className={clsx(
                'flex-1 rounded-md px-2 py-1.5 text-xs whitespace-nowrap',
                each.tab === tab
                  ? 'bg-theme-accent text-theme-bg'
                  : 'hover:bg-theme-hover',
              )}
            >
              {each.label}
            </button>
          ))}
        </div>
        {/* One height for every tab, so the dialog keeps its size when the
            tab changes: the height of the Profile tab with sync off, the
            tallest but for sync turned on, which scrolls inside */}
        <div
          role='tabpanel'
          aria-label={tab}
          // As wide as the dialog, so the line under the tabs and the lines
          // between the parts of a tab run from edge to edge
          className={clsx(
            'border-theme-line -mx-5 -mb-5 h-[min(46rem,78dvh)] border-t px-5 py-5',
            SCROLLBAR_SMALL,
          )}
        >
          {settingsTabView({ model, dispatch, tab })}
        </div>
      </div>
    ),
  })

const dialogOf = ({ model, dispatch }: Props) => {
  switch (model.dialog?._tag) {
    case undefined:
      return null
    case 'Settings':
      return settingsDialogView({ model, dispatch, tab: model.dialog.tab })
    case 'AddFeed':
      return addFeedDialogView({ dispatch, form: model.dialog })
    case 'RemoveFeed':
      return removeFeedDialogView({ model, dispatch, url: model.dialog.url })
  }
}

export const appView = ({ model, dispatch }: Props) => {
  const layoutDispatch = (msg: LayoutMsg) => dispatch({ _tag: 'Layout', msg })
  return (
    <div className='flex h-full flex-col'>
      {topBarView({
        model: model.layout,
        dispatch: layoutDispatch,
        labels: PANEL_LABELS,
        actions: (
          // The profile of this reader opens the settings, whose first tab
          // it is
          <button
            type='button'
            aria-label={`Settings of ${displayName(model.profile)}`}
            title='Settings: profile, import and export, sync, and customize the look'
            onClick={() =>
              dispatch({
                _tag: 'OpenDialog',
                dialog: { _tag: 'Settings', tab: 'profile' },
              })
            }
            className={clsx(
              'flex h-8 max-w-48 items-center gap-2 rounded-md pr-2 pl-1',
              model.dialog?._tag === 'Settings'
                ? 'bg-theme-hover'
                : 'hover:bg-theme-hover',
            )}
          >
            {/* "Settings" until the settings are opened once, then the
                profile; a phone shows the icon or picture alone */}
            {model.profile.introduced ? (
              profilePictureView({ seed: model.profile.seed, size: '1.5rem' })
            ) : (
              <IconSettings size='1rem' className='mx-1 shrink-0' />
            )}
            <span className='hidden truncate text-xs font-medium sm:inline'>
              {model.profile.introduced
                ? displayName(model.profile)
                : 'Settings'}
            </span>
          </button>
        ),
      })}
      {model.outdated &&
        dialogView({
          title: 'This page is out of date',
          description:
            'The reader was updated in another tab. Reload to keep going: until then, nothing more is saved here.',
          // It cannot be closed: the page is of no more use until reloaded
          onClose: () => undefined,
          actions: (
            <button
              type='button'
              autoFocus
              onClick={() => dispatch({ _tag: 'ReloadPage' })}
              className={BUTTON}
            >
              <IconRefresh size='0.875rem' />
              Reload
            </button>
          ),
        })}
      {model.notice !== null && (
        <div
          role='status'
          className='bg-theme-panel border-theme-line flex items-center gap-2 border-b px-4 py-2 text-xs'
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
      <div className='relative min-h-0 flex-1'>
        {panelsView({
          model: model.layout,
          dispatch: layoutDispatch,
          render: (panel, handle) =>
            panel === 'feeds'
              ? feedsPanelView({ model, dispatch, handle })
              : panel === 'articles'
                ? articlesPanelView({ model, dispatch, handle })
                : contentPanelView({ model, dispatch, handle }),
        })}
      </div>
      {dialogOf({ model, dispatch })}
    </div>
  )
}
