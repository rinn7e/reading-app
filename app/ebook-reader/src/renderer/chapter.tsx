/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways, NullableEq } from '@rinn7e/tea-cup-prelude'
import { IconArrowLeft, IconArrowRight } from '@tabler/icons-react'
import clsx from 'clsx'
import * as A from 'fp-ts/Array'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { memo, useEffect, useLayoutEffect, useRef } from 'react'
import { ArticleContentMemo } from 'reader-ui/article-content'
import {
  READING_BASE_PX,
  READING_WIDTH,
  type Reading,
  ReadingEq,
  readingFontClass,
} from 'reader-ui/reading/reading'
import { firstMatchOf } from 'reader-ui/search/match'
import { SCROLLBAR } from 'reader-ui/style'
import { type Dispatcher } from 'tea-cup-fp'

import { BARS_HEIGHT } from './bars'
import { BOOK_ORIGIN, resolvePath } from './epub/epub'
import { type PageBookmark, PageBookmarkEq } from './paged'
import {
  type BookmarkSpot,
  SCROLL_AREA,
  bookmarkSpots,
  findText,
  spotsWithin,
} from './pages'
import { BUTTON } from './style'
import {
  type ChapterContent,
  ChapterContentEq,
  type Msg,
  type Target,
  TargetEq,
} from './type'

const barsHeightOf = (element: Element): number =>
  parseFloat(getComputedStyle(element).getPropertyValue(BARS_HEIGHT)) || 0

export interface ChapterProps {
  // The id of the book, which the bookmarks on screen belong to
  book: string
  content: ChapterContent
  // The target of the last move and its count: the chapter goes there
  // once per move, and a scroll, which moves only the place kept, leaves
  // both as they are
  moveTarget: Target
  moveSeq: number
  // The reading column around the text
  reading: Reading
  focused: boolean
  // The book, above the text
  title: string
  author: string | null
  // The chapter shown, and how many the book has, for the way on
  chapter: number
  chapters: number
  // The names of the chapters before and after it, as the Table of
  // contents panel names them (`chapterNameOf`), under Previous and Next;
  // none at the first or the last chapter, whose button is not drawn
  previous: string | null
  next: string | null
  // The bookmarks of the chapter, in reading order: the reader tells which
  // of them are within the text shown (`BookmarksOnScreen`)
  bookmarks: PageBookmark[]
  dispatch: Dispatcher<Msg>
}

export const ChapterPropsEq: EqClass.Eq<ChapterProps> =
  EqClass.struct<ChapterProps>({
    book: S.Eq,
    content: ChapterContentEq,
    moveTarget: TargetEq,
    moveSeq: N.Eq,
    reading: ReadingEq,
    focused: B.Eq,
    title: S.Eq,
    author: NullableEq(S.Eq),
    chapter: N.Eq,
    chapters: N.Eq,
    previous: NullableEq(S.Eq),
    next: NullableEq(S.Eq),
    bookmarks: A.getEq(PageBookmarkEq),
    dispatch: EqAlways,
  })

// A button of the way on: its label with its arrow, and under it the name
// of the chapter it goes to, on one line cut with an ellipsis, aligned to
// its own side, so the two mirror each other
const wayOnButtonView = (
  side: 'previous' | 'next',
  name: string,
  onClick: () => void,
) => (
  <button
    type='button'
    onClick={onClick}
    aria-label={`${side === 'previous' ? 'Previous' : 'Next'} chapter: ${name}`}
    className={clsx(
      BUTTON,
      'max-w-full min-w-0 flex-col gap-0.5',
      side === 'previous'
        ? 'items-start justify-self-start text-left'
        : 'items-end justify-self-end text-right',
    )}
  >
    <span className='flex items-center gap-1.5'>
      {side === 'previous' && <IconArrowLeft size='0.875rem' />}
      {side === 'previous' ? 'Previous' : 'Next'}
      {side === 'next' && <IconArrowRight size='0.875rem' />}
    </span>
    {/* The whole name for a mouse when it is cut, on the line itself, as a
        title on the button would make a screen reader hear it twice */}
    <span
      title={name}
      className='text-theme-text-muted block max-w-full truncate'
    >
      {name}
    </span>
  </button>
)

