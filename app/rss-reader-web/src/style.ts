/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// The classes and formats the views of the reader share (the date of an
// article is worked out with the props of a view: it reads the year of
// today)

export const BUTTON =
  'border-theme-line hover:bg-theme-hover flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs disabled:opacity-50'

// The header of a panel, also the handle that drags the panel elsewhere
// (`DragHandle`)
// One height for every panel header, so their bottom lines meet across the
// page: whatever else a panel tells goes under its header
// On a phone never under 48px, room for its 44pt buttons at the smallest
// text size of the system too (`reader.css`)
export const PANEL_HEADER =
  'border-theme-line flex h-12 shrink-0 cursor-grab items-center gap-2 border-b px-4 active:cursor-grabbing max-md:h-[max(3rem,48px)]'

const dateFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
})
const dateYearFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

export const dateLabel = (time: number) =>
  new Date(time).getFullYear() === new Date().getFullYear()
    ? dateFormat.format(time)
    : dateYearFormat.format(time)
