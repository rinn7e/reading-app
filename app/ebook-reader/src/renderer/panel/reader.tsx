/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways, NullableEq } from '@rinn7e/tea-cup-prelude'
import { IconCheck, IconLink, IconTypography } from '@tabler/icons-react'
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { memo } from 'react'
import { type BarsPhase, barsClass, isBarsHidden } from 'reader-ui/layout/bars'
import {
  floatingSurfaceOf,
  isFloatingOpen,
  isFocused,
} from 'reader-ui/layout/layout'
import {
  type DragHandle,
  DragHandleEq,
  PhoneBarMemo,
  type PhoneBarProps,
  PhoneBarPropsEq,
} from 'reader-ui/layout/view'
import { type Reading, ReadingEq } from 'reader-ui/reading/reading'
import { ReadingSettingsMemo } from 'reader-ui/settings/view'
import { type Dispatcher } from 'tea-cup-fp'

import { ON_PHONE } from '../app'
import { BARS_HEIGHT, ChapterMemo } from '../chapter'
import {
  type ShownDownload,
  ShownDownloadEq,
  downloadView,
  shownDownloadOf,
} from '../download'
import { referenceKey } from '../reference'
import { BUTTON, PANEL_HEADER, emptyView } from '../style'
import {
  type ChapterContent,
  ChapterContentEq,
  type Model,
  type Msg,
  type Target,
  TargetEq,
} from '../type'

// The Reader panel: the chapter of the book open, with Copy reference and
// the reading settings in its header

// The book open, as the reader shows it
export interface ReaderBook {
  title: string
  author: string | null
  // Copy reference was used for the chapter on screen
  copied: boolean
}

export const ReaderBookEq: EqClass.Eq<ReaderBook> = EqClass.struct<ReaderBook>({
  title: S.Eq,
  author: NullableEq(S.Eq),
  copied: B.Eq,
})

// The chapter on screen, once read: what `ChapterMemo` shows of it
export interface ReaderChapter {
  content: ChapterContent
  moveTarget: Target
  moveSeq: number
  chapter: number
  chapters: number
}

export const ReaderChapterEq: EqClass.Eq<ReaderChapter> =
  EqClass.struct<ReaderChapter>({
    content: ChapterContentEq,
    moveTarget: TargetEq,
    moveSeq: N.Eq,
    chapter: N.Eq,
    chapters: N.Eq,
  })

// A book of Drive being opened, downloaded first: its title, or its file
// name before it was read, and how far the download is
export type ReaderDownload = ShownDownload

export const ReaderDownloadEq = ShownDownloadEq

// What the reader shows: no book, a book being opened (with its download,
// for a book of Drive not read here), or the book open with its chapter,
// none while the chapter is being read, or why it could not be read
export type ReaderShown =
  | { _tag: 'None' }
  | { _tag: 'Opening'; download: ReaderDownload | null }
  | {
      _tag: 'Book'
      book: ReaderBook
      chapter: ReaderChapter | null
      failed: string | null
    }

type BookShown = Extract<ReaderShown, { _tag: 'Book' }>

const BookShownEq: EqClass.Eq<BookShown> = EqClass.struct<BookShown>({
  _tag: S.Eq,
  book: ReaderBookEq,
  chapter: NullableEq(ReaderChapterEq),
  failed: NullableEq(S.Eq),
})

export const ReaderShownEq: EqClass.Eq<ReaderShown> = EqClass.fromEquals(
  (x, y) => {
    switch (x._tag) {
      case 'None':
        return y._tag === 'None'
      case 'Opening':
        return (
          y._tag === 'Opening' &&
          NullableEq(ReaderDownloadEq).equals(x.download, y.download)
        )
      case 'Book':
        return y._tag === 'Book' && BookShownEq.equals(x, y)
    }
  },
)

// The reading settings: closed, a card the reader draws over itself (a
// desktop), or a page of their own over it (a phone)
export type ReadingShown = 'closed' | 'card' | 'page'

// The reader on a page of a phone: the bar of the page and the phase of
// the bars
export interface ReaderPhone {
  bar: PhoneBarProps
  bars: BarsPhase
}

