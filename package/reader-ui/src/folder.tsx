/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
  IconChevronDown,
  IconChevronRight,
  IconFolder,
  IconFolderOpen,
} from '@tabler/icons-react'
import clsx from 'clsx'
import { type ReactNode } from 'react'

import { unreadCountView } from './unread'

// The row of a folder in a side panel, the same in every app: a chevron
// that opens and closes it, then its icon, its name and, where the app
// wants it, the count of what is not read under it. A folder of feeds of
// the RSS reader and a group of books of the ebook reader look the same

// On a phone, the room of a list of iOS around its text
// (`doc/ios-design.md`)
const FOLDER_ROW =
  'flex w-full min-w-0 items-center gap-2 rounded-md py-1.5 pr-2 pl-1 text-left text-sm hover:bg-theme-hover max-md:py-3'

// The icon of a folder, open or closed
export const folderIconView = (open: boolean) =>
  open ? (
    <IconFolderOpen
      size='0.875rem'
      className='text-theme-text-muted shrink-0'
    />
  ) : (
    <IconFolder size='0.875rem' className='text-theme-text-muted shrink-0' />
  )

export interface FolderRowArgs {
  name: string
  open: boolean
  // What is not read under it, none to show no count
  count?: number
  onToggle: () => void
  // What a press on the row does besides its chevron: the RSS reader
  // selects the folder; with none, the row opens and closes it too
  select?: { selected: boolean; onSelect: () => void }
  // The icon, the folder icon by default
  icon?: ReactNode
  // Classes of the row, such as the look of a drop target
  className?: string
  // Drawn after the row, such as the button of its menu
  children?: ReactNode
}

export const folderRowView = ({
  name,
  open,
  count,
  onToggle,
  select,
  icon,
  className,
  children,
}: FolderRowArgs) => (
  <div
    className={clsx('group relative flex items-center rounded-md', className)}
  >
    {/* Where the row itself opens and closes the folder, the chevron is
        the same button again, so it is left out of the keys and of what a
        screen reader reads */}
    <button
      type='button'
      aria-label={open ? `Close ${name}` : `Open ${name}`}
      title={open ? `Close ${name}` : `Open ${name}`}
      aria-expanded={open}
      {...(select === undefined && {
        tabIndex: -1,
        'aria-hidden': true,
        // A click leaves the focus where it was, never on a hidden button
        onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
      })}
      onClick={onToggle}
      className='text-theme-text-muted hover:bg-theme-hover hover:text-theme-text-main shrink-0 rounded-md p-1'
    >
      {open ? (
        <IconChevronDown size='0.875rem' />
      ) : (
        <IconChevronRight size='0.875rem' />
      )}
    </button>
    <button
      type='button'
      aria-current={select?.selected === true ? 'page' : undefined}
      aria-expanded={select === undefined ? open : undefined}
      onClick={select?.onSelect ?? onToggle}
      className={clsx(
        FOLDER_ROW,
        select?.selected === true && 'bg-theme-hover font-medium',
        // On a phone what is drawn after the row (a button that shows
        // there always) sits at its end, 44pt wide: the row ends before it
        children !== undefined && 'max-md:pr-[calc(44px+0.25rem)]',
      )}
    >
      {icon ?? folderIconView(open)}
      <span className='min-w-0 flex-1 truncate'>{name}</span>
      {count !== undefined && unreadCountView(count)}
    </button>
    {children}
  </div>
)