// Previous and Next, under the chapter, each with the name of its chapter,
// the place in the book between them: three columns, the two of the
// buttons sharing the room the place leaves, so each takes at most about
// half the width and the two never meet; a button with no chapter that way
// leaves its column empty
const chapterNavView = ({
  chapter,
  chapters,
  previous,
  next,
  dispatch,
}: Pick<
  ChapterProps,
  'chapter' | 'chapters' | 'previous' | 'next' | 'dispatch'
>) => (
  <nav
    aria-label='Chapters'
    className='border-theme-line grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-t pt-4'
  >
    <div className='grid min-w-0'>
      {previous !== null &&
        wayOnButtonView('previous', previous, () =>
          dispatch({
            _tag: 'ShowChapter',
            chapter: chapter - 1,
            target: { _tag: 'Top' },
          }),
        )}
    </div>
    <span className='text-theme-text-muted text-xs whitespace-nowrap'>
      {chapter + 1} of {chapters}
    </span>
    <div className='grid min-w-0'>
      {next !== null &&
        wayOnButtonView('next', next, () => dispatch({ _tag: 'NextChapter' }))}
    </div>
  </nav>
)

// A chapter in the reader, in its own scrolling area: it goes to its target
// once per move (back to where the book was left, a place of the contents,
// or the top), tells how far down it is as it scrolls (or that it fits and
// is shown whole), and keeps the links to other chapters inside the reader.
// Its content goes through the sanitizer of the shared reader, in its book
// mode (images of the book, anchors of the contents). A scroll of the
// reader sends `Scrolled`, the scroll of the jump to a target `Placed`, and
// a chapter that fits in the area, so it never scrolls, `ShownWhole`. The
// bars of a phone are told where each move put the chapter, also when its
// area was there already and no scroll comes (`Placed` of `Bars`), and a tap
// on its text that is not a link or a button shows them. On a phone
// the bars of the reader float over its top, as tall as `--bars-height`
// (`BARS_HEIGHT`, set by the Reader panel, none on a desktop): the text
// starts under them, and a place jumped to shows under them. It also tells
// which bookmarks of the chapter are within the text shown, after each move
// and scroll (`BookmarksOnScreen`), and marks its area (`SCROLL_AREA`) for
// the command that reads the words at its top for a new one
const ChapterView = ({
  book,
  content,
  moveTarget: target,
  moveSeq,
  reading,
  focused,
  title,
  author,
  chapter,
  chapters,
  previous,
  next,
  bookmarks,
  dispatch,
}: ChapterProps) => {
  const width = READING_WIDTH[reading.width] * READING_BASE_PX
  const position = focused ? reading.focusPosition : reading.position
  const area = useRef<HTMLDivElement>(null)
  // Where the last jump left the area, until the next scroll: the scroll
  // event that lands there is the one of the jump, not of the reader
  const jumpedTo = useRef<number | null>(null)
  // The size of the content and of the area at the last scroll: a scroll
  // that comes with a new size is the browser keeping the place in range
  // (the text made smaller, the column wider), not the reader reading on
  const sizedAt = useRef<{ content: number; area: number } | null>(null)
  // The bookmarks within the text shown, told each time they change: where
  // their words are is found once per layout (a move, a new size, an image
  // loaded, the bookmarks changed), and a scroll only compares. Before the
  // first tell (`told` none) the page holds nothing of this chapter shown
  // here, so it is told once, but not with no bookmark in the chapter,
  // whose ids it can hold none of
  const spots = useRef<BookmarkSpot[] | null>(null)
  const told = useRef<string[] | null>(null)
  const latest = useRef({ book, chapter, bookmarks, dispatch })
  latest.current = { book, chapter, bookmarks, dispatch }
  const tellOnScreen = () => {
    const element = area.current
    const now = latest.current
    if (element === null) {
      return
    }
    spots.current ??=
      now.bookmarks.length === 0 ? [] : bookmarkSpots(element, now.bookmarks)
    const ids = spotsWithin(element, spots.current)
    const before = told.current ?? (now.bookmarks.length === 0 ? [] : null)
    if (
      before === null ||
      before.length !== ids.length ||
      before.some((id, index) => ids[index] !== id)
    ) {
      told.current = ids
      now.dispatch({
        _tag: 'BookmarksOnScreen',
        id: now.book,
        chapter: now.chapter,
        ids,
      })
    }
  }
  const bookmarksKey = bookmarks
    .map(({ id, words, progress }) => `${id} ${progress} ${words}`)
    .join('\n')
  // The place to go to, once the content of a move is in the page and
  // before it paints, so the reader never shows the wrong place first
  useLayoutEffect(() => {
    const element = area.current
    if (element === null) {
      return
    }
    const jumpTo = (top: number) => {
      element.scrollTop = top
      jumpedTo.current = element.scrollTop
      dispatch({
        _tag: 'Bars',
        page: 'content',
        msg: { _tag: 'Placed', top: Math.max(element.scrollTop, 0) },
      })
    }
    switch (target._tag) {
      case 'Top':
        jumpTo(0)
        return
      case 'Progress':
        jumpTo(target.progress * (element.scrollHeight - element.clientHeight))
        return
      case 'Fragment': {
        // The sanitizer prefixes the ids of a book
        const place = element.querySelector(
          `[id="user-content-${CSS.escape(target.id)}"]`,
        )
        jumpTo(
          place === null
            ? 0
            : place.getBoundingClientRect().top -
                element.getBoundingClientRect().top +
                element.scrollTop -
                barsHeightOf(element),
        )
        return
      }
      case 'Text': {
        // The words of a bookmark, at the top under the bars, or else its
        // progress
        const found = findText(element, target.words, target.progress)
        jumpTo(
          found === null
            ? target.progress * (element.scrollHeight - element.clientHeight)
            : found.getBoundingClientRect().top -
                element.getBoundingClientRect().top +
                element.scrollTop -
                barsHeightOf(element),
        )
        return
      }
      case 'Match': {
        // The first word found, a third of the way down
        const first = firstMatchOf(element, target.words)
        jumpTo(
          first === undefined
            ? 0
            : first.getBoundingClientRect().top -
                element.getBoundingClientRect().top +
                element.scrollTop -
                element.clientHeight / 3,
        )
      }
    }
    // Once per move: a scroll changes the target nothing
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveSeq, content.html, content.base])
  // Whether the chapter fits, once per move, measured each time its size
  // can change: the area of a hidden panel has no size until it shows,
  // and an image makes the chapter taller once it loads (a load event does
  // not bubble, so it is caught on its way down)
  useEffect(() => {
    const element = area.current
    if (element === null) {
      return
    }
    const told = { shown: false }
    const measure = () => {
      if (
        !told.shown &&
        element.clientHeight > 0 &&
        element.scrollHeight <= element.clientHeight &&
        Array.from(element.querySelectorAll('img')).every(
          (image) => image.complete,
        )
      ) {
        told.shown = true
        dispatch({ _tag: 'ShownWhole' })
      }
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    Array.from(element.children).forEach((child) => observer.observe(child))
    element.addEventListener('load', measure, true)
    element.addEventListener('error', measure, true)
    return () => {
      observer.disconnect()
      element.removeEventListener('load', measure, true)
      element.removeEventListener('error', measure, true)
    }
    // Once per move, as the place it goes to
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveSeq, content.html, content.base])
  // Where the bookmarks are, found again whenever the text may have moved,
  // then which of them are shown
  useEffect(() => {
    const element = area.current
    if (element === null) {
      return
    }
    const measure = () => {
      spots.current = null
      tellOnScreen()
    }
    // A burst of changes (the images of a chapter loading as it scrolls,
    // each with a new size) is measured once, at the next frame
    const frame = { id: null as number | null }
    const measureSoon = () => {
      frame.id ??= requestAnimationFrame(() => {
        frame.id = null
        measure()
      })
    }
    measure()
    const observer = new ResizeObserver(measureSoon)
    observer.observe(element)
    Array.from(element.children).forEach((child) => observer.observe(child))
    element.addEventListener('load', measureSoon, true)
    return () => {
      observer.disconnect()
      element.removeEventListener('load', measureSoon, true)
      if (frame.id !== null) {
        cancelAnimationFrame(frame.id)
      }
    }
    // Once per move and per change of the bookmarks; the reading settings
    // change the size of the text, which the observer sees
  }, [moveSeq, content.html, content.base, bookmarksKey])
  return (
    <div
      ref={area}
      {...{ [SCROLL_AREA]: '' }}
      className={SCROLLBAR}
      onScroll={(event) => {
        const element = event.currentTarget
        const room = element.scrollHeight - element.clientHeight
        const progress = room <= 0 ? 0 : element.scrollTop / room
        // Within the text: the bounce of a touch screen past either end
        // is no scroll of the reader
        const top = Math.min(Math.max(element.scrollTop, 0), Math.max(room, 0))
        const jumped = jumpedTo.current === element.scrollTop
        jumpedTo.current = null
        const sized = {
          content: element.scrollHeight,
          area: element.clientHeight,
        }
        const resized =
          sizedAt.current !== null &&
          (sizedAt.current.content !== sized.content ||
            sizedAt.current.area !== sized.area)
        sizedAt.current = sized
        if (jumped || resized) {
          dispatch({ _tag: 'Placed', progress, top })
        } else {
          dispatch({ _tag: 'Scrolled', progress, top })
        }
        tellOnScreen()
      }}
      onClick={(event) => {
        const pressed = event.target instanceof Element ? event.target : null
        const link = pressed?.closest('a[href]') ?? null
        const href = link?.getAttribute('href')
        if (href?.startsWith(BOOK_ORIGIN) === true) {
          event.preventDefault()
          const { path, fragment } = resolvePath('', href)
          dispatch({ _tag: 'GoTo', path, fragment, via: 'link' })
        } else if (
          pressed !== null &&
          link === null &&
          pressed.closest('button') === null &&
          // A word selected is not a tap
          (window.getSelection()?.isCollapsed ?? true)
        ) {
          dispatch({ _tag: 'Bars', page: 'content', msg: { _tag: 'Toggle' } })
        }
      }}
      style={{ minHeight: 0, flex: 1 }}
    >
      {/* On a phone the end of the chapter leaves room for a toast
          (`reader-ui/toast`), so Previous and Next stay clear of it */}
      <article
        className={clsx(
          'px-6 py-8 max-md:pb-24',
          readingFontClass(reading.font),
        )}
        style={{
          paddingTop: `calc(2rem + var(${BARS_HEIGHT}, 0px))`,
          '--reading-size': `${reading.fontSize}px`,
          '--reading-leading': reading.lineHeight,
        }}
      >
        <div
          className='flex w-full flex-col gap-5'
          style={{
            maxWidth: `${width}px`,
            // The room the column leaves, shared out by its position
            marginLeft: `calc((100% - min(100%, ${width}px)) * ${position})`,
          }}
        >
          <span className='text-theme-text-muted text-xs'>
            {title}
            {author !== null && ` · ${author}`}
          </span>
          <ArticleContentMemo
            html={content.html}
            base={content.base}
            sentenceLines={reading.sentenceLines}
            options={{ book: true }}
            marks={target._tag === 'Match' ? target.words : undefined}
          />
          {chapterNavView({ chapter, chapters, previous, next, dispatch })}
        </div>
      </article>
    </div>
  )
}

export const ChapterMemo = memo(ChapterView, ChapterPropsEq.equals)
