/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
  IconAlertCircle,
  IconArticle,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconCircle,
  IconCircleFilled,
  IconCopy,
  IconDots,
  IconDownload,
  IconEdit,
  IconExternalLink,
  IconFolder,
  IconFolderOpen,
  IconFolderPlus,
  IconInbox,
  IconList,
  IconListDetails,
  IconLoader2,
  IconPlus,
  IconRefresh,
  IconRss,
  IconSettings,
  IconTrash,
  IconTypography,
  IconUpload,
  IconX,
} from '@tabler/icons-react'
import clsx from 'clsx'
import { ArticleContentMemo } from 'reader-ui/article-content'
import { type LayoutMsg, isFocused } from 'reader-ui/layout/layout'
import {
  type DragHandle,
  type PanelLabel,
  dialogView,
  panelsView,
  topBarView,
} from 'reader-ui/layout/view'
import { displayName } from 'reader-ui/profile/profile'
import { profileContentView, profilePictureView } from 'reader-ui/profile/view'
import { READING_BASE_PX, READING_WIDTH } from 'reader-ui/reading/reading'
import {
  aboutRowView,
  readingView,
  settingsDialogShellView,
  settingsSectionView,
  themeView,
} from 'reader-ui/settings/view'
import { SCROLLBAR } from 'reader-ui/style'
import { type Dispatcher } from 'tea-cup-fp'

import { APP_NAME, LAYOUT, type NormalPanel } from './app'
import {
  type Article,
  type Feed,
  type Folder,
  articleContent,
  articleTime,
} from './common/type/feed'
import { logoView } from './logo'
import { CURRENT_SCHEMA_VERSION, formatText } from './storage/schema'
import { SNAPSHOT_VERSION } from './sync/snapshot'
import { syncDialogContentView } from './sync/view'
import {
  type AddFeedDialog,
  type FolderTarget,
  type Model,
  type Msg,
  type NameFolderDialog,
  type Selection,
  type SettingsTab,
} from './type'
import {
  feedDragOf,
  feedOf,
  feedsIn,
  folderOf,
  folderOfFeed,
  folderUnreadCount,
  libraryOf,
  menuOf,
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

const isSelected = (model: Model, selection: Selection): boolean => {
  switch (selection._tag) {
    case 'All':
    case 'Unread':
      return model.selection._tag === selection._tag
    case 'Feed':
      return (
        model.selection._tag === 'Feed' && model.selection.url === selection.url
      )
    case 'Folder':
      return (
        model.selection._tag === 'Folder' && model.selection.id === selection.id
      )
  }
}

const SIDE_ROW =
  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-theme-hover'
// The button that opens the menu of a row, over the end of the row: shown on
// hover, while its menu is open, and always on a phone (no hover there)
const ROW_MENU_BUTTON =
  'text-theme-text-muted hover:text-theme-text-main bg-theme-hover absolute top-1/2 right-1 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100'
const MENU_ITEM =
  'hover:bg-theme-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs'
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
  className,
}: Props & {
  selection: Selection
  icon: React.ReactNode
  label: string
  count: number
  detail?: React.ReactNode
  className?: string
}) => (
  <button
    type='button'
    aria-current={isSelected(model, selection) ? 'page' : undefined}
    onClick={() => dispatch({ _tag: 'Select', selection })}
    className={clsx(
      SIDE_ROW,
      isSelected(model, selection) && 'bg-theme-hover font-medium',
      className,
    )}
  >
    {icon}
    <span className='min-w-0 flex-1 truncate'>{label}</span>
    {detail}
    {countView(count)}
  </button>
)

// What a feed dragged over a place would be dropped into: the handlers of
// a drop place, for a feed dragged in this panel only
const dropTargetProps = ({ model, dispatch }: Props, target: FolderTarget) => ({
  onDragOver: (event: React.DragEvent) => {
    const drag = feedDragOf(model)
    if (drag === null) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (drag.over?.folderId !== target.folderId) {
      dispatch({ _tag: 'FeedDragOver', over: target })
    }
  },
  onDrop: (event: React.DragEvent) => {
    if (feedDragOf(model) === null) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    dispatch({ _tag: 'FeedDropped', target })
  },
})

// While a feed of a folder is dragged, a place to drop it out of any folder
// that is always there, even when every feed is in a folder and the list
// fills the panel
const noFolderDropView = (model: Model) => {
  const drag = feedDragOf(model)
  const dragged = drag === null ? undefined : feedOf(model, drag.url)
  return (
    dragged !== undefined &&
    folderOfFeed(libraryOf(model), dragged) !== null && (
      <p
        className={clsx(
          // Kept in sight at the bottom of a long list
          'text-theme-text-muted border-theme-line sticky bottom-0 flex items-center gap-2 rounded-md border border-dashed px-2 py-1.5 text-sm',
          isDropTarget(model, null) ? 'bg-theme-hover' : 'bg-theme-bg',
        )}
      >
        <IconRss size='0.875rem' className='shrink-0' />
        No folder
      </p>
    )
  )
}

