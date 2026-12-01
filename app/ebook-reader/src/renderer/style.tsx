/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// The classes the views of the ebook reader share, and the text of an
// empty panel

export const SIDE_ROW =
  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-theme-hover'
// The two lines of a book row in the Books panel: each holds one line,
// set by its line height whatever it says, so every row has one height. A
// phone size changes these, not the row
export const BOOK_ROW_TITLE = 'truncate text-sm leading-5'
export const BOOK_ROW_DETAIL =
  'flex min-w-0 items-center gap-1 text-xs leading-4 font-normal'
// The rows of the table of contents follow the size of the text of the
// book, a step smaller (`em` of the panel, set from the reading settings:
// 14px for the 16px of a new reader)
export const TOC_ROW =
  'flex w-full items-baseline gap-2 rounded-md px-2 py-1.5 text-left text-[0.875em] hover:bg-theme-hover'
// A row a long press opens the actions of, on a device with no hover: the
// press neither selects its text nor opens the menu of the system
export const TOUCH_ROW = 'select-none [-webkit-touch-callout:none]'
export const BUTTON =
  'border-theme-line hover:bg-theme-hover flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs disabled:opacity-50'
// One height for every panel header, so their bottom lines meet across the
// window; the header is also the handle that drags its panel
export const PANEL_HEADER =
  'border-theme-line flex h-12 shrink-0 cursor-grab items-center gap-2 border-b px-4 active:cursor-grabbing'
export const ICON_BUTTON =
  'hover:bg-theme-hover rounded-md p-1.5 disabled:opacity-50'

export const emptyView = (text: string) => (
  <p className='text-theme-text-muted px-4 py-6 text-center text-sm'>{text}</p>
)