export const ReaderPhoneEq: EqClass.Eq<ReaderPhone> =
  EqClass.struct<ReaderPhone>({
    bar: PhoneBarPropsEq,
    bars: S.Eq,
  })

export interface ReaderPanelProps {
  handle: DragHandle
  shown: ReaderShown
  reading: Reading
  readingShown: ReadingShown
  focused: boolean
  // On a page of a phone: its bar, drawn with the header of the reader as
  // bars that float over the chapter, and their phase, as they hide while
  // reading; none in the layout, where the header stays above the chapter
  phone: ReaderPhone | null
  dispatch: Dispatcher<Msg>
}

export const ReaderPanelPropsEq: EqClass.Eq<ReaderPanelProps> =
  EqClass.struct<ReaderPanelProps>({
    handle: DragHandleEq,
    shown: ReaderShownEq,
    reading: ReadingEq,
    readingShown: S.Eq,
    focused: B.Eq,
    phone: NullableEq(ReaderPhoneEq),
    dispatch: EqAlways,
  })

// Sets the height of the bars on the element around them, for the chapter
// under them (`BARS_HEIGHT`), and follows it (a larger text of the system).
// Made once, so the ref is not set again on each render; set before the
// chapter, drawn after the bars, goes to its place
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

const ReaderPanelView = (props: ReaderPanelProps) =>
  props.phone === null ? (
    <>
      {headerView(props)}
      {bodyView(props)}
    </>
  ) : (
    // The bars float over the chapter, which takes the whole page and
    // starts under them; they slide up out of the page, not over the
    // safe area above it. Both have the color of the page, as the safe
    // area has (`onPage` of the bar of the page), so they slide with no
    // change of color, and the line under the header is all that parts
    // them from the text
    <div className='relative flex min-h-0 flex-1 flex-col overflow-hidden'>
      <div
        ref={followBarsHeight}
        inert={isBarsHidden(props.phone.bars)}
        className={clsx(
          'bg-theme-bg absolute inset-x-0 top-0 z-10',
          barsClass(props.phone.bars),
        )}
      >
        <PhoneBarMemo {...props.phone.bar} />
        {headerView(props)}
      </div>
      {bodyView(props)}
    </div>
  )

// The title of the book, Copy reference and the reading settings
const headerView = ({
  handle,
  shown,
  readingShown,
  dispatch,
}: ReaderPanelProps) => (
  <header {...handle} className={PANEL_HEADER}>
    <h2 className='min-w-0 flex-1 truncate text-sm font-semibold'>
      {shown._tag === 'Book' ? shown.book.title : 'Reader'}
    </h2>
    {shown._tag === 'Book' && !ON_PHONE && (
      // Copy reference: the book file and the chapter in it, to paste to
      // an AI agent that reads the files of this computer; done (a check)
      // while the reader stays on the chapter it was copied for. A phone
      // has no such agent
      <button
        type='button'
        aria-label='Copy a reference to this chapter'
        title='Copy a reference to this chapter for an AI agent: the book file, and the chapter inside it'
        onClick={() => dispatch({ _tag: 'CopyReference' })}
        className='hover:bg-theme-hover rounded-md p-1.5'
      >
        {shown.book.copied ? (
          <IconCheck size='0.875rem' aria-label='Copied' />
        ) : (
          <IconLink size='0.875rem' />
        )}
      </button>
    )}
    {/* The settings of the reader belong to it: a floating panel it
          opens itself, closed like the others */}
    <button
      type='button'
      aria-label='Reading settings'
      title='Reading settings'
      aria-pressed={readingShown !== 'closed'}
      data-floating=''
      onClick={() =>
        dispatch({
          _tag: 'Layout',
          msg: { _tag: 'ToggleFloating', panel: 'reading' },
        })
      }
      className={clsx(
        'rounded-md p-1.5',
        readingShown !== 'closed'
          ? 'bg-theme-accent text-theme-bg'
          : 'hover:bg-theme-hover',
      )}
    >
      <IconTypography size='0.875rem' />
    </button>
  </header>
)