const isDropTarget = (model: Model, folderId: string | null) =>
  feedDragOf(model)?.over?.folderId === folderId

// The menu of a row of the Feeds panel, under its button
const rowMenuView = ({
  label,
  open,
  onToggle,
  children,
}: {
  label: string
  open: boolean
  onToggle: () => void
  children: React.ReactNode
}) => (
  <div data-menu='' className='contents'>
    <button
      type='button'
      aria-label={label}
      title={label}
      aria-haspopup='menu'
      aria-expanded={open}
      onClick={onToggle}
      className={clsx(ROW_MENU_BUTTON, open ? 'opacity-100' : 'opacity-0')}
    >
      <IconDots size='0.875rem' />
    </button>
    {open && (
      <div
        role='menu'
        aria-label={label}
        className='bg-theme-bg border-theme-line absolute top-full right-1 z-30 flex w-52 flex-col gap-0.5 rounded-lg border p-1 shadow-sm'
      >
        {children}
      </div>
    )}
  </div>
)

const feedMenuView = ({ model, dispatch, feed }: Props & { feed: Feed }) => {
  const library = libraryOf(model)
  const current = folderOfFeed(library, feed)
  const moveItem = (folderId: string | null, label: string) => (
    <button
      key={folderId ?? ''}
      type='button'
      role='menuitemradio'
      aria-checked={current === folderId}
      disabled={current === folderId}
      onClick={() => dispatch({ _tag: 'MoveFeed', url: feed.url, folderId })}
      className={clsx(MENU_ITEM, 'disabled:text-theme-text-muted')}
    >
      {current === folderId ? (
        <IconCheck size='0.875rem' className='shrink-0' />
      ) : folderId === null ? (
        <IconRss size='0.875rem' className='shrink-0' />
      ) : (
        <IconFolder size='0.875rem' className='shrink-0' />
      )}
      <span className='min-w-0 flex-1 truncate'>{label}</span>
    </button>
  )
  return (
    <>
      <p className='text-theme-text-muted px-2 pt-1 pb-0.5 text-xs'>Move to</p>
      {library.folders.map((folder) => moveItem(folder.id, folder.name))}
      {moveItem(null, 'No folder')}
      <div className='bg-theme-line h-px shrink-0' role='separator' />
      <button
        type='button'
        role='menuitem'
        onClick={() =>
          dispatch({
            _tag: 'OpenDialog',
            dialog: { _tag: 'RemoveFeed', url: feed.url },
          })
        }
        className={clsx(MENU_ITEM, 'text-theme-danger')}
      >
        <IconTrash size='0.875rem' className='shrink-0' />
        Stop following
      </button>
    </>
  )
}

const folderMenuView = ({ dispatch, folder }: Props & { folder: Folder }) => (
  <>
    <button
      type='button'
      role='menuitem'
      onClick={() =>
        dispatch({
          _tag: 'OpenDialog',
          dialog: { _tag: 'RenameFolder', id: folder.id },
        })
      }
      className={MENU_ITEM}
    >
      <IconEdit size='0.875rem' className='shrink-0' />
      Rename
    </button>
    <button
      type='button'
      role='menuitem'
      onClick={() =>
        dispatch({
          _tag: 'OpenDialog',
          dialog: { _tag: 'RemoveFolder', id: folder.id },
        })
      }
      className={clsx(MENU_ITEM, 'text-theme-danger')}
    >
      <IconTrash size='0.875rem' className='shrink-0' />
      Delete
    </button>
  </>
)

// A feed in the Feeds panel: dragged onto a folder (unless the layout is
// locked), with its menu at its end
const feedRowView = ({
  model,
  dispatch,
  feed,
  inFolder,
}: Props & { feed: Feed; inFolder: boolean }) => {
  const menu = menuOf(model)
  const menuOpen = menu?._tag === 'Feed' && menu.url === feed.url
  return (
    <div
      className={clsx(
        'group relative',
        feedDragOf(model)?.url === feed.url && 'opacity-50',
      )}
      draggable={!model.layout.locked}
      onDragStart={(event) => {
        event.stopPropagation()
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', feed.title)
        dispatch({ _tag: 'FeedDragStart', url: feed.url })
      }}
      onDragEnd={() => dispatch({ _tag: 'FeedDragEnd' })}
    >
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
          <IconRss size='0.875rem' className='text-theme-text-muted shrink-0' />
        ),
        label: feed.title,
        count: unreadCount(model, feed.url),
        detail: feed.error !== null && (
          <span title={feed.error} className='text-theme-danger shrink-0'>
            <IconAlertCircle size='0.875rem' aria-label={feed.error} />
          </span>
        ),
        className: inFolder ? 'pl-7' : undefined,
      })}
      {rowMenuView({
        label: `Menu of ${feed.title}`,
        open: menuOpen,
        onToggle: () =>
          dispatch(
            menuOpen
              ? { _tag: 'CloseMenu' }
              : { _tag: 'OpenMenu', menu: { _tag: 'Feed', url: feed.url } },
          ),
        children: feedMenuView({ model, dispatch, feed }),
      })}
    </div>
  )
}

