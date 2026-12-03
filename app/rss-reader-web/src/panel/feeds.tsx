/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways, NullableEq } from '@rinn7e/tea-cup-prelude'
import {
  IconAlertCircle,
  IconCheck,
  IconDots,
  IconEdit,
  IconFolder,
  IconFolderPlus,
  IconInbox,
  IconList,
  IconLoader2,
  IconPlus,
  IconRefresh,
  IconRss,
  IconTrash,
} from '@tabler/icons-react'
import clsx from 'clsx'
import * as A from 'fp-ts/Array'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { memo } from 'react'
import { folderRowView } from 'reader-ui/folder'
import { type DragHandle, DragHandleEq } from 'reader-ui/layout/view'
import { SCROLLBAR } from 'reader-ui/style'
import { TooltipTrigger, tip } from 'reader-ui/tooltip/view'
import { unreadCountView } from 'reader-ui/unread'
import { type Dispatcher } from 'tea-cup-fp'

import { type Feed, FeedEq, type Folder, FolderEq } from '../common/type/feed'
import { PANEL_HEADER } from '../style'
import {
  type FeedDrag,
  FeedDragEq,
  type FolderTarget,
  type Menu,
  MenuEq,
  type Model,
  type Msg,
  type Selection,
  SelectionEq,
} from '../type'
import { feedDragOf, feedsIn, libraryOf, menuOf, unreadCounts } from '../update'

// The Feeds panel: all the articles, the unread ones, the folders with
// their feeds, then the feeds in none

// A feed as its row shows it: with its unread count, and whether it is
// being read from the web
export interface FeedRow {
  feed: Feed
  count: number
  fetching: boolean
}

export const FeedRowEq: EqClass.Eq<FeedRow> = EqClass.struct<FeedRow>({
  feed: FeedEq,
  count: N.Eq,
  fetching: B.Eq,
})

// A folder, with the unread count and the rows of its feeds
export interface FolderRow {
  folder: Folder
  count: number
  feeds: FeedRow[]
}

export const FolderRowEq: EqClass.Eq<FolderRow> = EqClass.struct<FolderRow>({
  folder: FolderEq,
  count: N.Eq,
  feeds: A.getEq(FeedRowEq),
})

// On a phone a row has the room of a list of iOS around its text, as an
// article row has everywhere (`doc/ios-design.md`)
const SIDE_ROW =
  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-theme-hover max-md:py-3'
// The button that opens the menu of a row, over the end of the row: shown on
// hover, while its menu is open, and always on a phone (no hover there),
// where it taps on 44pt (`reader.css`) around the same small square, its
// background kept to the middle of it
const ROW_MENU_BUTTON =
  'text-theme-text-muted hover:text-theme-text-main bg-theme-hover absolute top-1/2 right-1 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md group-hover:opacity-100 focus-visible:opacity-100 max-md:rounded-2xl max-md:bg-clip-content max-md:p-[10px] max-md:opacity-100'
// A feed in a folder starts under the icon of its folder, after the
// chevron, which is 44pt wide on a phone, and the padding of the folder row
// (`FOLDER_ROW`), at every text size
const IN_FOLDER = 'pl-7 max-md:pl-[calc(44px+0.25rem)]'
// On a phone, where the button of the menu always shows, a row with one
// ends before it, so its count shows beside it
const BEFORE_MENU = 'max-md:pr-[calc(44px+0.25rem)]'
const MENU_ITEM =
  'hover:bg-theme-hover flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs'

const sideRowView = ({
  dispatch,
  selected,
  selection,
  icon,
  label,
  count,
  detail,
  className,
}: {
  dispatch: Dispatcher<Msg>
  // Whether the row is the selection on screen
  selected: boolean
  // The selection of this row
  selection: Selection
  icon: React.ReactNode
  label: string
  count: number
  detail?: React.ReactNode
  className?: string
}) => (
  <button
    type='button'
    aria-current={selected ? 'page' : undefined}
    onClick={() => dispatch({ _tag: 'Select', selection })}
    className={clsx(
      SIDE_ROW,
      selected && 'bg-theme-hover font-medium',
      className,
    )}
  >
    {icon}
    <span className='min-w-0 flex-1 truncate'>{label}</span>
    {detail}
    {unreadCountView(count)}
  </button>
)

