/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways, NullableEq } from '@rinn7e/tea-cup-prelude'
import {
  IconBook,
  IconBookmark,
  IconBrandApple,
  IconBrandGoogleDrive,
  IconCheck,
  IconCloudDownload,
  IconCloudUpload,
  IconDeviceDesktop,
  IconDeviceLaptop,
  IconDeviceMobile,
  IconLink,
  IconLinkOff,
  IconLoader2,
  IconPlus,
  IconRefresh,
  IconShare,
  IconTrash,
  IconWorldDownload,
  IconX,
} from '@tabler/icons-react'
import clsx from 'clsx'
import * as A from 'fp-ts/Array'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { memo } from 'react'
import { folderRowView } from 'reader-ui/folder'
import {
  type DragHandle,
  DragHandleEq,
  type PhoneBarProps,
} from 'reader-ui/layout/view'
import { KINDLE_DRM } from 'reader-ui/mobi/mobi'
import { SCROLLBAR } from 'reader-ui/style'
import { TooltipTrigger, tip } from 'reader-ui/tooltip/view'
import { unreadCountView } from 'reader-ui/unread'
import { type Dispatcher } from 'tea-cup-fp'

import { actionsButtonView, openActionsMsg } from '../actions'
import { ON_PHONE, ON_WEB, PHONE_FOLDER } from '../app'
import {
  type PagePhone,
  PagePhoneEq,
  isBareTap,
  pageBarsView,
  underBars,
} from '../bars'
import { bookmarkCount } from '../bookmark'
import {
  type Download,
  DownloadEq,
  megabytes,
  progressBarView,
  progressShare,
  progressText,
} from '../download'
import { driveTakesBooks } from '../drive'
import {
  type BookGroup,
  type Shelved,
  bookGroupsOf,
  getBookGroupsEq,
} from '../group'
import { lastReadOf, unreadCount } from '../library'
import { useLongPress } from '../long-press'
import {
  BOOK_ICON_PHONE,
  BOOK_ROW_DETAIL,
  BOOK_ROW_PHONE,
  BOOK_ROW_TITLE,
  BOOK_TEXT_START,
  ICON_BUTTON,
  PANEL_HEADER,
  SIDE_ROW,
  TOUCH_ROW,
  emptyView,
  lastReadBadgeView,
} from '../style'
import { type Model, type Msg, openIdOf } from '../type'
import { type CopiedLink, copiedLinkOf, isDeadLink, urlOf } from '../web'

// The Books panel: the books of the library, each a row of its own

// What was read from a book: its title and author, the count of its
// chapters not read yet, and of its bookmarks (`bookmarkCount`, removals
// left out)
export interface BookRead {
  title: string
  author: string | null
  unread: number
  bookmarks: number
}

export const BookReadEq: EqClass.Eq<BookRead> = EqClass.struct<BookRead>({
  title: S.Eq,
  author: NullableEq(S.Eq),
  unread: N.Eq,
  bookmarks: N.Eq,
})

// Where a book is kept: in a library folder, always on this device, in
// Google Drive, downloaded here or not, with its size from the listing of
// Drive when Drive told it, or on the web, downloaded here or not, with its
// URL, its size when known, and whether its link no longer gives the book;
// in the web release, a book of Drive the sync key knows, which only the
// apps read (`InApp`)
export type BookPlace =
  | { _tag: 'Local' }
  | { _tag: 'InApp' }
  | { _tag: 'Drive'; cached: boolean; size: number | null }
  | {
      _tag: 'Web'
      cached: boolean
      size: number | null
      url: string
      dead: boolean
      // Its link or share link was just copied: a check on its button while
      // the toast that says so shows
      copied: CopiedLink | null
    }

export const BookPlaceEq: EqClass.Eq<BookPlace> = EqClass.fromEquals((x, y) => {
  switch (x._tag) {
    case 'Local':
      return y._tag === 'Local'
    case 'InApp':
      return y._tag === 'InApp'
    case 'Drive':
      return (
        y._tag === 'Drive' &&
        x.cached === y.cached &&
        NullableEq(N.Eq).equals(x.size, y.size)
      )
    case 'Web':
      return (
        y._tag === 'Web' &&
        x.cached === y.cached &&
        NullableEq(N.Eq).equals(x.size, y.size) &&
        x.url === y.url &&
        x.dead === y.dead &&
        NullableEq(S.Eq).equals(x.copied, y.copied)
      )
  }
})

