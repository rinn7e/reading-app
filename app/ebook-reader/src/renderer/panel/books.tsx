/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways, NullableEq } from '@rinn7e/tea-cup-prelude'
import {
  IconBook,
  IconBrandApple,
  IconBrandGoogleDrive,
  IconCloudDownload,
  IconCloudUpload,
  IconDeviceLaptop,
  IconDeviceMobile,
  IconLoader2,
  IconPlus,
  IconRefresh,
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
import { unreadCountView } from 'reader-ui/unread'
import { type Dispatcher } from 'tea-cup-fp'

import { actionsButtonView, openActionsMsg } from '../actions'
import { ON_PHONE, PHONE_FOLDER } from '../app'
import { type Download, DownloadEq, downloadView } from '../download'
import { driveTakesBooks } from '../drive'
import {
  type BookGroup,
  type Shelved,
  bookGroupsOf,
  getBookGroupsEq,
} from '../group'
import { unreadCount } from '../library'
import { useLongPress } from '../long-press'
import {
  ICON_BUTTON,
  PANEL_HEADER,
  SIDE_ROW,
  TOUCH_ROW,
  emptyView,
} from '../style'
import { type Model, type Msg, openIdOf } from '../type'

// The Books panel: the books of the library, each a row of its own

// What was read from a book: its title and author, and the count of its
// chapters not read yet
export interface BookRead {
  title: string
  author: string | null
  unread: number
}

export const BookReadEq: EqClass.Eq<BookRead> = EqClass.struct<BookRead>({
  title: S.Eq,
  author: NullableEq(S.Eq),
  unread: N.Eq,
})

// A book of the library: what was read from it, or its file name while it
// is read, or why it cannot be (a book bought in Apple Books)
export interface BookRow {
  id: string
  fileName: string
  inDrive: boolean
  read: BookRead | null
  error: string | null
  // The book open
  current: boolean
  // It can move to Google Drive
  movable: boolean
  // A book of Drive being downloaded, or whose download failed
  download: Download | null
}

export const BookRowEq: EqClass.Eq<BookRow> = EqClass.struct<BookRow>({
  id: S.Eq,
  fileName: S.Eq,
  inDrive: B.Eq,
  read: NullableEq(BookReadEq),
  error: NullableEq(S.Eq),
  current: B.Eq,
  movable: B.Eq,
  download: NullableEq(DownloadEq),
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

const BookRowView = ({
  row: { id, fileName, inDrive, read, error, current, movable, download },
  touch,
  dispatch,
}: BookRowProps) => {
  // A book of Drive not read here yet is downloaded when opened
  const readable = error === null && (read !== null || inDrive)
  const name = read?.title ?? fileName
  const title = read?.title ?? fileName.replace(/\.epub$/i, '')
  const openActions = () =>
    dispatch(openActionsMsg({ _tag: 'Book', id, title, inDrive, movable }))
  // On the row, as the button of a book that cannot be read is disabled
  const longPress = useLongPress(touch ? openActions : null)
  return (
    <li {...longPress} className={clsx('group relative', touch && TOUCH_ROW)}>
      <button
        type='button'
        aria-current={current ? 'page' : undefined}
        disabled={!readable}
        title={error ?? undefined}
        onClick={() => dispatch({ _tag: 'OpenBook', id })}
        className={clsx(
          SIDE_ROW,
          // The count of the chapters not read at the right edge, lined up
          // down the panel; the buttons of the row cover it on hover
          'items-start',
          // Room for the actions button of a device with no hover
          touch && 'pr-10',
          'disabled:cursor-default disabled:opacity-60',
          current && 'bg-theme-hover font-medium',
        )}
      >
        <IconBook size='0.875rem' className='mt-0.5 shrink-0' />
        <span className='flex min-w-0 flex-1 flex-col'>
          <span className='truncate'>{title}</span>
          <span className='text-theme-text-muted truncate text-xs font-normal'>
            {error !== null
              ? 'Cannot be opened (locked to Apple Books?)'
              : (read?.author ?? '')}
          </span>
        </span>
        {/* The chapters not read yet, as the unread count of a feed */}
        {read !== null && unreadCountView(read.unread)}
      </button>
      {download !== null &&
        downloadView({ id, title, download, compact: true, dispatch })}
      {touch &&
        actionsButtonView({
          title,
          onClick: openActions,
          className: 'absolute top-1 right-1 p-1.5',
        })}
      {!touch && movable && (
        <button
          type='button'
          aria-label={`Move ${name} to Google Drive`}
          title='Move the book to Google Drive, to read it on every device'
          onClick={() =>
            dispatch({
              _tag: 'OpenDialog',
              dialog: { _tag: 'MoveToDrive', id },
            })
          }
          className={clsx(
            ICON_BUTTON,
            'text-theme-text-muted bg-theme-hover absolute top-1 right-8 opacity-0 group-hover:opacity-100 focus:opacity-100',
          )}
        >
          <IconCloudUpload size='0.875rem' />
        </button>
      )}
      {!touch && (
        <button
          type='button'
          aria-label={`Remove ${name}`}
          title={
            inDrive
              ? 'Move the book to the trash of Google Drive'
              : 'Move the book to the Trash'
          }
          onClick={() =>
            dispatch({ _tag: 'OpenDialog', dialog: { _tag: 'RemoveBook', id } })
          }
          className={clsx(
            ICON_BUTTON,
            'text-theme-text-muted bg-theme-hover absolute top-1 right-1 opacity-0 group-hover:opacity-100 focus:opacity-100',
          )}
        >
          <IconTrash size='0.875rem' />
        </button>
      )}
    </li>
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
    dispatch: EqAlways,
  })

// A group: its row opens and closes it, and when open its books follow,
// then its subfolders, each a group of its own. A line parts the groups of
// the top (each library folder and Google Drive), not the subfolders
const groupView = (
  group: BookGroup<BookRow>,
  closedGroups: string[],
  touch: boolean,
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
        <ul aria-label={group.name} className='flex flex-col gap-0.5 pl-4'>
          {group.books.map((row) => (
            <BookRowMemo
              key={row.id}
              row={row}
              touch={touch}
              dispatch={dispatch}
            />
          ))}
          {group.groups.map((sub) =>
            groupView(sub, closedGroups, touch, dispatch),
          )}
          {empty && (
            <li className='text-theme-text-muted py-1 pl-2 text-xs'>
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
  dispatch,
}: BooksPanelProps) => (
  <>
    <header {...handle} className={PANEL_HEADER}>
      <h2 className='flex-1 text-sm font-semibold'>Books</h2>
      {adding && (
        <IconLoader2
          size='0.875rem'
          aria-label='Adding books'
          className='text-theme-text-muted animate-spin'
        />
      )}
      <button
        type='button'
        aria-label='Add books'
        title={
          takesBooks
            ? 'Add EPUB books: uploaded to Google Drive'
            : 'Add EPUB books: copied into the folder new books go to'
        }
        onClick={() => dispatch({ _tag: 'AddBooks', from: 'file' })}
        className={ICON_BUTTON}
      >
        <IconPlus size='0.875rem' />
      </button>
      {canImport && (
        <button
          type='button'
          aria-label='Import from Google Drive'
          title='Import from Google Drive: pick EPUB books anywhere in your Drive, read where they are'
          onClick={() => dispatch({ _tag: 'ImportFromDrive' })}
          disabled={driveBusy}
          className={clsx(ICON_BUTTON, 'disabled:opacity-50')}
        >
          <IconCloudDownload size='0.875rem' />
        </button>
      )}
      <button
        type='button'
        aria-label='Look for new books'
        title='Look for new books in the library folders'
        onClick={() => dispatch({ _tag: 'Rescan' })}
        className={ICON_BUTTON}
      >
        <IconRefresh size='0.875rem' />
      </button>
      {!ON_PHONE && (
        <button
          type='button'
          aria-label='Add the Apple Books folder'
          title='Add the folder of Apple Books to the library: its books are read where they are (not the ones bought in its store, which only Apple Books can open)'
          onClick={() => dispatch({ _tag: 'AddFolder', from: 'apple-books' })}
          className={ICON_BUTTON}
        >
          <IconBrandApple size='0.875rem' />
        </button>
      )}
    </header>
    <div className={clsx('flex min-h-0 flex-1 flex-col p-2', SCROLLBAR)}>
      {groups === null ? (
        emptyView('Looking for your books…')
      ) : groups.every(
          (group) => group.books.length === 0 && group.groups.length === 0,
        ) ? (
        <>
          <button
            type='button'
            onClick={() => dispatch({ _tag: 'AddBooks', from: 'file' })}
            className={clsx(SIDE_ROW, 'text-theme-text-muted')}
          >
            <IconPlus size='0.875rem' />
            Add your first book
          </button>
          {!ON_PHONE && (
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
            ON_PHONE
              ? `Your books are the EPUB files of the R7E Ebook Reader folder of the Files app, under ${PHONE_FOLDER}. Add books with the +, or put them in that folder.`
              : 'Your books are the EPUB files in your library folders (Settings, Library). Add books with the +, drop them on the window, or add the folder of Apple Books.',
          )}
        </>
      ) : (
        <ul aria-label='Books' className='flex flex-col gap-1.5'>
          {groups.map((group) =>
            groupView(group, closedGroups, touch, dispatch, true),
          )}
        </ul>
      )}
    </div>
  </>
)

export const BooksPanelMemo = memo(BooksPanelView, BooksPanelPropsEq.equals)

// The books of the library, each with where it is kept, for the groups of
// the Books panel
const shelvedOf = (model: Model, takesBooks: boolean): Shelved<BookRow>[] => {
  const open = openIdOf(model)
  return (model.library?.files ?? []).map((file): Shelved<BookRow> => {
    const book = model.books.find((each) => each.id === file.id) ?? null
    const error = model.unreadable[file.id] ?? null
    const inDrive = file.source === 'drive'
    const row: BookRow = {
      id: file.id,
      fileName: file.fileName,
      inDrive,
      read:
        book === null
          ? null
          : {
              title: book.title,
              author: book.author,
              unread: unreadCount(book) ?? 0,
            },
      error,
      current: open === file.id,
      download: model.downloads[file.id] ?? null,
      movable: !inDrive && takesBooks && error === null && !model.driveBusy,
    }
    return {
      row,
      source: file.source,
      folder: file.folder,
      subfolder: file.subfolder,
      sortKey: row.read?.title ?? row.fileName,
    }
  })
}

// What the Books panel shows of the model
export const booksPanelProps = (
  model: Model,
  handle: DragHandle,
  dispatch: Dispatcher<Msg>,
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
    dispatch,
  }
}
