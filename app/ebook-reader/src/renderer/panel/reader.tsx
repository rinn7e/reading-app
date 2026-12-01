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
import {
  floatingSurfaceOf,
  isFloatingOpen,
  isFocused,
} from 'reader-ui/layout/layout'
import { type DragHandle, DragHandleEq } from 'reader-ui/layout/view'
import { type Reading, ReadingEq } from 'reader-ui/reading/reading'
import { ReadingSettingsMemo } from 'reader-ui/settings/view'
import { type Dispatcher } from 'tea-cup-fp'

import { ON_PHONE } from '../app'
import { ChapterMemo } from '../chapter'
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

export interface ReaderPanelProps {
  handle: DragHandle
  shown: ReaderShown
  reading: Reading
  readingShown: ReadingShown
  focused: boolean
  dispatch: Dispatcher<Msg>
}

export const ReaderPanelPropsEq: EqClass.Eq<ReaderPanelProps> =
  EqClass.struct<ReaderPanelProps>({
    handle: DragHandleEq,
    shown: ReaderShownEq,
    reading: ReadingEq,
    readingShown: S.Eq,
    focused: B.Eq,
    dispatch: EqAlways,
  })

const ReaderPanelView = ({
  handle,
  shown,
  reading,
  readingShown,
  focused,
  dispatch,
}: ReaderPanelProps) => (
  <>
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
    {shown._tag === 'Opening' ? (
      shown.download === null ? (
        emptyView('Opening the book…')
      ) : (
        downloadView({ ...shown.download, compact: false, dispatch })
      )
    ) : shown._tag === 'None' ? (
      emptyView('Choose a book to read it here.')
    ) : shown.chapter === null && shown.failed !== null ? (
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
    ) : shown.chapter === null ? (
      emptyView('Reading the chapter…')
    ) : (
      <ChapterMemo
        {...shown.chapter}
        title={shown.book.title}
        author={shown.book.author}
        reading={reading}
        focused={focused}
        dispatch={dispatch}
      />
    )}
  </>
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

// What the Reader panel shows of the model
export const readerPanelProps = (
  model: Model,
  handle: DragHandle,
  dispatch: Dispatcher<Msg>,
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
    dispatch,
  }
}
