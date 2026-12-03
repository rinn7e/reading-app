/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { IconHistory, IconWand } from '@tabler/icons-react'
import clsx from 'clsx'

// The classes the views of the ebook reader share, and the text of an
// empty panel

// On a phone a row has the room of a list of iOS around its text
// (`doc/ios-design.md`)
export const SIDE_ROW =
  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-theme-hover max-md:py-3'
// The two lines of a book row in the Books panel: each holds one line,
// set by its line height whatever it says, so every row has one height. A
// phone size changes these, not the row: there the two lines and the
// padding of `SIDE_ROW` make it 68pt tall, as a two-line row of a list of
// iOS
export const BOOK_ROW_TITLE =
  'truncate text-sm leading-5 max-md:leading-[1.3rem]'
export const BOOK_ROW_DETAIL =
  'flex min-w-0 items-center gap-1 text-xs leading-4 font-normal max-md:leading-[1.2rem]'
// A book row on a phone: 20pt from the side, its icon 24pt with 16pt to the
// text. The progress bar of a download starts under the text, the sum of
// the three: 0.75rem, 1.4rem and 1rem (`BOOK_TEXT_START`), which follows
// these two
export const BOOK_ROW_PHONE = 'max-md:gap-4 max-md:pl-3'
export const BOOK_ICON_PHONE = 'max-md:size-[1.4rem]'
export const BOOK_TEXT_START = 'max-md:left-[3.15rem]'
// The rows of the table of contents follow the size of the text of the
// book, smaller (`em` of the panel, set from the reading settings: 0.75
// of it, 15px for the 20px of a new reader on a computer; the room of a
// row for its mark control counts on it, `panel/toc.tsx`). On a phone a
// little larger, 17/18 of it, so 17pt for a book read at 18px, 44pt tall
// at least (`reader.css`), with the room of a list of iOS around its text
export const TOC_ROW =
  'flex w-full items-baseline gap-2 rounded-md px-2 py-1.5 text-left text-[calc(1em*0.75)] hover:bg-theme-hover max-md:py-[0.75em] max-md:text-[calc(1em*17/18)]'
// A row a long press opens the actions of, on a device with no hover: the
// press neither selects its text nor opens the menu of the system
export const TOUCH_ROW = 'select-none [-webkit-touch-callout:none]'
export const BUTTON =
  'border-theme-line hover:bg-theme-hover flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs disabled:opacity-50'
// One height for every panel header, so their bottom lines meet across the
// window; the header is also the handle that drags its panel
// On a phone never under 48px, room for its 44pt buttons at the smallest
// text size of the system too (`reader.css`)
export const PANEL_HEADER =
  'border-theme-line flex h-12 shrink-0 cursor-grab items-center gap-2 border-b px-4 active:cursor-grabbing max-md:h-[max(3rem,48px)]'
export const ICON_BUTTON =
  'hover:bg-theme-hover rounded-md p-1.5 disabled:opacity-50'

export const emptyView = (text: string) => (
  <p className='text-theme-text-muted px-4 py-6 text-center text-sm'>{text}</p>
)

// A badge after the name of a row: a plain outline in the muted text, sized
// by the row it is in
const BADGE =
  'border-theme-line text-theme-text-muted shrink-0 rounded border px-1 leading-normal font-normal whitespace-nowrap'

// The mark of what was read last: the book read most recently in the
// Books panel, and the entry of its contents that holds the place reached
export const lastReadBadgeView = (className: string) => (
  <>
    {/* A space, so a screen reader says the mark as a word of its own */}{' '}
    <span className={clsx(BADGE, className)}>Last read</span>
  </>
)

// The marks of an entry of the contents, as icons where a row has no room
// for words: the entry of the place reached (Last read), and an entry the
// app added for a chapter the contents of the book skip (Not in contents).
// Muted, sized from the text of the row, their words for a screen reader,
// and on a desktop in the tooltip the row gives them
export const lastReadIconView = () => (
  <span className='text-theme-text-muted inline-flex shrink-0 self-center'>
    <IconHistory size='0.8em' aria-hidden='true' />
    <span className='sr-only'>Last read</span>
  </span>
)

export const addedIconView = () => (
  <span className='text-theme-text-muted inline-flex shrink-0 self-center'>
    <IconWand size='0.8em' aria-hidden='true' />
    <span className='sr-only'>not in the contents of the book</span>
  </span>
)