// A folder: its row opens and closes it and selects it, a feed dragged onto
// it goes in, and its feeds follow when it is open
const folderView = ({
  model,
  dispatch,
  folder,
}: Props & { folder: Folder }) => {
  const open = !model.closedFolders.includes(folder.id)
  const menu = menuOf(model)
  const menuOpen = menu?._tag === 'Folder' && menu.id === folder.id
  const feeds = feedsIn(libraryOf(model), folder.id)
  return (
    <div
      role='group'
      aria-label={folder.name}
      className='flex flex-col gap-0.5'
      {...dropTargetProps({ model, dispatch }, { folderId: folder.id })}
    >
      <div
        className={clsx(
          'group relative flex items-center rounded-md',
          isDropTarget(model, folder.id) &&
            'bg-theme-hover outline-theme-text-muted outline-1 outline-dashed',
        )}
      >
        <button
          type='button'
          aria-label={open ? `Close ${folder.name}` : `Open ${folder.name}`}
          title={open ? 'Close the folder' : 'Open the folder'}
          aria-expanded={open}
          onClick={() => dispatch({ _tag: 'ToggleFolder', id: folder.id })}
          className='text-theme-text-muted hover:bg-theme-hover hover:text-theme-text-main shrink-0 rounded-md p-1'
        >
          {open ? (
            <IconChevronDown size='0.875rem' />
          ) : (
            <IconChevronRight size='0.875rem' />
          )}
        </button>
        {sideRowView({
          model,
          dispatch,
          selection: { _tag: 'Folder', id: folder.id },
          icon: open ? (
            <IconFolderOpen
              size='0.875rem'
              className='text-theme-text-muted shrink-0'
            />
          ) : (
            <IconFolder
              size='0.875rem'
              className='text-theme-text-muted shrink-0'
            />
          ),
          label: folder.name,
          count: folderUnreadCount(model, folder.id),
          className: 'pl-1',
        })}
        {rowMenuView({
          label: `Menu of the folder ${folder.name}`,
          open: menuOpen,
          onToggle: () =>
            dispatch(
              menuOpen
                ? { _tag: 'CloseMenu' }
                : {
                    _tag: 'OpenMenu',
                    menu: { _tag: 'Folder', id: folder.id },
                  },
            ),
          children: folderMenuView({ model, dispatch, folder }),
        })}
      </div>
      {open &&
        feeds.map((feed) => (
          <span key={feed.url} className='contents'>
            {feedRowView({ model, dispatch, feed, inFolder: true })}
          </span>
        ))}
      {open && feeds.length === 0 && (
        <p className='text-theme-text-muted py-1 pl-7 text-xs'>
          Drag a feed here, or move one from its menu.
        </p>
      )}
    </div>
  )
}

const feedsPanelView = ({
  model,
  dispatch,
  handle,
}: Props & { handle: DragHandle }) => {
  const library = libraryOf(model)
  return (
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
          aria-label='New folder'
          title='New folder'
          onClick={() =>
            dispatch({ _tag: 'OpenDialog', dialog: { _tag: 'NewFolder' } })
          }
          className='hover:bg-theme-hover rounded-md p-1.5'
        >
          <IconFolderPlus size='0.875rem' />
        </button>
        <button
          type='button'
          aria-label='Refresh every feed'
          title='Refresh every feed'
          onClick={() => dispatch({ _tag: 'RefreshAll' })}
          disabled={library.feeds.length === 0}
          className='hover:bg-theme-hover rounded-md p-1.5 disabled:opacity-50'
        >
          <IconRefresh size='0.875rem' />
        </button>
      </header>
      {/* A feed dropped anywhere here outside a folder goes out of its
          folder */}
      <div
        className={clsx('flex min-h-0 flex-1 flex-col gap-3 p-2', SCROLLBAR)}
        {...dropTargetProps({ model, dispatch }, { folderId: null })}
      >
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
        {/* The folders first, then the feeds in none */}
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
          {library.folders.map((folder) => (
            <span key={folder.id} className='contents'>
              {folderView({ model, dispatch, folder })}
            </span>
          ))}
          {feedsIn(library, null).map((feed) => (
            <span key={feed.url} className='contents'>
              {feedRowView({ model, dispatch, feed, inFolder: false })}
            </span>
          ))}
          {noFolderDropView(model)}
        </nav>
      </div>
    </>
  )
}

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
          {readingView({
            reading: model.reading,
            focused: isFocused(model.layout),
            send: (msg) => dispatch({ _tag: 'Reading', msg }),
          })}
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
          '--reading-size': `${model.reading.fontSize}px`,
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

