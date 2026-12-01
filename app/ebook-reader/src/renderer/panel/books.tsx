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
import { type DragHandle, DragHandleEq } from 'reader-ui/layout/view'
import { SCROLLBAR } from 'reader-ui/style'
import { unreadCountView } from 'reader-ui/unread'
import { type Dispatcher } from 'tea-cup-fp'

import { driveTakesBooks } from '../drive'
import { unreadCount } from '../library'
import { ICON_BUTTON, PANEL_HEADER, SIDE_ROW, emptyView } from '../style'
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
}

export const BookRowEq: EqClass.Eq<BookRow> = EqClass.struct<BookRow>({
  id: S.Eq,
  fileName: S.Eq,
  inDrive: B.Eq,
  read: NullableEq(BookReadEq),
  error: NullableEq(S.Eq),
  current: B.Eq,
  movable: B.Eq,
})

export interface BookRowProps {
  row: BookRow
  dispatch: Dispatcher<Msg>
}

export const BookRowPropsEq: EqClass.Eq<BookRowProps> =
  EqClass.struct<BookRowProps>({ row: BookRowEq, dispatch: EqAlways })

const BookRowView = ({
  row: { id, fileName, inDrive, read, error, current, movable },
  dispatch,
}: BookRowProps) => {
  // A book of Drive not read here yet is downloaded when opened
  const readable = error === null && (read !== null || inDrive)
  const name = read?.title ?? fileName
  return (
    <li className='group relative'>
      <button
        type='button'
        aria-current={current ? 'page' : undefined}
        disabled={!readable}
        title={error ?? undefined}
        onClick={() => dispatch({ _tag: 'OpenBook', id })}
        className={clsx(
          SIDE_ROW,
          movable ? 'items-start pr-16' : 'items-start pr-9',
          'disabled:cursor-default disabled:opacity-60',
          current && 'bg-theme-hover font-medium',
        )}
      >
        <IconBook size='0.875rem' className='mt-0.5 shrink-0' />
        <span className='flex min-w-0 flex-1 flex-col'>
          <span className='truncate'>
            {read?.title ?? fileName.replace(/\.epub$/i, '')}
          </span>
          <span className='text-theme-text-muted flex items-center gap-1 truncate text-xs font-normal'>
            {inDrive && (
              <IconBrandGoogleDrive
                size='0.75rem'
                aria-label='In Google Drive'
                className='shrink-0'
              />
            )}
            {error !== null
              ? 'Cannot be opened (locked to Apple Books?)'
              : read === null
                ? inDrive
                  ? 'Google Drive'
                  : 'Reading…'
                : (read.author ?? '')}
          </span>
        </span>
        {/* The chapters not read yet, as the unread count of a feed */}
        {read !== null && unreadCountView(read.unread)}
      </button>
      {movable && (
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
            'text-theme-text-muted absolute top-1 right-8 opacity-0 group-hover:opacity-100 focus:opacity-100',
          )}
        >
          <IconCloudUpload size='0.875rem' />
        </button>
      )}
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
          'text-theme-text-muted absolute top-1 right-1 opacity-0 group-hover:opacity-100 focus:opacity-100',
        )}
      >
        <IconTrash size='0.875rem' />
      </button>
    </li>
  )
}

export const BookRowMemo = memo(BookRowView, BookRowPropsEq.equals)

export interface BooksPanelProps {
  handle: DragHandle
  // The books by title, none before the library is first looked at
  rows: BookRow[] | null
  // Books found are being read for their title
  adding: boolean
  // Google Drive takes the books added (`driveTakesBooks`)
  driveTakesBooks: boolean
  // Books can be imported from Google Drive: connected, in a build with the
  // Picker; offered, and disabled while something waits on Drive
  canImport: boolean
  driveBusy: boolean
  dispatch: Dispatcher<Msg>
}

export const BooksPanelPropsEq: EqClass.Eq<BooksPanelProps> =
  EqClass.struct<BooksPanelProps>({
    handle: DragHandleEq,
    rows: NullableEq(A.getEq(BookRowEq)),
    adding: B.Eq,
    driveTakesBooks: B.Eq,
    canImport: B.Eq,
    driveBusy: B.Eq,
    dispatch: EqAlways,
  })

const BooksPanelView = ({
  handle,
  rows,
  adding,
  driveTakesBooks: takesBooks,
  canImport,
  driveBusy,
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
      <button
        type='button'
        aria-label='Add the Apple Books folder'
        title='Add the folder of Apple Books to the library: its books are read where they are (not the ones bought in its store, which only Apple Books can open)'
        onClick={() => dispatch({ _tag: 'AddFolder', from: 'apple-books' })}
        className={ICON_BUTTON}
      >
        <IconBrandApple size='0.875rem' />
      </button>
    </header>
    <div className={clsx('flex min-h-0 flex-1 flex-col p-2', SCROLLBAR)}>
      {rows === null ? (
        emptyView('Looking for your books…')
      ) : rows.length === 0 ? (
        <>
          <button
            type='button'
            onClick={() => dispatch({ _tag: 'AddBooks', from: 'file' })}
            className={clsx(SIDE_ROW, 'text-theme-text-muted')}
          >
            <IconPlus size='0.875rem' />
            Add your first book
          </button>
          <button
            type='button'
            onClick={() => dispatch({ _tag: 'AddFolder', from: 'apple-books' })}
            className={clsx(SIDE_ROW, 'text-theme-text-muted')}
          >
            <IconBrandApple size='0.875rem' />
            Add the Apple Books folder
          </button>
          {emptyView(
            'Your books are the EPUB files in your library folders (Settings, Library). Add books with the +, drop them on the window, or add the folder of Apple Books.',
          )}
        </>
      ) : (
        <ul aria-label='Books' className='flex flex-col gap-0.5'>
          {rows.map((row) => (
            <BookRowMemo key={row.id} row={row} dispatch={dispatch} />
          ))}
        </ul>
      )}
    </div>
  </>
)

export const BooksPanelMemo = memo(BooksPanelView, BooksPanelPropsEq.equals)

// The books of the library by title, as the Books panel shows them
const bookRowsOf = (model: Model, takesBooks: boolean): BookRow[] => {
  const open = openIdOf(model)
  return (model.library?.files ?? [])
    .map((file): BookRow => {
      const book = model.books.find((each) => each.id === file.id) ?? null
      const error = model.unreadable[file.id] ?? null
      const inDrive = file.source === 'drive'
      return {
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
        movable: !inDrive && takesBooks && error === null && !model.driveBusy,
      }
    })
    .sort((a, b) =>
      (a.read?.title ?? a.fileName).localeCompare(b.read?.title ?? b.fileName),
    )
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
    rows: model.library === null ? null : bookRowsOf(model, takesBooks),
    adding: model.readingTitles > 0,
    driveTakesBooks: takesBooks,
    canImport:
      model.drive.token !== null && model.library?.drive.canImport === true,
    driveBusy: model.driveBusy,
    dispatch,
  }
}