// The reading settings as a card, and the chapter, or what shows instead
const bodyView = ({
  shown,
  reading,
  readingShown,
  focused,
  phone,
  dispatch,
}: ReaderPanelProps) => (
  <>
    {readingShown === 'card' && (
      <section
        aria-label='Reading settings'
        data-floating=''
        className='bg-theme-bg border-theme-line absolute top-14 right-3 z-20 flex w-80 max-w-[calc(100%-1.5rem)] flex-col gap-3 rounded-xl border p-4 shadow-sm'
      >
        <h2 className='text-sm font-semibold'>Reading</h2>
        <ReadingSettingsMemo
          reading={reading}
          focused={focused}
          dispatch={(msg) => dispatch({ _tag: 'Reading', msg })}
        />
      </section>
    )}
    {shown._tag === 'Book' && shown.chapter !== null ? (
      <ChapterMemo
        {...shown.chapter}
        title={shown.book.title}
        author={shown.book.author}
        reading={reading}
        focused={focused}
        dispatch={dispatch}
      />
    ) : phone === null ? (
      notReadView(shown, dispatch)
    ) : (
      // Under the bars, which show over a book being opened and a chapter
      // that failed; while a chapter is read, a tap shows them, as on its
      // text
      <div
        className='flex min-h-0 flex-1 flex-col'
        style={{ paddingTop: `var(${BARS_HEIGHT}, 0px)` }}
        onClick={(event) => {
          if (
            !(event.target instanceof Element) ||
            event.target.closest('button') === null
          ) {
            dispatch({ _tag: 'Bars', msg: { _tag: 'Show' } })
          }
        }}
      >
        {notReadView(shown, dispatch)}
      </div>
    )}
  </>
)

// What the reader shows with no chapter to show: no book, a book being
// opened, or why its chapter could not be read
const notReadView = (shown: ReaderShown, dispatch: Dispatcher<Msg>) =>
  shown._tag === 'Opening' ? (
    shown.download === null ? (
      emptyView('Opening the book…')
    ) : (
      downloadView({ ...shown.download, dispatch })
    )
  ) : shown._tag === 'None' ? (
    emptyView('Choose a book to read it here.')
  ) : shown.failed !== null ? (
    <div className='flex flex-col items-center gap-3 px-4 py-6'>
      <p className='text-theme-danger text-center text-sm' role='alert'>
        Could not read the chapter: {shown.failed}
      </p>
      <button
        type='button'
        onClick={() => dispatch({ _tag: 'RetryChapter' })}
        className={BUTTON}
      >
        Retry
      </button>
    </div>
  ) : (
    emptyView('Reading the chapter…')
  )

export const ReaderPanelMemo = memo(ReaderPanelView, ReaderPanelPropsEq.equals)

const readerShownOf = (model: Model): ReaderShown => {
  switch (model.opening._tag) {
    case 'None':
      return { _tag: 'None' }
    case 'Wanted':
      return { _tag: 'Opening', download: null }
    case 'Opening':
      return { _tag: 'Opening', download: shownDownloadOf(model) }
    case 'Open': {
      const book = model.opening.book
      return {
        _tag: 'Book',
        book: {
          title: book.epub.title,
          author: book.epub.author,
          copied: model.copiedReference === referenceKey(book),
        },
        chapter:
          book.content === null
            ? null
            : {
                content: book.content,
                moveTarget: book.moveTarget,
                moveSeq: book.moveSeq,
                chapter: book.chapter,
                chapters: book.epub.chapters.length,
              },
        failed: book.content === null ? book.failed : null,
      }
    }
  }
}

// What the Reader panel shows of the model: in the layout, or on a page of
// a phone, under its bar (`phoneBar`), where the bars hide while a chapter
// is read
export const readerPanelProps = (
  model: Model,
  handle: DragHandle,
  dispatch: Dispatcher<Msg>,
  phoneBar: PhoneBarProps | null = null,
): ReaderPanelProps => {
  return {
    handle,
    shown: readerShownOf(model),
    reading: model.reading,
    readingShown: !isFloatingOpen(model.layout, 'reading')
      ? 'closed'
      : floatingSurfaceOf(model.layout, 'reading') === 'InPlace'
        ? 'card'
        : 'page',
    focused: isFocused(model.layout),
    phone: phoneBar === null ? null : { bar: phoneBar, bars: model.bars.phase },
    dispatch,
  }
}
