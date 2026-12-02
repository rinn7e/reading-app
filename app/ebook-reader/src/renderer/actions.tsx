/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as Drawer from '@rinn7e/tea-cup-drawer'
import { DrawerMemo, drawerHandleView } from '@rinn7e/tea-cup-drawer/component'
import { EqAlways } from '@rinn7e/tea-cup-prelude'
import {
  IconCloudUpload,
  IconDots,
  IconLink,
  IconPencil,
  IconShare,
  IconTrash,
} from '@tabler/icons-react'
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import * as O from 'fp-ts/Option'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { type ReactElement, type ReactNode, memo } from 'react'
import { markIconView, markLabel } from 'reader-ui/unread'
import { type Dispatcher } from 'tea-cup-fp'

import { ON_PHONE } from './app'
import { type Dialog, type Msg } from './type'

// The actions of a row on a device with no hover: what a mouse reaches
// from the buttons a hover shows (a book, an entry of the table of
// contents), its actions button or a long press on the row opens in a
// drawer from the bottom of the window (`@rinn7e/tea-cup-drawer`), one
// row at a time

// A device with no hover: a phone, a tablet. Its primary pointer is a
// finger (`pointer: coarse`), or nothing hovers at all (`hover: none`); a
// laptop with a touch screen keeps its mouse, and its hover buttons
export const hasNoHover = (): boolean =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(hover: none), (pointer: coarse)').matches

// The row whose actions the drawer shows, as it was when it opened. A
// sync or a scan may change the row meanwhile; the drawer closes once an
// action is picked, and the action asks first in a dialog worked out from
// the model as it is then, as the hover button does
export type RowActions =
  | {
      _tag: 'Book'
      id: string
      title: string
      inDrive: boolean
      // It can move to Google Drive
      movable: boolean
      // The URL of a book added from the web, none for another book
      url: string | null
      // What the drawer tells under the title: what a dead link of a book
      // of the web means, which a touch screen has no hover to show
      note: string | null
    }
  // An entry of the contents of the book `book`, open when it opened
  | {
      _tag: 'Entry'
      book: string
      chapter: number
      label: string
      read: boolean
    }
  // A bookmark of the book `book`, open when it opened: its name or words
  | { _tag: 'Bookmark'; book: string; id: string; title: string }

export const RowActionsEq: EqClass.Eq<RowActions> = EqClass.fromEquals(
  (x, y) => {
    switch (x._tag) {
      case 'Book':
        return (
          y._tag === 'Book' &&
          S.Eq.equals(x.id, y.id) &&
          S.Eq.equals(x.title, y.title) &&
          B.Eq.equals(x.inDrive, y.inDrive) &&
          B.Eq.equals(x.movable, y.movable) &&
          x.url === y.url &&
          x.note === y.note
        )
      case 'Entry':
        return (
          y._tag === 'Entry' &&
          S.Eq.equals(x.book, y.book) &&
          N.Eq.equals(x.chapter, y.chapter) &&
          S.Eq.equals(x.label, y.label) &&
          B.Eq.equals(x.read, y.read)
        )
      case 'Bookmark':
        return (
          y._tag === 'Bookmark' &&
          S.Eq.equals(x.book, y.book) &&
          S.Eq.equals(x.id, y.id) &&
          S.Eq.equals(x.title, y.title)
        )
    }
  },
)

// What an action of the drawer does, the same as the hover button of its
// row: open the dialog that asks to move or remove a book, copy the URL or
// the share link of a book of the web, or mark a chapter. Only these: the
// drawer runs nothing else (`actionsUpdate`)
export type RowActionMsg =
  | {
      _tag: 'OpenDialog'
      dialog: Extract<Dialog, { _tag: 'MoveToDrive' | 'RemoveBook' }>
    }
  | { _tag: 'CopyBookUrl'; url: string }
  | { _tag: 'CopyShareLink'; url: string }
  // A chapter of `book`, marked only while that book is open
  | { _tag: 'MarkChapter'; book: string; chapter: number; read: boolean }
  // A bookmark of `book`, renamed or removed only while that book is open
  | { _tag: 'RenameBookmark'; book: string; id: string }
  | { _tag: 'RemoveBookmark'; book: string; id: string }

