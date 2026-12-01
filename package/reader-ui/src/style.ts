/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import clsx from 'clsx'

// Thin scrollbars for the areas that scroll inside themselves, as in the
// other apps of the maintainer, so the page itself never scrolls. The
// colors and the radius go through the variables of `tailwind-scrollbar`:
// its `scrollbar-thumb-*` classes clash with the ones of Tailwind itself,
// which set the standard `scrollbar-color` and make Chrome draw its
// full-size bar
const SCROLLBAR_LOOK = clsx(
  'scrollbar overflow-y-auto',
  '[--scrollbar-thumb-radius:9999px] [--scrollbar-track:transparent]',
  // A soft blend of the line and muted text colors of the theme, a little
  // stronger while the pointer is over the area
  '[--scrollbar-thumb:color-mix(in_srgb,var(--color-text-muted)_6%,var(--color-line))]',
  'hover:[--scrollbar-thumb:color-mix(in_srgb,var(--color-text-muted)_20%,var(--color-line))]',
)

// The areas of the panels, which scroll to the bottom edge of a phone
// (`phone-bottom` of `reader.css`)
export const SCROLLBAR = clsx(
  SCROLLBAR_LOOK,
  'scrollbar-w-[0.625rem] phone-bottom',
)

// A smaller one, for dialogs, where a full bar looks heavy next to the
// rounded edge
export const SCROLLBAR_SMALL = clsx(SCROLLBAR_LOOK, 'scrollbar-w-[0.375rem]')