// Whether a book can be read here with no download: a book of a library
// folder, or a book of Drive or of the web once downloaded
const isOnDevice = (place: BookPlace): boolean =>
  place._tag === 'Local' || (place._tag !== 'InApp' && place.cached)

// A book of the library: what was read from it, or its file name while it
// is read, or why it cannot be (a book bought in Apple Books)
export interface BookRow {
  id: string
  fileName: string
  place: BookPlace
  read: BookRead | null
  error: string | null
  // The book open
  current: boolean
  // It can move to Google Drive
  movable: boolean
  // A book of Drive being downloaded, or whose download failed
  download: Download | null
  // The book read most recently (`lastReadOf`), marked Last read
  lastRead: boolean
}

export const BookRowEq: EqClass.Eq<BookRow> = EqClass.struct<BookRow>({
  id: S.Eq,
  fileName: S.Eq,
  place: BookPlaceEq,
  read: NullableEq(BookReadEq),
  error: NullableEq(S.Eq),
  current: B.Eq,
  movable: B.Eq,
  download: NullableEq(DownloadEq),
  lastRead: B.Eq,
})

export interface BookRowProps {
  row: BookRow
  // The device has no hover: its `...` button or a long press opens the
  // actions of the row in a drawer, and its hover buttons are not drawn
  touch: boolean
  dispatch: Dispatcher<Msg>
}

export const BookRowPropsEq: EqClass.Eq<BookRowProps> =
  EqClass.struct<BookRowProps>({
    row: BookRowEq,
    touch: B.Eq,
    dispatch: EqAlways,
  })

// The second line of a book row, always there so every row has one height:
// why it cannot be opened, how its download goes, that the link of a book
// of the web no longer gives it, that a book of Drive or of the web is not
// downloaded here and its size, or its author, or that it is not known,
// with the count of its bookmarks, shown when it has any
export type BookDetail =
  // A Kindle book with DRM, or another book that cannot be read (bought
  // in Apple Books)
  | { _tag: 'Unreadable'; kindle: boolean }
  | { _tag: 'InApp' }
  | { _tag: 'Downloading'; received: number; total: number | null }
  | { _tag: 'Failed'; error: string }
  | { _tag: 'DeadLink'; cached: boolean }
  | { _tag: 'NotDownloaded'; size: number | null }
  | { _tag: 'Author'; author: string | null; bookmarks: number }

export const bookDetailOf = (row: BookRow): BookDetail =>
  row.error !== null
    ? { _tag: 'Unreadable', kindle: row.error.startsWith(KINDLE_DRM) }
    : row.place._tag === 'InApp'
      ? { _tag: 'InApp' }
      : row.download?._tag === 'Downloading'
        ? row.download
        : row.place._tag === 'Web' && row.place.dead
          ? { _tag: 'DeadLink', cached: row.place.cached }
          : row.download !== null
            ? row.download
            : (row.place._tag === 'Drive' || row.place._tag === 'Web') &&
                !row.place.cached
              ? { _tag: 'NotDownloaded', size: row.place.size }
              : {
                  _tag: 'Author',
                  author: row.read?.author ?? null,
                  bookmarks: row.read?.bookmarks ?? 0,
                }

// Why a book of Drive does not open in the browser, in full (its tooltip)
const IN_APP_TEXT =
  'A book of your Google Drive: the browser does not reach your Drive, so it opens in the desktop and iPhone apps, coming soon. Its place and chapters read sync here.'

// What a dead link means, in full: on the row of the book (its tooltip),
// and in the Reader
export const deadLinkText = (cached: boolean): string =>
  cached
    ? 'The link no longer gives the book. This device keeps its copy, but the other devices of your sync key will not be able to download it.'
    : 'The link no longer gives the book: no device of your sync key can download it, unless it works again.'

export const bookDetailText = (detail: BookDetail): string => {
  switch (detail._tag) {
    case 'Unreadable':
      return detail.kindle
        ? KINDLE_DRM
        : 'Cannot be opened (locked to Apple Books?)'
    case 'InApp':
      return 'Opens in the desktop and iPhone apps, coming soon'
    case 'Downloading':
      return progressText(detail.received, detail.total)
    case 'Failed':
      return detail.error
    case 'DeadLink':
      return 'The link no longer works'
    case 'NotDownloaded':
      return detail.size === null
        ? 'Not downloaded'
        : `Not downloaded, ${megabytes(detail.size)} MB`
    case 'Author':
      return detail.author ?? 'Unknown author'
  }
}