// What is yours and goes with you: who this reader is, your feeds as a
// file, and sync
const profileView = ({ model, dispatch }: Props) => (
  <div className='divide-theme-line flex flex-col divide-y'>
    {settingsSectionView({
      title: 'Profile',
      children: profileContentView({
        model: model.profile,
        dispatch: (msg) => dispatch({ _tag: 'Profile', msg }),
        appName: APP_NAME,
        hint: 'Shown in the title of the page and in the name of an exported file, to tell your readers apart (one for work, one for personal).',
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

// The name of a new folder, or of one renamed, in its dialog
const nameFolderDialogView = ({
  dispatch,
  form,
}: Pick<Props, 'dispatch'> & { form: NameFolderDialog }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  return dialogView({
    title: form.id === null ? 'New folder' : 'Rename the folder',
    description:
      form.id === null
        ? 'Drag feeds into it, or move them from their menu.'
        : 'Its feeds stay in it.',
    onClose: close,
    children: (
      <form
        className='flex flex-col gap-3'
        onSubmit={(event) => {
          event.preventDefault()
          dispatch({ _tag: 'FolderSubmitted' })
        }}
      >
        <input
          type='text'
          autoComplete='off'
          // The dialog opens to type in it
          autoFocus
          aria-label='The name of the folder'
          placeholder='News'
          value={form.name}
          onChange={(event) =>
            dispatch({ _tag: 'FolderNameChanged', name: event.target.value })
          }
          className='border-theme-line focus:border-theme-text-muted rounded-md border bg-transparent px-3 py-2 text-sm outline-none'
        />
        {form.error !== null && (
          <p className='text-theme-danger text-center text-xs'>{form.error}</p>
        )}
        <div className='flex justify-center gap-2'>
          <button type='button' onClick={close} className={BUTTON}>
            Cancel
          </button>
          <button type='submit' className={BUTTON}>
            {form.id === null ? (
              <IconFolderPlus size='0.875rem' />
            ) : (
              <IconEdit size='0.875rem' />
            )}
            {form.id === null ? 'Create' : 'Rename'}
          </button>
        </div>
      </form>
    ),
  })
}

const removeFolderDialogView = ({
  model,
  dispatch,
  id,
}: Props & { id: string }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  return dialogView({
    title: 'Delete this folder?',
    description: `${folderOf(model, id)?.name ?? 'This folder'} goes; its feeds stay, out of any folder.`,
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
          onClick={() => dispatch({ _tag: 'RemoveFolder', id })}
          className={clsx(BUTTON, 'text-theme-danger')}
        >
          <IconTrash size='0.875rem' />
          Delete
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
      return themeView({
        theme: model.theme,
        send: (msg) => dispatch({ _tag: 'Theme', msg }),
      })
    case 'profile':
      return profileView({ model, dispatch })
  }
}

// The settings of the app: the profile (who this reader is, import and
// export, and sync) and the customizing of its look, a tab each
const settingsDialogView = ({
  model,
  dispatch,
  tab,
}: Props & { tab: SettingsTab }) =>
  settingsDialogShellView({
    tabs: SETTINGS_TABS,
    current: tab,
    onTab: (each) => dispatch({ _tag: 'ShowSettingsTab', tab: each }),
    onClose: () => dispatch({ _tag: 'CloseDialog' }),
    content: settingsTabView({ model, dispatch, tab }),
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
    case 'NameFolder':
      return nameFolderDialogView({ dispatch, form: model.dialog })
    case 'RemoveFolder':
      return removeFolderDialogView({ model, dispatch, id: model.dialog.id })
  }
}

export const appView = ({ model, dispatch }: Props) => {
  const layoutDispatch = (msg: LayoutMsg<NormalPanel>) =>
    dispatch({ _tag: 'Layout', msg })
  return (
    <div className='flex h-full flex-col'>
      {topBarView({
        model: model.layout,
        dispatch: layoutDispatch,
        config: LAYOUT,
        labels: PANEL_LABELS,
        logo: logoView(),
        actions: (
          // The profile of this reader opens the settings, whose first tab
          // it is
          <button
            type='button'
            aria-label={`Settings of ${displayName(model.profile, APP_NAME)}`}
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
                ? displayName(model.profile, APP_NAME)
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
          config: LAYOUT,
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
