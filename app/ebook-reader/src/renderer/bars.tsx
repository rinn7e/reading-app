/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import * as S from 'fp-ts/string'
import { type BarsPhase, barsClass, isBarsHidden } from 'reader-ui/layout/bars'
import {
  PhoneBarMemo,
  type PhoneBarProps,
  PhoneBarPropsEq,
} from 'reader-ui/layout/view'

// The bars of a page of a phone that hide while its text or list scrolls
// (`reader-ui/layout/bars`): the bar of the page and the header of its
// panel float over what scrolls, which starts under them. The library,
// the table of contents and the reader draw them alike, each page with
// bars of its own (`bars` of the model, by page)

// The height of the bars, a CSS variable set on the element around them,
// for what scrolls under them to start below them
export const BARS_HEIGHT = '--bars-height'

// A page of a phone: its bar, and the phase of its bars
export interface PagePhone {
  bar: PhoneBarProps
  bars: BarsPhase
}

export const PagePhoneEq: EqClass.Eq<PagePhone> = EqClass.struct<PagePhone>({
  bar: PhoneBarPropsEq,
  bars: S.Eq,
})

// The room the bars take at the top of what scrolls under them, none on a
// desktop, where the variable is not set
export const underBars = (gap: string): string =>
  `calc(${gap} + var(${BARS_HEIGHT}, 0px))`

// Sets the height of the bars on the element around them (`BARS_HEIGHT`),
// and follows it (a larger text of the system). Made once, so the ref is
// not set again on each render; set before what scrolls, drawn after the
// bars, goes to its place
const followBarsHeight = (bars: HTMLDivElement | null) => {
  const around = bars?.parentElement ?? null
  if (bars === null || around === null) {
    return
  }
  const measure = () =>
    around.style.setProperty(BARS_HEIGHT, `${bars.offsetHeight}px`)
  measure()
  const observer = new ResizeObserver(measure)
  observer.observe(bars)
  return () => observer.disconnect()
}

// The page reaches up over the safe area at its top (the clock, the
// Dynamic Island), which the page and the window keep out of otherwise:
// the bars cover it in the color of the page while they show, as the safe
// area had, and slide up out of the screen with it; what scrolls then goes
// on under a frosted strip there (`.safe-area-strip` of `index.css`). Both
// bars have the color of the page (`onPage` of the bar), so they slide
// with no change of color, and the line under the header is all that
// parts them from what scrolls
export const pageBarsView = ({
  phone,
  header,
  body,
}: {
  phone: PagePhone
  header: React.ReactNode
  body: React.ReactNode
}) => (
  <div className='relative -mt-[env(safe-area-inset-top)] flex min-h-0 flex-1 flex-col overflow-hidden'>
    <div
      ref={followBarsHeight}
      inert={isBarsHidden(phone.bars)}
      className={clsx(
        'bg-theme-bg absolute inset-x-0 top-0 z-10 pt-[env(safe-area-inset-top)]',
        barsClass(phone.bars),
      )}
    >
      <PhoneBarMemo {...phone.bar} />
      {header}
    </div>
    {body}
    {isBarsHidden(phone.bars) && (
      <div
        aria-hidden='true'
        data-safe-area-strip=''
        className='safe-area-strip pointer-events-none absolute inset-x-0 top-0 z-20'
      />
    )}
  </div>
)

// A tap on a page that is not on a button, a link or a field shows its
// bars, as a tap on the text of the reader does
export const isBareTap = (target: EventTarget): boolean =>
  target instanceof Element &&
  target.closest('button, a, input, select, textarea, label') === null