// What a feed dragged over a place would be dropped into: the handlers of
// a drop place, for a feed dragged in this panel only
const dropTargetProps = (
  drag: FeedDrag | null,
  dispatch: Dispatcher<Msg>,
  target: FolderTarget,
) => ({
  onDragOver: (event: React.DragEvent) => {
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
    if (drag === null) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    dispatch({ _tag: 'FeedDropped', target })
  },
})

const isDropTarget = (drag: FeedDrag | null, folderId: string | null) =>
  drag?.over?.folderId === folderId

// While a feed of a folder is dragged, a place to drop it out of any folder
// that is always there, even when every feed is in a folder and the list
// fills the panel
const noFolderDropView = (drag: FeedDrag | null, folders: FolderRow[]) =>
  drag !== null &&
  folders.some((row) =>
    row.feeds.some((each) => each.feed.url === drag.url),
  ) && (
    <p
      className={clsx(
        // Kept in sight at the bottom of a long list
        'text-theme-text-muted border-theme-line sticky bottom-0 flex items-center gap-2 rounded-md border border-dashed px-2 py-1.5 text-sm',
        isDropTarget(drag, null) ? 'bg-theme-hover' : 'bg-theme-bg',
      )}
    >
      <IconRss size='0.875rem' className='shrink-0' />
      No folder
    </p>
  )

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
    <TooltipTrigger id={`menu:${label}`} content={tip(label)}>
      <button
        type='button'
        aria-label={label}
        aria-haspopup='menu'
        aria-expanded={open}
        onClick={onToggle}
        className={clsx(ROW_MENU_BUTTON, open ? 'opacity-100' : 'opacity-0')}
      >
        <IconDots size='0.875rem' />
      </button>
    </TooltipTrigger>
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