// An action of the drawer: a full width button, its icon and label, and
// the message it sends as the drawer closes
export interface RowAction {
  label: string
  icon: ReactNode
  msg: RowActionMsg
  danger: boolean
}

// What a row offers: the same as its buttons on hover
export const rowActionsOf = (row: RowActions): RowAction[] => {
  switch (row._tag) {
    case 'Book':
      return [
        ...(row.movable
          ? [
              {
                label: 'Move to Google Drive',
                icon: <IconCloudUpload size='1.125rem' />,
                msg: {
                  _tag: 'OpenDialog',
                  dialog: { _tag: 'MoveToDrive', id: row.id },
                },
                danger: false,
              } satisfies RowAction,
            ]
          : []),
        ...(row.url !== null
          ? [
              {
                label: 'Copy link',
                icon: <IconLink size='1.125rem' />,
                msg: { _tag: 'CopyBookUrl', url: row.url },
                danger: false,
              } satisfies RowAction,
              {
                label: 'Copy share link',
                icon: <IconShare size='1.125rem' />,
                msg: { _tag: 'CopyShareLink', url: row.url },
                danger: false,
              } satisfies RowAction,
            ]
          : []),
        {
          // An iPhone has no Trash: the file is gone; a book of the web
          // leaves the library, nothing on the web changes
          label: row.inDrive
            ? 'Move to the trash of Google Drive'
            : row.url !== null
              ? 'Remove from the library'
              : ON_PHONE
                ? 'Delete'
                : 'Remove',
          icon: <IconTrash size='1.125rem' />,
          msg: {
            _tag: 'OpenDialog',
            dialog: { _tag: 'RemoveBook', id: row.id },
          },
          danger: true,
        },
      ]
    case 'Entry':
      return [
        {
          label: markLabel(row.read),
          icon: markIconView(row.read),
          msg: {
            _tag: 'MarkChapter',
            book: row.book,
            chapter: row.chapter,
            read: !row.read,
          },
          danger: false,
        },
      ]
    case 'Bookmark':
      return [
        {
          label: 'Rename',
          icon: <IconPencil size='1.125rem' />,
          msg: { _tag: 'RenameBookmark', book: row.book, id: row.id },
          danger: false,
        },
        {
          label: 'Remove bookmark',
          icon: <IconTrash size='1.125rem' />,
          msg: { _tag: 'RemoveBookmark', book: row.book, id: row.id },
          danger: true,
        },
      ]
  }
}

// The actions button of a row on a device with no hover: it opens the same
// drawer as a long press, which it shows is there, and is reached by a
// keyboard and a screen reader as the hover buttons are with a mouse
export const actionsButtonView = ({
  title,
  onClick,
  className,
}: {
  title: string
  onClick: () => void
  className: string
}) => (
  <button
    type='button'
    aria-label={`Actions of ${title}`}
    aria-haspopup='dialog'
    onClick={onClick}
    className={clsx(
      // A hit area of about 44 px, the size of a finger, around a small icon;
      // on a phone the button itself is 44pt (`reader.css`), so the area
      // would reach the rows around it
      'text-theme-text-muted hover:bg-theme-hover flex items-center justify-center rounded-md before:absolute before:-inset-2 before:content-[""] max-md:before:hidden',
      className,
    )}
  >
    <IconDots size='1em' />
  </button>
)

const titleOf = (row: RowActions): string => {
  switch (row._tag) {
    case 'Book':
      return row.title
    case 'Entry':
      return row.label
    case 'Bookmark':
      return row.title
  }
}

// A book, an entry and a bookmark never share a key, and an entry of another chapter
// or of another book is another row: a pick of an older row is dropped
export const actionsKey = (row: RowActions): string => {
  switch (row._tag) {
    case 'Book':
      return `book:${row.id}`
    case 'Entry':
      return `entry:${row.book}:${row.chapter}`
    case 'Bookmark':
      return `bookmark:${row.book}:${row.id}`
  }
}

const TITLE_ID = 'row-actions-title'