// The count of the bookmarks of a book, after its author: never cut, the
// author giving way first, and heard as "3 bookmarks"
const bookmarkCountView = (count: number) => (
  <span className='flex shrink-0 items-center gap-1'>
    <span aria-hidden>·</span>
    <IconBookmark size='0.75rem' aria-hidden className='shrink-0' />
    <span aria-hidden>{count}</span>
    <span className='sr-only'>
      {count === 1 ? ', 1 bookmark' : `, ${count} bookmarks`}
    </span>
  </span>
)

const BookRowView = ({ row, touch, dispatch }: BookRowProps) => {
  const {
    id,
    fileName,
    place,
    read,
    error,
    current,
    movable,
    download,
    lastRead,
  } = row
  const inDrive = place._tag === 'Drive'
  const url = place._tag === 'Web' ? place.url : null
  const copied = place._tag === 'Web' ? place.copied : null
  const cached = isOnDevice(place)
  // A book of Drive or of the web not read here yet is downloaded when
  // opened, and one downloaded is read for its title meanwhile
  // A book of Drive in the browser opens only in the apps
  const inApp = place._tag === 'InApp'
  const readable =
    error === null && !inApp && (read !== null || place._tag !== 'Local')
  // The hover buttons of the row stay once a download failed, left of its
  // Retry, so a dead link can still be copied and its book removed
  const failed = download?._tag === 'Failed'
  const hoverable = !touch && !inApp && download?._tag !== 'Downloading'
  const name = read?.title ?? fileName
  const title = read?.title ?? fileName.replace(/\.epub$/i, '')
  const detail = bookDetailOf(row)
  const openActions = () =>
    dispatch(
      openActionsMsg({
        _tag: 'Book',
        id,
        title,
        inDrive,
        movable,
        url,
        note: detail._tag === 'DeadLink' ? deadLinkText(detail.cached) : null,
      }),
    )
  // On the row, as the button of a book that cannot be read is disabled
  // A book of Drive in the browser has no action here
  const longPress = useLongPress(touch && !inApp ? openActions : null)
  return (
    <li {...longPress} className={clsx('group relative', touch && TOUCH_ROW)}>
      <button
        type='button'
        data-book={id}
        aria-current={current ? 'page' : undefined}
        disabled={!readable}
        // The whole second line while a download shows, which a narrow
        // panel cuts
        title={
          error ??
          (inApp
            ? IN_APP_TEXT
            : detail._tag === 'DeadLink'
              ? deadLinkText(detail.cached)
              : download !== null
                ? bookDetailText(detail)
                : cached
                  ? undefined
                  : `Opening the book downloads it from ${url === null ? 'Google Drive' : url}`)
        }
        onClick={() => dispatch({ _tag: 'OpenBook', id })}
        className={clsx(
          SIDE_ROW,
          // The count of the chapters not read at the right edge, lined up
          // down the panel; the buttons of the row cover it on hover
          'items-start',
          BOOK_ROW_PHONE,
          // Room for the actions button of a device with no hover, and for
          // the Cancel or Retry of a download, 44pt each on a phone
          download === null
            ? touch && !inApp && 'pr-10 max-md:pr-[calc(44px+0.25rem)]'
            : touch
              ? 'pr-20 max-md:pr-[calc(88px+0.5rem)]'
              : 'pr-11 max-md:pr-[calc(44px+0.25rem)]',
          'disabled:cursor-default disabled:opacity-60',
          // A book not on this device stands back from the ones that are
          !cached && 'text-theme-text-muted',
          current && 'bg-theme-hover font-medium',
        )}
      >
        <IconBook
          size='0.875rem'
          className={clsx('mt-0.5 shrink-0', BOOK_ICON_PHONE)}
        />
        <span className='flex min-w-0 flex-1 flex-col'>
          <span className={clsx(BOOK_ROW_TITLE, 'flex items-center gap-1.5')}>
            <span className='min-w-0 truncate'>{title}</span>
            {lastRead &&
              lastReadBadgeView(
                'text-[0.6875rem] leading-4 max-md:text-[0.75rem]',
              )}
          </span>
          <span
            className={clsx(
              BOOK_ROW_DETAIL,
              detail._tag === 'Failed' || detail._tag === 'DeadLink'
                ? 'text-theme-danger'
                : 'text-theme-text-muted',
            )}
          >
            {detail._tag === 'NotDownloaded' && (
              <IconCloudDownload
                size='0.75rem'
                aria-hidden
                className='shrink-0'
              />
            )}
            {detail._tag === 'DeadLink' && (
              <IconLinkOff size='0.75rem' aria-hidden className='shrink-0' />
            )}
            {detail._tag === 'InApp' && (
              <IconDeviceDesktop
                size='0.75rem'
                aria-hidden
                className='shrink-0'
              />
            )}
            <span className='truncate'>{bookDetailText(detail)}</span>
            {detail._tag === 'Author' &&
              detail.bookmarks > 0 &&
              bookmarkCountView(detail.bookmarks)}
          </span>
        </span>
        {/* The chapters not read yet, as the unread count of a feed; none
            for a book not downloaded, which has not been counted here */}
        {read !== null && cached && unreadCountView(read.unread)}
      </button>
      {/* A failure is told at once, outside the button, whose children are
          not read as roles; the progress, which changes about a hundred
          times, is read from the bar when asked */}
      {(detail._tag === 'Failed' || (detail._tag === 'DeadLink' && failed)) && (
        <span role='alert' className='sr-only'>
          {detail._tag === 'Failed'
            ? detail.error
            : deadLinkText(detail.cached)}
        </span>
      )}
      {detail._tag === 'Downloading' &&
        progressBarView({
          label: `Download of ${title}`,
          share: progressShare(detail.received, detail.total),
          // Under the text of the row, on a phone too
          className: clsx(
            'pointer-events-none absolute right-2 bottom-0.5 left-8 h-0.5 max-md:bottom-1.5',
            BOOK_TEXT_START,
          ),
        })}
      {download !== null &&
        downloadActionView({ id, title, download, touch, dispatch })}
      {touch &&
        !inApp &&
        actionsButtonView({
          title,
          onClick: openActions,
          // On a phone, where it is 44pt (`reader.css`), centred on the
          // line of the title, as the count of the row, its dots (1em) as
          // large as the other icons there
          className:
            'absolute top-1 right-1 p-1.5 max-md:top-0.5 max-md:text-[1.375rem]',
        })}
      {hoverable && url !== null && (
        <TooltipTrigger
          id={`book:${id}:share`}
          content={tip(
            'Copy share link',
            'A link of the web release that adds this book and opens it',
          )}
        >
          <button
            type='button'
            aria-label={`Copy the share link of ${name}`}
            onClick={() => dispatch({ _tag: 'CopyShareLink', url })}
            className={clsx(
              ICON_BUTTON,
              // Left of the copy of the link, 44pt each on a phone, and before it,
              // so the focus goes from left to right
              'text-theme-text-muted bg-theme-hover absolute top-1 opacity-0 group-hover:opacity-100 focus:opacity-100 max-md:top-0.5',
              failed
                ? 'right-22 max-md:right-[calc(132px+0.75rem)]'
                : 'right-15 max-md:right-[calc(88px+0.5rem)]',
            )}
          >
            {copied === 'ShareLink' ? (
              <IconCheck size='0.875rem' aria-label='Copied' />
            ) : (
              <IconShare size='0.875rem' />
            )}
          </button>
        </TooltipTrigger>
      )}
      {hoverable && url !== null && (
        <TooltipTrigger id={`book:${id}:link`} content={tip('Copy link', url)}>
          <button
            type='button'
            aria-label={`Copy the link of ${name}`}
            onClick={() => dispatch({ _tag: 'CopyBookUrl', url })}
            className={clsx(
              ICON_BUTTON,
              // Beside the remove button, 44pt each on a phone
              'text-theme-text-muted bg-theme-hover absolute top-1 opacity-0 group-hover:opacity-100 focus:opacity-100 max-md:top-0.5',
              failed
                ? 'right-15 max-md:right-[calc(88px+0.5rem)]'
                : 'right-8 max-md:right-[calc(44px+0.25rem)]',
            )}
          >
            {copied === 'Link' ? (
              <IconCheck size='0.875rem' aria-label='Copied' />
            ) : (
              <IconLink size='0.875rem' />
            )}
          </button>
        </TooltipTrigger>
      )}
      {!touch && movable && download === null && (
        <TooltipTrigger
          id={`book:${id}:move`}
          content={tip('Move to Google Drive', 'To read it on every device')}
        >
          <button
            type='button'
            aria-label={`Move ${name} to Google Drive`}
            onClick={() =>
              dispatch({
                _tag: 'OpenDialog',
                dialog: { _tag: 'MoveToDrive', id },
              })
            }
            className={clsx(
              ICON_BUTTON,
              // Beside the remove button, 44pt each on a phone
              'text-theme-text-muted bg-theme-hover absolute top-1 right-8 opacity-0 group-hover:opacity-100 focus:opacity-100 max-md:top-0.5 max-md:right-[calc(44px+0.25rem)]',
            )}
          >
            <IconCloudUpload size='0.875rem' />
          </button>
        </TooltipTrigger>
      )}
      {hoverable && (
        <TooltipTrigger
          id={`book:${id}:remove`}
          content={tip(
            'Remove',
            inDrive
              ? 'Moves the book to the trash of Google Drive'
              : url !== null
                ? 'Removes the book from the library of every device'
                : 'Moves the book to the Trash',
          )}
        >
          <button
            type='button'
            aria-label={`Remove ${name}`}
            onClick={() =>
              dispatch({
                _tag: 'OpenDialog',
                dialog: { _tag: 'RemoveBook', id },
              })
            }
            className={clsx(
              ICON_BUTTON,
              'text-theme-text-muted bg-theme-hover absolute top-1 opacity-0 group-hover:opacity-100 focus:opacity-100 max-md:top-0.5',
              // Left of the Retry of a failed download
              failed ? 'right-8 max-md:right-[calc(44px+0.25rem)]' : 'right-1',
            )}
          >
            <IconTrash size='0.875rem' />
          </button>
        </TooltipTrigger>
      )}
    </li>
  )
}