const feedMenuView = ({
  dispatch,
  feed,
  folderId: current,
  folders,
}: {
  dispatch: Dispatcher<Msg>
  feed: Feed
  folderId: string | null
  folders: Folder[]
}) => {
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
      {folders.map((folder) => moveItem(folder.id, folder.name))}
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

const folderMenuView = ({
  dispatch,
  folder,
}: {
  dispatch: Dispatcher<Msg>
  folder: Folder
}) => (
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
export interface FeedRowProps {
  row: FeedRow
  // The folder it is in, none for a feed in no folder
  folderId: string | null
  // Every folder, for its menu to move it into
  folders: Folder[]
  selected: boolean
  menuOpen: boolean
  dragged: boolean
  locked: boolean
  dispatch: Dispatcher<Msg>
}

export const FeedRowPropsEq: EqClass.Eq<FeedRowProps> =
  EqClass.struct<FeedRowProps>({
    row: FeedRowEq,
    folderId: NullableEq(S.Eq),
    folders: A.getEq(FolderEq),
    selected: B.Eq,
    menuOpen: B.Eq,
    dragged: B.Eq,
    locked: B.Eq,
    dispatch: EqAlways,
  })

const FeedRowView = ({
  row: { feed, count, fetching },
  folderId,
  folders,
  selected,
  menuOpen,
  dragged,
  locked,
  dispatch,
}: FeedRowProps) => {
  return (
    <div
      className={clsx('group relative', dragged && 'opacity-50')}
      draggable={!locked}
      onDragStart={(event) => {
        event.stopPropagation()
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', feed.title)
        dispatch({ _tag: 'FeedDragStart', url: feed.url })
      }}
      onDragEnd={() => dispatch({ _tag: 'FeedDragEnd' })}
    >
      {sideRowView({
        dispatch,
        selected,
        selection: { _tag: 'Feed', url: feed.url },
        icon: fetching ? (
          <IconLoader2
            size='0.875rem'
            aria-label='Reading'
            className='text-theme-text-muted shrink-0'
          />
        ) : (
          <IconRss size='0.875rem' className='text-theme-text-muted shrink-0' />
        ),
        label: feed.title,
        count,
        detail: feed.error !== null && (
          <span title={feed.error} className='text-theme-danger shrink-0'>
            <IconAlertCircle size='0.875rem' aria-label={feed.error} />
          </span>
        ),
        className: clsx(folderId !== null && IN_FOLDER, BEFORE_MENU),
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
        children: feedMenuView({ dispatch, feed, folderId, folders }),
      })}
    </div>
  )
}

export const FeedRowMemo = memo(FeedRowView, FeedRowPropsEq.equals)

export interface FeedsPanelProps {
  handle: DragHandle
  // The library is read and holds no feed: the panel offers to add one
  noFeedYet: boolean
  hasFeeds: boolean
  // The unread articles of every feed
  unread: number
  folders: FolderRow[]
  // The feeds in no folder
  loose: FeedRow[]
  selection: Selection
  menu: Menu | null
  drag: FeedDrag | null
  closedFolders: string[]
  locked: boolean
  dispatch: Dispatcher<Msg>
}

export const FeedsPanelPropsEq: EqClass.Eq<FeedsPanelProps> =
  EqClass.struct<FeedsPanelProps>({
    handle: DragHandleEq,
    noFeedYet: B.Eq,
    hasFeeds: B.Eq,
    unread: N.Eq,
    folders: A.getEq(FolderRowEq),
    loose: A.getEq(FeedRowEq),
    selection: SelectionEq,
    menu: NullableEq(MenuEq),
    drag: NullableEq(FeedDragEq),
    closedFolders: A.getEq(S.Eq),
    locked: B.Eq,
    dispatch: EqAlways,
  })

// The row of a feed, from what the panel shows
const feedRowOf = (
  props: FeedsPanelProps,
  row: FeedRow,
  folderId: string | null,
) => {
  const { menu, drag, selection } = props
  return (
    <FeedRowMemo
      key={row.feed.url}
      row={row}
      folderId={folderId}
      folders={props.folders.map((each) => each.folder)}
      selected={selection._tag === 'Feed' && selection.url === row.feed.url}
      menuOpen={menu?._tag === 'Feed' && menu.url === row.feed.url}
      dragged={drag?.url === row.feed.url}
      locked={props.locked}
      dispatch={props.dispatch}
    />
  )
}

// A folder: its row opens and closes it and selects it, a feed dragged onto
// it goes in, and its feeds follow when it is open
const folderView = (props: FeedsPanelProps, row: FolderRow) => {
  const { dispatch, menu, drag } = props
  const { folder } = row
  const open = !props.closedFolders.includes(folder.id)
  const menuOpen = menu?._tag === 'Folder' && menu.id === folder.id
  return (
    <div
      key={folder.id}
      role='group'
      aria-label={folder.name}
      className='flex flex-col gap-0.5'
      {...dropTargetProps(drag, dispatch, { folderId: folder.id })}
    >
      {folderRowView({
        name: folder.name,
        open,
        count: row.count,
        onToggle: () => dispatch({ _tag: 'ToggleFolder', id: folder.id }),
        select: {
          selected:
            props.selection._tag === 'Folder' &&
            props.selection.id === folder.id,
          onSelect: () =>
            dispatch({
              _tag: 'Select',
              selection: { _tag: 'Folder', id: folder.id },
            }),
        },
        className: clsx(
          isDropTarget(drag, folder.id) &&
            'bg-theme-hover outline-theme-text-muted outline-1 outline-dashed',
        ),
        children: rowMenuView({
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
          children: folderMenuView({ dispatch, folder }),
        }),
      })}
      {open && row.feeds.map((feed) => feedRowOf(props, feed, folder.id))}
      {open && row.feeds.length === 0 && (
        <p className={clsx('text-theme-text-muted py-1 text-xs', IN_FOLDER)}>
          Drag a feed here, or move one from its menu.
        </p>
      )}
    </div>
  )
}

const FeedsPanelView = (props: FeedsPanelProps) => {
  const { handle, dispatch, selection } = props
  return (
    <>
      <header {...handle} className={PANEL_HEADER}>
        <h2 className='flex-1 text-sm font-semibold'>Feeds</h2>
        <TooltipTrigger id='feeds:add' content={tip('Add a feed')}>
          <button
            type='button'
            aria-label='Add a feed'
            onClick={() =>
              dispatch({ _tag: 'OpenDialog', dialog: { _tag: 'AddFeed' } })
            }
            className='hover:bg-theme-hover rounded-md p-1.5'
          >
            <IconPlus size='0.875rem' />
          </button>
        </TooltipTrigger>
        <TooltipTrigger id='feeds:new-folder' content={tip('New folder')}>
          <button
            type='button'
            aria-label='New folder'
            onClick={() =>
              dispatch({ _tag: 'OpenDialog', dialog: { _tag: 'NewFolder' } })
            }
            className='hover:bg-theme-hover rounded-md p-1.5'
          >
            <IconFolderPlus size='0.875rem' />
          </button>
        </TooltipTrigger>
        <TooltipTrigger
          id='feeds:refresh'
          content={tip(
            'Refresh every feed',
            props.hasFeeds ? null : 'No feed to refresh yet',
          )}
          className='flex'
        >
          <button
            type='button'
            aria-label='Refresh every feed'
            onClick={() => dispatch({ _tag: 'RefreshAll' })}
            disabled={!props.hasFeeds}
            className='hover:bg-theme-hover rounded-md p-1.5 disabled:opacity-50'
          >
            <IconRefresh size='0.875rem' />
          </button>
        </TooltipTrigger>
      </header>
      {/* A feed dropped anywhere here outside a folder goes out of its
          folder */}
      <div
        className={clsx('flex min-h-0 flex-1 flex-col gap-3 p-2', SCROLLBAR)}
        {...dropTargetProps(props.drag, dispatch, { folderId: null })}
      >
        <nav aria-label='Articles' className='flex flex-col gap-0.5'>
          {sideRowView({
            dispatch,
            selected: selection._tag === 'All',
            selection: { _tag: 'All' },
            icon: <IconList size='0.875rem' className='shrink-0' />,
            label: 'All articles',
            count: 0,
          })}
          {sideRowView({
            dispatch,
            selected: selection._tag === 'Unread',
            selection: { _tag: 'Unread' },
            icon: <IconInbox size='0.875rem' className='shrink-0' />,
            label: 'Unread',
            count: props.unread,
          })}
        </nav>
        {/* The folders first, then the feeds in none */}
        <nav aria-label='Feeds' className='flex flex-col gap-0.5'>
          {props.noFeedYet && (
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
          {props.folders.map((row) => folderView(props, row))}
          {props.loose.map((row) => feedRowOf(props, row, null))}
          {noFolderDropView(props.drag, props.folders)}
        </nav>
      </div>
    </>
  )
}

export const FeedsPanelMemo = memo(FeedsPanelView, FeedsPanelPropsEq.equals)

// What the Feeds panel shows of the model
export const feedsPanelProps = (
  model: Model,
  handle: DragHandle,
  dispatch: Dispatcher<Msg>,
): FeedsPanelProps => {
  const library = libraryOf(model)
  const unread = unreadCounts(library)
  const rowOf = (feed: Feed): FeedRow => ({
    feed,
    count: unread.get(feed.url) ?? 0,
    fetching: model.fetching.includes(feed.url),
  })
  const sum = (rows: FeedRow[]) =>
    rows.reduce((total, row) => total + row.count, 0)
  return {
    handle,
    noFeedYet: model.load._tag === 'Ready' && library.feeds.length === 0,
    hasFeeds: library.feeds.length > 0,
    unread: [...unread.values()].reduce((total, count) => total + count, 0),
    folders: library.folders.map((folder) => {
      const feeds = feedsIn(library, folder.id).map(rowOf)
      return { folder, count: sum(feeds), feeds }
    }),
    loose: feedsIn(library, null).map(rowOf),
    selection: model.selection,
    menu: menuOf(model),
    drag: feedDragOf(model),
    closedFolders: model.closedFolders,
    locked: model.layout.locked,
    dispatch,
  }
}
