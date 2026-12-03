/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways, NullableEq } from '@rinn7e/tea-cup-prelude'
import {
  IconBookmark,
  IconBookmarkFilled,
  IconCheck,
  IconFileCode,
  IconShare,
  IconTypography,
} from '@tabler/icons-react'
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import * as A from 'fp-ts/ReadonlyArray'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { memo } from 'react'
import { type BarsPhase } from 'reader-ui/layout/bars'
import {
  floatingSurfaceOf,
  isFloatingOpen,
  isFocused,
  pageTitleId,
} from 'reader-ui/layout/layout'
import {
  type DragHandle,
  DragHandleEq,
  type PhoneBarProps,
} from 'reader-ui/layout/view'
import { BACK_EDGE_PX } from 'reader-ui/overlay/overlay'
import { type Reading, ReadingEq } from 'reader-ui/reading/reading'
import { ReadingSettingsMemo } from 'reader-ui/settings/view'
import { TooltipTrigger, tip } from 'reader-ui/tooltip/view'
import { type Dispatcher } from 'tea-cup-fp'

import { ON_PHONE, ON_WEB } from '../app'
import {
  BARS_HEIGHT,
  type PagePhone,
  PagePhoneEq,
  isBareTap,
  pageBarsView,
} from '../bars'
import {
  type BookPage,
  BookPageEq,
  bookPageOf,
  countsOf,
  isBigBook,
  layoutKeyOf,
} from '../book-pages'
import { NO_BOOKMARKS, shownBookmarks } from '../bookmark'
import { ChapterMemo } from '../chapter'
import {
  type ShownDownload,
  ShownDownloadEq,
  downloadView,
  shownDownloadOf,
} from '../download'
import { shownContents } from '../epub/epub'
import {
  type PageBookmark,
  PageBookmarkEq,
  PageCounterMemo,
  type PageNeighbour,
  PageNeighbourEq,
  PagedChapterMemo,
} from '../paged'
import { type PageBox, PageBoxEq } from '../pages'
import { referenceKey } from '../reference'
import { chapterNameOf } from '../search'
import { BUTTON, PANEL_HEADER, emptyView } from '../style'
import {
  type ChapterContent,
  ChapterContentEq,
  type Model,
  type Msg,
  type OpenBook,
  type Target,
  TargetEq,
} from '../type'
import { copiedLinkOf, urlOf } from '../web'

// The Reader panel: the chapter of the book open, with Copy reference,
// Copy share link for a book of the web and the reading settings in its
// header

// The book open, as the reader shows it
export interface ReaderBook {
  title: string
  author: string | null
  // Copy reference was used for the chapter on screen
  copied: boolean
  // The URL of a book added from the web, whose share link the header
  // copies; none for another book
  url: string | null
  // Its share link was just copied: a check while the toast says so
  shareCopied: boolean
  // The bookmark button: the page shown has a bookmark (in Scroll mode, the
  // text on screen), or not, or the chapter is not laid out (or read) yet,
  // which disables it
  bookmark: BookmarkButton
}

export type BookmarkButton = 'Present' | 'Absent' | 'Unavailable'

export const ReaderBookEq: EqClass.Eq<ReaderBook> = EqClass.struct<ReaderBook>({
  title: S.Eq,
  author: NullableEq(S.Eq),
  copied: B.Eq,
  url: NullableEq(S.Eq),
  shareCopied: B.Eq,
  bookmark: S.Eq,
})

// The chapter in pages, Swipe mode: the page shown and the pages, none
// until laid out, its bookmarks and whether the page shown holds one
export interface ReaderPages {
  page: number
  count: number | null
  bookPage: BookPage | null
  bookmarks: PageBookmark[]
  marked: boolean
  // The chapters beside it, once read ahead
  neighbours: PageNeighbour[]
}

const ReaderPagesEq: EqClass.Eq<ReaderPages> = EqClass.struct<ReaderPages>({
  page: N.Eq,
  count: NullableEq(N.Eq),
  bookPage: NullableEq(BookPageEq),
  bookmarks: A.getEq(PageBookmarkEq),
  marked: B.Eq,
  neighbours: A.getEq(PageNeighbourEq),
})

// The chapter on screen, once read: what `ChapterMemo` shows of it, or
// `PagedChapterMemo` in Swipe mode (`pages`)
export interface ReaderChapter {
  content: ChapterContent
  moveTarget: Target
  moveSeq: number
  chapter: number
  chapters: number
  // The names of the chapters either side, under Previous and Next of
  // `ChapterMemo`; none at either end of the book, and none in Swipe mode
  previous: string | null
  next: string | null
  pages: ReaderPages | null
  // The bookmarks of the chapter, for `ChapterMemo`, in Scroll mode; none
  // in Swipe mode, whose pages hold them
  bookmarks: PageBookmark[]
}