// Cancel while a book downloads, Retry once its download failed: at the
// right edge of its row, left of the actions button of a device with no
// hover, in place of the buttons a hover shows
const downloadActionView = ({
  id,
  title,
  download,
  touch,
  dispatch,
}: {
  id: string
  title: string
  download: Download
  touch: boolean
  dispatch: Dispatcher<Msg>
}) => {
  const cancel = download._tag === 'Downloading'
  return (
    <TooltipTrigger
      id={`book:${id}:download`}
      content={tip(cancel ? 'Cancel the download' : 'Try the download again')}
    >
      <button
        type='button'
        aria-label={
          cancel
            ? `Cancel the download of ${title}`
            : `Retry the download of ${title}`
        }
        onClick={() =>
          dispatch({ _tag: cancel ? 'CancelDownload' : 'RetryDownload', id })
        }
        className={clsx(
          ICON_BUTTON,
          // At the height of the actions button of a device with no hover,
          // beside it, and on a phone, where both are 44pt (`reader.css`),
          // centred on the line of the title
          'text-theme-text-muted absolute top-1 max-md:top-0.5',
          touch ? 'right-10 max-md:right-[calc(44px+0.25rem)]' : 'right-1',
        )}
      >
        {cancel ? <IconX size='0.875rem' /> : <IconRefresh size='0.875rem' />}
      </button>
    </TooltipTrigger>
  )
}

