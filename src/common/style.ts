/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import clsx from 'clsx'

// Thin scrollbars for the areas that scroll inside themselves, as in the
// other apps of the maintainer, so the page itself never scrolls. The
// colors and the radius go through the variables of `tailwind-scrollbar`:
// its `scrollbar-thumb-*` classes clash with the ones of Tailwind itself,
// which set the standard `scrollbar-color` and make Chrome draw its
// full-size bar
export const SCROLLBAR = clsx(
  'scrollbar scrollbar-w-[0.625rem] overflow-y-auto',
  '[--scrollbar-thumb-radius:9999px] [--scrollbar-track:transparent]',
  // A soft blend of the line and muted text colors of the theme, a little
  // stronger while the pointer is over the area
  '[--scrollbar-thumb:color-mix(in_srgb,var(--color-text-muted)_18%,var(--color-line))]',
  'hover:[--scrollbar-thumb:color-mix(in_srgb,var(--color-text-muted)_40%,var(--color-line))]',
)
