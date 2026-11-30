/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { IconCheck, IconCircle, IconCircleFilled } from '@tabler/icons-react'

// How the apps show what is not read yet: a dot before the title, the
// title in a heavier weight, a count of what is left, and a control that
// marks one entry read or not read. An RSS article and a chapter of a book
// look the same

// The dot before an entry: drawn for a read one too, in no color, so the
// titles of a list stay lined up
export const unreadDotView = (read: boolean, size = '0.5rem') =>
  read ? (
    <IconCircle size={size} className='shrink-0 text-transparent' />
  ) : (
    <IconCircleFilled size={size} className='text-theme-accent shrink-0' />
  )

// The weight of the title of an entry not read yet
export const UNREAD_TITLE = 'font-semibold'

// How many entries are not read yet, nothing when none is left
export const unreadCountView = (count: number) =>
  count > 0 && (
    <span className='text-theme-text-muted text-xs tabular-nums'>{count}</span>
  )

// The control that marks an entry: what it does, and its icon
export const markLabel = (read: boolean): string =>
  read ? 'Mark as unread' : 'Mark as read'

export const markIconView = (read: boolean) =>
  read ? <IconCircleFilled size='0.75rem' /> : <IconCheck size='0.875rem' />