export const BookRowMemo = memo(BookRowView, BookRowPropsEq.equals)

export const BookGroupsEq = getBookGroupsEq(BookRowEq)

export interface BooksPanelProps {
  handle: DragHandle
  // The books grouped by where they are kept, none before the library is
  // first looked at
  groups: BookGroup<BookRow>[] | null
  // The groups closed, by their id (`ToggleGroup`)
  closedGroups: string[]
  // Books found are being read for their title
  adding: boolean
  // Google Drive takes the books added (`driveTakesBooks`)
  driveTakesBooks: boolean
  // Books can be imported from Google Drive: connected, in a build with the
  // Picker; offered, and disabled while something waits on Drive
  canImport: boolean
  driveBusy: boolean
  // The device has no hover (`BookRowProps`)
  touch: boolean
  // On a phone, where the library is the first page: its bar, drawn with
  // the header as bars that float over the books and hide while they
  // scroll, and their phase; none on a desktop, under the top bar
  phone: PagePhone | null
  dispatch: Dispatcher<Msg>
}

export const BooksPanelPropsEq: EqClass.Eq<BooksPanelProps> =
  EqClass.struct<BooksPanelProps>({
    handle: DragHandleEq,
    groups: BookGroupsEq,
    closedGroups: A.getEq(S.Eq),
    adding: B.Eq,
    driveTakesBooks: B.Eq,
    canImport: B.Eq,
    driveBusy: B.Eq,
    touch: B.Eq,
    phone: NullableEq(PagePhoneEq),
    dispatch: EqAlways,
  })

// A group: its row opens and closes it, and when open its books follow,
// then its subfolders, each a group of its own. A line parts the groups of
// the top (each library folder and Google Drive), not the subfolders. The
// Google Drive group adds books with its + (Import from Google Drive), shown
// while the app can import, as the + of a folder adds to it
interface DriveImport {
  canImport: boolean
  busy: boolean
}

