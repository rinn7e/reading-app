/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import type * as Drawer from '@rinn7e/tea-cup-drawer'
import clsx from 'clsx'
import { type MouseEvent } from 'react'

// The look of the drawers of an overlay, in the palette of the app: a line
// where the page under it shows, and no large shadow

// The page under a sheet or a page dims a little, and a long press on it
// opens no menu of the system
const overlayView = ({ attrs, className }: Drawer.OverlayUiArg) => (
  <div
    {...attrs}
    onContextMenu={(event: MouseEvent) => event.preventDefault()}
    className={clsx(
      'bg-black/5 select-none [-webkit-touch-callout:none]',
      className,
    )}
  />
)

// A sheet stays above the home indicator of a phone, and as tall as it
// grows, below the status bar, as a dialog keeps out of it
const sheetView = ({ attrs, className, children }: Drawer.ContentUiArg) => (
  <div
    {...attrs}
    className={clsx(
      'bg-theme-bg text-theme-text-main border-theme-line flex max-h-[calc(100%-max(env(safe-area-inset-top),1.5rem))] flex-col rounded-t-2xl border-t pb-[max(var(--safe-bottom,env(safe-area-inset-bottom)),1rem)] outline-none',
      className,
    )}
  >
    {children}
  </div>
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

// A page takes the screen, its safe areas too, and keeps its content out of
// them, as `#root` does (`reader.css`), but for the bottom one, which the
// panel on it scrolls under to the bottom edge (`phone-bottom`); a line on
// its left edge parts it from the page under it while it slides
const pageView = ({ attrs, className, children }: Drawer.ContentUiArg) => (
  <div
    {...attrs}
    className={clsx(
      'bg-theme-bg text-theme-text-main border-theme-line flex h-full w-full flex-col border-l pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] outline-none',
      className,
    )}
  >
    {children}
  </div>
)

export const SURFACE_UI: Record<'BottomSheet' | 'SidePage', Drawer.Ui> = {
  BottomSheet: { content: sheetView, overlay: overlayView, handle: handleView },
  SidePage: { content: pageView, overlay: overlayView },
}