export const ReaderChapterEq: EqClass.Eq<ReaderChapter> =
  EqClass.struct<ReaderChapter>({
    content: ChapterContentEq,
    moveTarget: TargetEq,
    moveSeq: N.Eq,
    chapter: N.Eq,
    chapters: N.Eq,
    previous: NullableEq(S.Eq),
    next: NullableEq(S.Eq),
    pages: NullableEq(ReaderPagesEq),
    bookmarks: A.getEq(PageBookmarkEq),
  })

// A chapter whose pages the counter counts, out of sight: in the box and
// the layout of the pages on screen
export interface ReaderCounter {
  chapter: number
  layout: string
  box: PageBox
  content: ChapterContent
}

const ReaderCounterEq: EqClass.Eq<ReaderCounter> =
  EqClass.struct<ReaderCounter>({
    chapter: N.Eq,
    layout: S.Eq,
    box: PageBoxEq,
    content: ChapterContentEq,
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
      // The id of the book, which the pages it measures belong to
      id: string
      book: ReaderBook
      chapter: ReaderChapter | null
      failed: string | null
      // The chapter being counted off screen, Swipe mode
      counter: ReaderCounter | null
    }

type BookShown = Extract<ReaderShown, { _tag: 'Book' }>

const BookShownEq: EqClass.Eq<BookShown> = EqClass.struct<BookShown>({
  _tag: S.Eq,
  id: S.Eq,
  book: ReaderBookEq,
  chapter: NullableEq(ReaderChapterEq),
  failed: NullableEq(S.Eq),
  counter: NullableEq(ReaderCounterEq),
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

// The Reader on a page of a phone. In Scroll mode its bar and the header
// of the reader float over the chapter as bars that hide while reading
// (`Bars`); in Swipe mode it has no bars at all (`Pages`): the pages take
// the screen under its safe area, with the page controls in their place
// (back, the reading settings beside the ribbon), which hide and show as
// the bars do (`bars`, the phase of the bars of the page), and search and
// the settings of the app are back in the contents, whose bar has them.
// `title` names the page for a screen reader, as its bar does
export type ReaderPhone =
  | { _tag: 'Bars'; page: PagePhone }
  | { _tag: 'Pages'; title: string; bars: BarsPhase }

export const ReaderPhoneEq: EqClass.Eq<ReaderPhone> = EqClass.fromEquals(
  (x, y) => {
    switch (x._tag) {
      case 'Bars':
        return y._tag === 'Bars' && PagePhoneEq.equals(x.page, y.page)
      case 'Pages':
        return y._tag === 'Pages' && x.title === y.title && x.bars === y.bars
    }
  },
)

export interface ReaderPanelProps {
  handle: DragHandle
  shown: ReaderShown
  reading: Reading
  readingShown: ReadingShown
  focused: boolean
  // On a page of a phone: its bars, or none in Swipe mode
  // (`ReaderPhone`); none in the layout, where the header stays above the
  // chapter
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

const ReaderPanelView = (props: ReaderPanelProps) =>
  props.phone === null ? (
    <>
      {headerView(props)}
      {bodyView(props)}
    </>
  ) : props.phone._tag === 'Pages' ? (
    // No bars: the pages start right under the safe area of the top, with
    // back and the reading settings on the page. The page is still named,
    // for a screen reader
    <>
      <h2 id={pageTitleId('content')} className='sr-only'>
        {props.phone.title}
      </h2>
      {bodyView(props)}
    </>
  ) : (
    // The bars float over the chapter, which takes the whole page and
    // starts under them (`pageBarsView`)
    pageBarsView({
      phone: props.phone.page,
      header: headerView(props),
      body: bodyView(props),
    })
  )

// The title of the book, Copy reference, Copy share link and the reading
// settings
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
    {shown._tag === 'Book' && !ON_PHONE && !ON_WEB && (
      // Copy reference: the book file and the chapter in it, to paste to
      // an AI agent that reads the files of this computer; done (a check)
      // while the reader stays on the chapter it was copied for. A phone
      // has no such agent, and a browser no path to give it
      <TooltipTrigger
        id='reader:reference'
        content={tip(
          'Copy reference',
          'For an AI agent: the book file, and the chapter inside it',
        )}
      >
        <button
          type='button'
          aria-label='Copy a reference to this chapter'
          onClick={() => dispatch({ _tag: 'CopyReference' })}
          className='hover:bg-theme-hover rounded-md p-1.5'
        >
          {shown.book.copied ? (
            <IconCheck size='0.875rem' aria-label='Copied' />
          ) : (
            <IconFileCode size='0.875rem' />
          )}
        </button>
      </TooltipTrigger>
    )}
    {shown._tag === 'Book' && shown.book.url !== null && (
      // Copy share link: a link of the web release that adds this book of
      // the web and opens it, for someone else
      <TooltipTrigger
        id='reader:share'
        content={tip(
          'Copy share link',
          'A link of the web release that adds this book and opens it',
        )}
      >
        <button
          type='button'
          aria-label='Copy share link'
          onClick={() => {
            if (shown.book.url !== null) {
              dispatch({ _tag: 'CopyShareLink', url: shown.book.url })
            }
          }}
          className='hover:bg-theme-hover rounded-md p-1.5'
        >
          {shown.book.shareCopied ? (
            <IconCheck size='0.875rem' aria-label='Copied' />
          ) : (
            <IconShare size='0.875rem' />
          )}
        </button>
      </TooltipTrigger>
    )}
    {shown._tag === 'Book' && (
      // A bookmark on the page shown, or the one there taken away, as the
      // ribbon of the page does; in Scroll mode, of the text on screen
      <TooltipTrigger
        id='reader:bookmark'
        content={
          shown.book.bookmark === 'Present'
            ? tip('Remove the bookmark of this page')
            : tip(
                'Bookmark this page',
                shown.book.bookmark === 'Unavailable'
                  ? 'Once the chapter is on screen'
                  : null,
              )
        }
        className='flex'
      >
        <button
          type='button'
          aria-label='Bookmark'
          aria-pressed={shown.book.bookmark === 'Present'}
          disabled={shown.book.bookmark === 'Unavailable'}
          onClick={() => dispatch({ _tag: 'ToggleBookmark' })}
          className='enabled:hover:bg-theme-hover rounded-md p-1.5 disabled:opacity-40'
        >
          {shown.book.bookmark === 'Present' ? (
            <IconBookmarkFilled size='0.875rem' />
          ) : (
            <IconBookmark size='0.875rem' />
          )}
        </button>
      </TooltipTrigger>
    )}
    {/* The settings of the reader belong to it: a floating panel it
          opens itself, closed like the others */}
    <TooltipTrigger id='reader:reading' content={tip('Reading settings')}>
      <button
        type='button'
        aria-label='Reading settings'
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
    </TooltipTrigger>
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
          pages
          dispatch={(msg) => dispatch({ _tag: 'Reading', msg })}
        />
      </section>
    )}
    {shown._tag === 'Book' && shown.chapter !== null ? (
      shown.chapter.pages === null ? (
        <ChapterMemo
          book={shown.id}
          bookmarks={shown.chapter.bookmarks}
          content={shown.chapter.content}
          moveTarget={shown.chapter.moveTarget}
          moveSeq={shown.chapter.moveSeq}
          chapter={shown.chapter.chapter}
          chapters={shown.chapter.chapters}
          previous={shown.chapter.previous}
          next={shown.chapter.next}
          title={shown.book.title}
          author={shown.book.author}
          reading={reading}
          focused={focused}
          dispatch={dispatch}
        />
      ) : (
        <PagedChapterMemo
          {...shown.chapter.pages}
          book={shown.id}
          content={shown.chapter.content}
          moveTarget={shown.chapter.moveTarget}
          moveSeq={shown.chapter.moveSeq}
          chapter={shown.chapter.chapter}
          title={shown.book.title}
          author={shown.book.author}
          reading={reading}
          focused={focused}
          // On a page of a phone its left edge goes back to the contents
          backEdge={phone === null ? 0 : BACK_EDGE_PX}
          // With no bars, their controls are on the page
          controls={
            phone?._tag !== 'Pages'
              ? null
              : {
                  settings: readingShown === 'closed' ? 'Closed' : 'Open',
                  bars: phone.bars,
                }
          }
          dispatch={dispatch}
        />
      )
    ) : phone === null || phone._tag === 'Pages' ? (
      notReadView(shown, dispatch)
    ) : (
      // Under the bars, which show over a book being opened and a chapter
      // that failed; while a chapter is read, a tap shows them, as on its
      // text
      <div
        className='flex min-h-0 flex-1 flex-col'
        style={{ paddingTop: `var(${BARS_HEIGHT}, 0px)` }}
        onClick={(event) => {
          if (isBareTap(event.target)) {
            dispatch({ _tag: 'Bars', page: 'content', msg: { _tag: 'Show' } })
          }
        }}
      >
        {notReadView(shown, dispatch)}
      </div>
    )}
    {shown._tag === 'Book' && shown.counter !== null && (
      <PageCounterMemo
        {...shown.counter}
        book={shown.id}
        title={shown.book.title}
        author={shown.book.author}
        reading={reading}
        focused={focused}
        dispatch={dispatch}
      />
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

// The bookmarks of the chapter on screen, in reading order
const chapterBookmarksOf = (model: Model, book: OpenBook) =>
  shownBookmarks(
    model.books.find((each) => each.id === book.id)?.bookmarks ?? NO_BOOKMARKS,
  ).filter(({ bookmark }) => bookmark.chapter === book.chapter)

// The bookmark button of Scroll mode: on while a bookmark of the chapter
// is within the text on screen, as the reader measured it
const scrollBookmarkOf = (model: Model, book: OpenBook): BookmarkButton =>
  book.content === null
    ? 'Unavailable'
    : chapterBookmarksOf(model, book).some(({ id }) =>
          book.onScreen.includes(id),
        )
      ? 'Present'
      : 'Absent'

// The chapter on screen in pages, in Swipe mode: its page and count once
// laid out, its bookmarks, and whether the page shown holds one
const readerPagesOf = (model: Model, book: OpenBook): ReaderPages | null => {
  if (model.reading.mode !== 'swipe') {
    return null
  }
  const bookmarks = chapterBookmarksOf(model, book)
  const pages = book.pages
  const count = pages?.count ?? null
  return {
    page: pages?.page ?? 0,
    count,
    bookPage:
      pages === null ||
      book.layout === null ||
      isBigBook(book.epub.chapters.length)
        ? null
        : bookPageOf(
            countsOf(
              model.pageCounts,
              book.id,
              book.layout.key,
              book.epub.chapters.length,
            ),
            book.chapter,
            pages.page,
          ),
    bookmarks: bookmarks.map(({ id, bookmark }) => ({
      id,
      words: bookmark.words,
      progress: bookmark.progress,
    })),
    marked:
      pages !== null &&
      bookmarks.some(({ id }) => pages.marks[id] === pages.page),
    neighbours: book.neighbours.flatMap(({ chapter, step }) =>
      step._tag === 'Read' ? [{ chapter, content: step.content }] : [],
    ),
  }
}

// The chapter the counter lays out, once read, in the layout of the pages
// on screen; none while the reading settings changed and the reader has
// not laid its chapter out in them yet
const readerCounterOf = (
  model: Model,
  book: OpenBook,
): ReaderCounter | null => {
  const counting = book.counting
  const layout = book.layout
  return model.reading.mode !== 'swipe' ||
    counting === null ||
    counting.step._tag !== 'Laying' ||
    layout === null ||
    counting.layout !== layout.key ||
    layoutKeyOf(layout.box, model.reading, isFocused(model.layout)) !==
      layout.key
    ? null
    : {
        chapter: counting.chapter,
        layout: layout.key,
        box: layout.box,
        content: counting.step.content,
      }
}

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
      const url = urlOf(model.web, book.id)
      const pages = readerPagesOf(model, book)
      // Previous and Next name the chapters as the contents shown do
      const contents = shownContents(book.epub, model.theme.addMissingChapters)
      return {
        _tag: 'Book',
        id: book.id,
        book: {
          title: book.epub.title,
          author: book.epub.author,
          copied: model.copiedReference === referenceKey(book),
          url,
          shareCopied: copiedLinkOf(model.toast, url) === 'ShareLink',
          bookmark:
            pages === null
              ? scrollBookmarkOf(model, book)
              : pages.count === null || book.content === null
                ? 'Unavailable'
                : pages.marked
                  ? 'Present'
                  : 'Absent',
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
                // Only `ChapterMemo` draws them: none in Swipe mode, so a
                // label read there redraws nothing
                previous:
                  pages === null
                    ? chapterNameOf(contents, book.chapter - 1)
                    : null,
                next:
                  pages === null
                    ? chapterNameOf(contents, book.chapter + 1)
                    : null,
                pages,
                bookmarks:
                  pages !== null
                    ? []
                    : chapterBookmarksOf(model, book).map(
                        ({ id, bookmark }) => ({
                          id,
                          words: bookmark.words,
                          progress: bookmark.progress,
                        }),
                      ),
              },
        failed: book.content === null ? book.failed : null,
        counter: readerCounterOf(model, book),
      }
    }
  }
}

// What the Reader panel shows of the model: in the layout, or on a page of
// a phone, under its bar (`phoneBar`), where the bars hide while a chapter
// is read, or with no bars in Swipe mode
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
    phone:
      phoneBar === null
        ? null
        : model.reading.mode === 'swipe'
          ? {
              _tag: 'Pages',
              title: phoneBar.title,
              bars: model.bars.content.phase,
            }
          : {
              _tag: 'Bars',
              page: { bar: phoneBar, bars: model.bars.content.phase },
            },
    dispatch,
  }
}