const groupView = (
  group: BookGroup<BookRow>,
  closedGroups: string[],
  touch: boolean,
  driveImport: DriveImport,
  dispatch: Dispatcher<Msg>,
  top = false,
): React.ReactNode => {
  const open = !closedGroups.includes(group.id)
  const empty = group.books.length === 0 && group.groups.length === 0
  return (
    <li
      key={group.id}
      className={clsx(
        'flex flex-col gap-0.5',
        top && 'border-theme-line border-t pt-1.5 first:border-t-0 first:pt-0',
      )}
    >
      {folderRowView({
        name: group.name,
        open,
        onToggle: () => dispatch({ _tag: 'ToggleGroup', id: group.id }),
        ...(group.kind === 'drive' &&
          driveImport.canImport && {
            children: (
              <TooltipTrigger
                id='books:drive-import'
                content={tip(
                  'Import from Google Drive',
                  driveImport.busy
                    ? 'An import is on its way'
                    : 'Pick EPUB and Kindle books anywhere in your Drive, read where they are',
                )}
                className='flex shrink-0'
              >
                <button
                  type='button'
                  aria-label='Import from Google Drive'
                  onClick={() => dispatch({ _tag: 'ImportFromDrive' })}
                  disabled={driveImport.busy}
                  className={ICON_BUTTON}
                >
                  <IconPlus size='0.875rem' />
                </button>
              </TooltipTrigger>
            ),
          }),
        // A library folder is on this computer, a subfolder is a folder,
        // and Google Drive is the cloud
        ...(group.kind === 'drive'
          ? {
              icon: (
                <IconBrandGoogleDrive
                  size='0.875rem'
                  className='text-theme-text-muted shrink-0'
                />
              ),
            }
          : group.kind === 'web'
            ? {
                icon: (
                  <IconLink
                    size='0.875rem'
                    className='text-theme-text-muted shrink-0'
                  />
                ),
              }
            : top && {
                // The library folder of a computer, or of a phone
                icon: ON_PHONE ? (
                  <IconDeviceMobile
                    size='0.875rem'
                    className='text-theme-text-muted shrink-0'
                  />
                ) : (
                  <IconDeviceLaptop
                    size='0.875rem'
                    className='text-theme-text-muted shrink-0'
                  />
                ),
              }),
      })}
      {open && (
        // The books start under the icon of the group, past its chevron,
        // which is 44pt wide on a phone: with the padding of the group row
        // (`FOLDER_ROW`) less that of a book row (`BOOK_ROW_PHONE`), at
        // every text size. On a phone the books of a group at the top (a
        // library folder, Google Drive) start at the edge of the panel
        // instead, as a list of iOS under its header, the ones of a
        // subfolder under its icon
        <ul
          aria-label={group.name}
          className={clsx(
            'flex flex-col gap-0.5 pl-4',
            top ? 'max-md:pl-0' : 'max-md:pl-[calc(44px-0.5rem)]',
          )}
        >
          {group.books.map((row) => (
            <BookRowMemo
              key={row.id}
              row={row}
              touch={touch}
              dispatch={dispatch}
            />
          ))}
          {group.groups.map((sub) =>
            groupView(sub, closedGroups, touch, driveImport, dispatch),
          )}
          {empty && (
            <li className='text-theme-text-muted py-1 pl-2 text-xs max-md:pl-3'>
              No books here yet
            </li>
          )}
        </ul>
      )}
    </li>
  )
}

