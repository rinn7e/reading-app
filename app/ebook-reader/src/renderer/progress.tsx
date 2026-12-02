/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { memo } from 'react'
import { type BarsPhase, isBarsHidden } from 'reader-ui/layout/bars'

import { minutesLeft, shownTo, wordsOf } from './bookmark'
import { type Model, openBookOf } from './type'

// The progress of the chapter on screen: a thin bar along the bottom of the
// Reader for how far down the chapter the bottom of the screen is, and the
// time left to read in it. Drawn apart from the Reader panel, which a
// scroll leaves alone: only this redraws as the chapter scrolls, and only
// when what it shows changes (`chapterProgressProps` rounds it)

export interface ChapterProgressProps {
  // How far down the chapter the bottom of the screen is, from 0 to 1, by
  // steps of half a percent
  shown: number
  // The minutes left to read in the chapter, 0 at its end
  minutes: number
  // On a page of a phone, the phase of its bars, which it shows and hides
  // with: it sits above the home indicator, under the toast; none on a
  // desktop, where it is a line under the chapter
  bars: BarsPhase | null
}

export const ChapterProgressPropsEq: EqClass.Eq<ChapterProgressProps> =
  EqClass.struct<ChapterProgressProps>({
    shown: N.Eq,
    minutes: N.Eq,
    bars: NullableEq(S.Eq),
  })

export const minutesText = (minutes: number): string =>
  minutes <= 0 ? 'End of chapter' : `${minutes} min left in chapter`

const ChapterProgressView = ({
  shown,
  minutes,
  bars,
}: ChapterProgressProps) => (
  <div
    // Out of reach while the bars of a phone are hidden
    inert={bars !== null && isBarsHidden(bars)}
    className={clsx(
      'bg-theme-bg flex shrink-0 flex-col',
      bars !== null && [
        // Over the end of the chapter, in the safe area at the bottom of
        // the screen, under the toast (`bottom` of `reader-ui/toast`)
        'absolute inset-x-0 bottom-0 z-10 h-[max(env(safe-area-inset-bottom),1rem)]',
        'transition-transform duration-200 ease-out motion-reduce:transition-none',
        isBarsHidden(bars) ? 'translate-y-full' : 'translate-y-0',
        bars === 'Hidden' && 'invisible',
      ],
    )}
  >
    <div
      role='progressbar'
      aria-label='Progress in the chapter'
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(shown * 100)}
      className='bg-theme-line h-0.5 w-full shrink-0'
    >
      <div
        className='bg-theme-accent h-full'
        style={{ width: `${shown * 100}%` }}
      />
    </div>
    {/* On a phone at the top of the safe area, clear of the home
        indicator at its bottom */}
    <p
      className={clsx(
        'text-theme-text-muted px-3 text-center text-[0.6875rem] tabular-nums',
        bars === null ? 'py-1' : 'pt-0.5 leading-none',
      )}
    >
      {minutesText(minutes)}
    </p>
  </div>
)

export const ChapterProgressMemo = memo(
  ChapterProgressView,
  ChapterProgressPropsEq.equals,
)

// What the progress shows of the model: none with no chapter on screen, or
// before the reader measured it
export const chapterProgressProps = (
  model: Model,
  phone: boolean,
): ChapterProgressProps | null => {
  const book = openBookOf(model)
  if (book === null || book.content === null || book.screen === null) {
    return null
  }
  return {
    shown: Math.round(shownTo(book.screen) * 200) / 200,
    minutes: minutesLeft(wordsOf(book.content), book.screen),
    bars: phone ? model.bars.content.phase : null,
  }
}