// The look of the window: its palette, a line above and no shadow. The
// drawer stays above the home indicator of a phone
const contentView = ({ attrs, className, children }: Drawer.ContentUiArg) => (
  <div
    {...attrs}
    className={clsx(
      'bg-theme-panel text-theme-text-main border-theme-line flex max-h-[96%] flex-col rounded-t-2xl border-t pb-[max(env(safe-area-inset-bottom),1rem)] outline-none',
      className,
    )}
  >
    {children}
  </div>
)

const overlayView = ({ attrs, className }: Drawer.OverlayUiArg) => (
  <div {...attrs} className={clsx('bg-black/40', className)} />
)

// Centred on a row of its own, spaced by the padding of the row
const handleView = ({ attrs, className, children }: Drawer.HandleUiArg) => (
  <div className='flex shrink-0 justify-center py-3'>
    <div
      {...attrs}
      className={clsx(
        'bg-theme-line h-[5px] w-9 cursor-grab rounded-full',
        className,
      )}
    >
      {children}
    </div>
  </div>
)

export const ACTIONS_CONFIG: Drawer.Config<RowActions> = Drawer.defaultConfig(
  'row-actions',
  actionsKey,
  { label: { _tag: 'ElementId', id: TITLE_ID }, describedBy: O.none },
  { content: contentView, overlay: overlayView, handle: handleView },
)

export type ActionsModel = Drawer.Model<RowActions>
export type ActionsMsg = Drawer.Msg<RowActions, RowActionMsg>

// Opens the drawer with the actions of a row: a long press on it, or its
// actions button
export const openActionsMsg = (row: RowActions): Msg => ({
  _tag: 'Actions',
  msg: { _tag: 'Open', internal: row },
})

export const initActions = (): ActionsModel =>
  Drawer.defaultModel(ACTIONS_CONFIG)

export const ActionsModelEq: EqClass.Eq<ActionsModel> =
  Drawer.getModelEq(RowActionsEq)

// The drawer: the title of the row, then a button per action, each closing
// the drawer as it sends its message (`ContentMsg`, intercepted in
// `update`)
const contentOf = (
  row: RowActions,
  contentDispatch: Dispatcher<RowActionMsg>,
  drawerDispatch: Dispatcher<ActionsMsg>,
): ReactElement => (
  <>
    {drawerHandleView(ACTIONS_CONFIG, drawerDispatch)}
    <h2
      id={TITLE_ID}
      className='truncate px-5 pb-2 text-center text-sm font-semibold'
    >
      {titleOf(row)}
    </h2>
    {row._tag === 'Book' && row.note !== null && (
      <p className='text-theme-danger px-5 pb-2 text-center text-sm'>
        {row.note}
      </p>
    )}
    <ul className='flex flex-col gap-1 px-3'>
      {rowActionsOf(row).map((action) => (
        <li key={action.label}>
          <button
            type='button'
            onClick={() => contentDispatch(action.msg)}
            className={clsx(
              'hover:bg-theme-hover active:bg-theme-hover flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-base',
              action.danger && 'text-theme-danger',
            )}
          >
            <span className='flex w-5 shrink-0 justify-center'>
              {action.icon}
            </span>
            {action.label}
          </button>
        </li>
      ))}
    </ul>
  </>
)

export interface ActionsDrawerProps {
  model: ActionsModel
  dispatch: Dispatcher<ActionsMsg>
}

export const ActionsDrawerPropsEq: EqClass.Eq<ActionsDrawerProps> =
  EqClass.struct<ActionsDrawerProps>({
    model: ActionsModelEq,
    dispatch: EqAlways,
  })

const ActionsDrawerView = ({ model, dispatch }: ActionsDrawerProps) => (
  <DrawerMemo<RowActions, RowActionMsg, null>
    model={model}
    dispatch={dispatch}
    itemEq={RowActionsEq}
    parent={null}
    parentEq={EqAlways}
    renderContent={(row, contentDispatch) =>
      contentOf(row, contentDispatch, dispatch)
    }
  />
)

export const ActionsDrawerMemo = memo(
  ActionsDrawerView,
  ActionsDrawerPropsEq.equals,
)