const BooksPanelView = ({
  handle,
  groups,
  closedGroups,
  adding,
  driveTakesBooks: takesBooks,
  canImport,
  driveBusy,
  touch,
  phone,
  dispatch,
}: BooksPanelProps) => {
  const header = (
    <header {...handle} className={PANEL_HEADER}>
      <h2 className='flex-1 text-sm font-semibold'>Books</h2>
      {adding && (
        <IconLoader2
          size='0.875rem'
          aria-label='Adding books'
          className='text-theme-text-muted animate-spin'
        />
      )}
      {/* The browser keeps only books added from a URL */}
      {!ON_WEB && (
        <TooltipTrigger
          id='books:add'
          content={tip(
            'Add books',
            takesBooks
              ? 'EPUB and Kindle books, uploaded to Google Drive'
              : 'EPUB and Kindle books, copied into the folder new books go to',
          )}
        >
          <button
            type='button'
            aria-label='Add books'
            onClick={() => dispatch({ _tag: 'AddBooks', from: 'file' })}
            className={ICON_BUTTON}
          >
            <IconPlus size='0.875rem' />
          </button>
        </TooltipTrigger>
      )}
      <TooltipTrigger
        id='books:add-from-url'
        content={tip(
          'Add from URL',
          'The https address of an EPUB or Kindle file: every device of your sync key gets it',
        )}
      >
        <button
          type='button'
          aria-label='Add a book from a URL'
          onClick={() => dispatch({ _tag: 'OpenAddFromUrl' })}
          className={ICON_BUTTON}
        >
          <IconWorldDownload size='0.875rem' />
        </button>
      </TooltipTrigger>
      {!ON_WEB && (
        <TooltipTrigger
          id='books:look'
          content={tip('Look for new books', 'In the library folders')}
        >
          <button
            type='button'
            aria-label='Look for new books'
            onClick={() => dispatch({ _tag: 'LookForBooks' })}
            className={ICON_BUTTON}
          >
            <IconRefresh size='0.875rem' />
          </button>
        </TooltipTrigger>
      )}
      {!ON_PHONE && !ON_WEB && (
        <TooltipTrigger
          id='books:apple-books'
          content={tip(
            'Add the Apple Books folder',
            'Its books are read where they are (not the ones bought in its store, which only Apple Books can open)',
          )}
        >
          <button
            type='button'
            aria-label='Add the Apple Books folder'
            onClick={() => dispatch({ _tag: 'AddFolder', from: 'apple-books' })}
            className={ICON_BUTTON}
          >
            <IconBrandApple size='0.875rem' />
          </button>
        </TooltipTrigger>
      )}
    </header>
  )
  const body = (
    <div
      // Under the bars of a phone, which float over its top, and tell them
      // how far down it scrolled, within the list, so the bounce of a touch
      // screen past its end is no scroll
      style={{ paddingTop: underBars('0.5rem') }}
      onScroll={
        phone === null
          ? undefined
          : (event) => {
              const list = event.currentTarget
              dispatch({
                _tag: 'Bars',
                page: 'books',
                msg: {
                  _tag: 'Scrolled',
                  top: Math.min(
                    Math.max(list.scrollTop, 0),
                    list.scrollHeight - list.clientHeight,
                  ),
                },
              })
            }
      }
      // A tap beside the books shows them
      onClick={
        phone === null
          ? undefined
          : (event) => {
              if (isBareTap(event.target)) {
                dispatch({ _tag: 'Bars', page: 'books', msg: { _tag: 'Show' } })
              }
            }
      }
      className={clsx('flex min-h-0 flex-1 flex-col p-2', SCROLLBAR)}
    >
      {groups === null ? (
        emptyView('Looking for your books…')
      ) : groups.every(
          (group) => group.books.length === 0 && group.groups.length === 0,
        ) ? (
        <>
          <button
            type='button'
            onClick={() =>
              dispatch(
                ON_WEB
                  ? { _tag: 'OpenAddFromUrl' }
                  : { _tag: 'AddBooks', from: 'file' },
              )
            }
            className={clsx(SIDE_ROW, 'text-theme-text-muted')}
          >
            {ON_WEB ? (
              <IconWorldDownload size='0.875rem' />
            ) : (
              <IconPlus size='0.875rem' />
            )}
            Add your first book
          </button>
          {!ON_PHONE && !ON_WEB && (
            <button
              type='button'
              onClick={() =>
                dispatch({ _tag: 'AddFolder', from: 'apple-books' })
              }
              className={clsx(SIDE_ROW, 'text-theme-text-muted')}
            >
              <IconBrandApple size='0.875rem' />
              Add the Apple Books folder
            </button>
          )}
          {emptyView(
            ON_WEB
              ? 'In the browser your books are the EPUB and Kindle books you add from their https address, as on Standard Ebooks or Project Gutenberg: each is downloaded into this browser when you add it, and a book added on another device the first time you open it here. Books of your library folders and of Google Drive will be read in the desktop and iPhone apps, coming soon.'
              : ON_PHONE
                ? `Your books are the EPUB and Kindle files of the R7E Ebook Reader folder of the Files app, under ${PHONE_FOLDER}. Add books with the +, or put them in that folder.`
                : 'Your books are the EPUB and Kindle files in your library folders (Settings, Library). Add books with the +, drop them on the window, or add the folder of Apple Books.',
          )}
        </>
      ) : (
        <ul aria-label='Books' className='flex flex-col gap-1.5'>
          {groups.map((group) =>
            groupView(
              group,
              closedGroups,
              touch,
              { canImport, busy: driveBusy },
              dispatch,
              true,
            ),
          )}
        </ul>
      )}
    </div>
  )
  return phone === null ? (
    <>
      {header}
      {body}
    </>
  ) : (
    pageBarsView({ phone, header, body })
  )
}

export const BooksPanelMemo = memo(BooksPanelView, BooksPanelPropsEq.equals)

// The books of the library, each with where it is kept, for the groups of
// the Books panel
const shelvedOf = (model: Model, takesBooks: boolean): Shelved<BookRow>[] => {
  const open = openIdOf(model)
  // Among the books found: one gone from the library marks none
  const found = new Set(model.library?.files.map((file) => file.id) ?? [])
  const lastRead = lastReadOf(model.books.filter((book) => found.has(book.id)))
  const shelved = (model.library?.files ?? []).map((file): Shelved<BookRow> => {
    const book = model.books.find((each) => each.id === file.id) ?? null
    const error = model.unreadable[file.id] ?? null
    const url = urlOf(model.web, file.id)
    const row: BookRow = {
      id: file.id,
      fileName: file.fileName,
      place:
        file.source === 'drive'
          ? { _tag: 'Drive', cached: file.cached, size: file.size }
          : file.source === 'web'
            ? {
                _tag: 'Web',
                cached: file.cached,
                size: file.size,
                url: url ?? file.fileName,
                dead: isDeadLink(model.web, file.id),
                copied: copiedLinkOf(model.toast, url),
              }
            : { _tag: 'Local' },
      read:
        book === null
          ? null
          : {
              title: book.title,
              author: book.author,
              unread: unreadCount(book, model.theme.addMissingChapters) ?? 0,
              bookmarks: bookmarkCount(book.bookmarks),
            },
      error,
      current: open === file.id,
      download: model.downloads[file.id] ?? null,
      movable:
        file.source === 'local' &&
        takesBooks &&
        error === null &&
        !model.driveBusy,
      lastRead: lastRead === file.id,
    }
    return {
      row,
      source: file.source,
      folder: file.folder,
      subfolder: file.subfolder,
      sortKey: row.read?.title ?? row.fileName,
    }
  })
  return ON_WEB ? [...shelved, ...inAppOf(model, found)] : shelved
}

// In the web release, the books of Google Drive the sync key brought (their
// place and chapters read), which the browser cannot read: shown greyed in
// the Google Drive group, so they do not seem lost. Only while the key
// carries a connection of Drive: with none, its books are in no Drive this
// account reads. The box keeps no removal of a book of Drive, so one
// trashed in Drive still shows here (as it keeps its place in the box)
export const inAppOf = (
  model: Model,
  found: Set<string>,
): Shelved<BookRow>[] =>
  model.drive.token === null
    ? []
    : model.books
        .filter((book) => book.id.startsWith('drive:') && !found.has(book.id))
        .map((book) => ({
          row: {
            id: book.id,
            fileName: book.title,
            place: { _tag: 'InApp' },
            read: {
              title: book.title,
              author: book.author,
              unread: unreadCount(book, model.theme.addMissingChapters) ?? 0,
              bookmarks: bookmarkCount(book.bookmarks),
            },
            error: null,
            current: false,
            download: null,
            movable: false,
            lastRead: false,
          },
          source: 'drive',
          folder: '',
          subfolder: '',
          sortKey: book.title,
        }))

// What the Books panel shows of the model: under the top bar of a desktop,
// or on a phone with its bar (`phoneBar`), where the bars hide while the
// books scroll
export const booksPanelProps = (
  model: Model,
  handle: DragHandle,
  dispatch: Dispatcher<Msg>,
  phoneBar: PhoneBarProps | null = null,
): BooksPanelProps => {
  const takesBooks = driveTakesBooks(
    model.drive.token !== null,
    model.library?.drive ?? null,
  )
  return {
    handle,
    groups:
      model.library === null
        ? null
        : bookGroupsOf(
            shelvedOf(model, takesBooks),
            model.library.settings.folders,
            takesBooks,
          ),
    closedGroups: model.closedGroups,
    adding: model.readingTitles > 0,
    driveTakesBooks: takesBooks,
    canImport:
      model.drive.token !== null && model.library?.drive.canImport === true,
    driveBusy: model.driveBusy,
    touch: model.touch,
    phone:
      phoneBar === null
        ? null
        : { bar: phoneBar, bars: model.bars.books.phase },
    dispatch,
  }
}
