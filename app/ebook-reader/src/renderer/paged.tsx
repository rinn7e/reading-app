/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways, NullableEq } from '@rinn7e/tea-cup-prelude'
import { IconBookmark, IconBookmarkFilled } from '@tabler/icons-react'
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import * as A from 'fp-ts/ReadonlyArray'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import {
  type CSSProperties,
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { ArticleContentMemo } from 'reader-ui/article-content'
import {
  READING_BASE_PX,
  READING_WIDTH,
  type Reading,
  ReadingEq,
  readingFontClass,
} from 'reader-ui/reading/reading'
import { firstMatchOf } from 'reader-ui/search/match'
import { type Dispatcher } from 'tea-cup-fp'

import { BARS_HEIGHT } from './bars'
import { BOOK_ORIGIN, resolvePath } from './epub/epub'
import {
  CHAPTER_AREA,
  PAGE_COLUMNS,
  type PageBox,
  PageBoxEq,
  anchorOfPage,
  findText,
  pageOfProgress,
  pageOfRect,
} from './pages'
import {
  type ChapterContent,
  ChapterContentEq,
  type Msg,
  type Target,
  TargetEq,
} from './type'

// A chapter in pages, Swipe mode: its text in CSS columns, one column of
// text per page and a page as wide as the reader, the page shown moved
// into view. Scroll mode keeps `ChapterMemo`, the reader of before

// The margin at each side of a page, in pixels: a page is as wide as the
// reader, its text column and these margins, so the next page starts
// right past the edge of the reader
export const PAGE_MARGIN_PX = 24

// A swipe turns the page once it went this share of the page, or a flick
// of this speed (px per ms)
const TURN_SHARE = 0.15
const FLICK_SPEED = 0.4
// The travel of a finger before a swipe is read, as the drawer does
const SWIPE_SLOP_PX = 10
// The share of the page at each side a tap turns it from; the middle
// shows or hides the bars
const SIDE_SHARE = 0.25
// The wheel of a trackpad or a mouse turns one page per gesture: this
// travel, and a pause this long ends the gesture
const WHEEL_TURN_PX = 40
const WHEEL_PAUSE_MS = 250

// A bookmark of the chapter on screen, as the pages find it: its words, and
// its progress for a text that changed since
export interface PageBookmark {
  id: string
  words: string
  progress: number
}

const PageBookmarkEq: EqClass.Eq<PageBookmark> = EqClass.struct<PageBookmark>({
  id: S.Eq,
  words: S.Eq,
  progress: N.Eq,
})

export interface PagedChapterProps {
  // The book open, which the pages it measures belong to
  book: string
  content: ChapterContent
  // The target of the last move and its count: the pages go there once per
  // move
  moveTarget: Target
  moveSeq: number
  reading: Reading
  focused: boolean
  title: string
  author: string | null
  chapter: number
  // The page shown, and the pages of the chapter, none until it is laid out
  page: number
  count: number | null
  bookmarks: readonly PageBookmark[]
  // The page shown holds a bookmark: its ribbon is on
  marked: boolean
  // On a page of a phone, the strip at its left edge that drags the page
  // back to the contents (`dragEdge`), where a swipe turns no page; 0
  // elsewhere
  backEdge: number
  dispatch: Dispatcher<Msg>
}

export const PagedChapterPropsEq: EqClass.Eq<PagedChapterProps> =
  EqClass.struct<PagedChapterProps>({
    book: S.Eq,
    content: ChapterContentEq,
    moveTarget: TargetEq,
    moveSeq: N.Eq,
    reading: ReadingEq,
    focused: B.Eq,
    title: S.Eq,
    author: NullableEq(S.Eq),
    chapter: N.Eq,
    page: N.Eq,
    count: NullableEq(N.Eq),
    bookmarks: A.getEq(PageBookmarkEq),
    marked: B.Eq,
    backEdge: N.Eq,
    dispatch: EqAlways,
  })

// The width of a page, from the box of its text
const strideOf = (box: PageBox): number => box.width + 2 * PAGE_MARGIN_PX

// The columns of a chapter in a box: the text column as wide as the
// reading settings ask and no wider than the box, where they place it, and
// the gap that makes each next column start one page further
const columnsStyle = (
  box: PageBox,
  reading: Reading,
  focused: boolean,
): CSSProperties => {
  const column = Math.min(
    box.width,
    READING_WIDTH[reading.width] * READING_BASE_PX,
  )
  const position = focused ? reading.focusPosition : reading.position
  return {
    height: `${box.height}px`,
    width: `${column}px`,
    marginLeft: `${(box.width - column) * position}px`,
    columnWidth: `${column}px`,
    columnGap: `${strideOf(box) - column}px`,
    columnFill: 'auto',
    '--reading-size': `${reading.fontSize}px`,
    '--reading-leading': reading.lineHeight,
    '--page-height': `${box.height}px`,
  }
}

// The text of a chapter as its pages lay it out, for the reader and for
// the counter alike, so both count the same pages: the book above the
// text on the first page, the text, and the mark of its end, whose page is
// the last one
const pageTextView = ({
  content,
  reading,
  title,
  author,
  marks,
}: {
  content: ChapterContent
  reading: Reading
  title: string
  author: string | null
  marks: string[] | undefined
}) => (
  <>
    <span className='text-theme-text-muted block pb-5 text-xs'>
      {title}
      {author !== null && ` · ${author}`}
    </span>
    <ArticleContentMemo
      html={content.html}
      base={content.base}
      sentenceLines={reading.sentenceLines}
      options={{ book: true }}
      marks={marks}
    />
    <span data-page-end='' className='inline-block h-px w-px' />
  </>
)

// The pages of the text laid out in the columns: the page of the mark of
// its end, plus one
const countOf = (columns: Element, stride: number): number => {
  const end = columns.querySelector('[data-page-end]')
  const page =
    end === null
      ? null
      : pageOfRect(columns, stride, end.getBoundingClientRect())
  return (page ?? 0) + 1
}

// The page of the target of a move, in pages just laid out
const pageOfTarget = (
  columns: Element,
  stride: number,
  count: number,
  target: Target,
): number => {
  const pageOf = (rect: DOMRect | undefined, fallback: number) =>
    Math.min(
      count - 1,
      (rect === undefined ? null : pageOfRect(columns, stride, rect)) ??
        fallback,
    )
  switch (target._tag) {
    case 'Top':
      return 0
    case 'Progress':
      return pageOfProgress(target.progress, count)
    case 'Fragment':
      // The sanitizer prefixes the ids of a book
      return pageOf(
        columns
          .querySelector(`[id="user-content-${CSS.escape(target.id)}"]`)
          ?.getBoundingClientRect(),
        0,
      )
    case 'Match':
      return pageOf(
        firstMatchOf(columns, target.words)?.getBoundingClientRect(),
        0,
      )
    case 'Text':
      return pageOf(
        findText(
          columns,
          target.words,
          target.progress,
        )?.getBoundingClientRect(),
        pageOfProgress(target.progress, count),
      )
  }
}

// The page of each bookmark of the chapter: the page of its words, or of
// its progress for a text that changed since
const marksOf = (
  columns: Element,
  stride: number,
  count: number,
  bookmarks: readonly PageBookmark[],
): Record<string, number> =>
  Object.fromEntries(
    bookmarks.map((bookmark) => {
      const rect = findText(
        columns,
        bookmark.words,
        bookmark.progress,
      )?.getBoundingClientRect()
      const page = rect === undefined ? null : pageOfRect(columns, stride, rect)
      return [
        bookmark.id,
        Math.min(count - 1, page ?? pageOfProgress(bookmark.progress, count)),
      ]
    }),
  )

// The box of the text of a page in the frame of the reader: its room less
// its padding (the margins, the bars of a phone above it)
const boxOf = (frame: HTMLElement): PageBox => {
  const style = getComputedStyle(frame)
  const padding = (side: string) =>
    parseFloat(style.getPropertyValue(`padding-${side}`)) || 0
  return {
    width: Math.max(0, frame.clientWidth - padding('left') - padding('right')),
    height: Math.max(
      0,
      frame.clientHeight - padding('top') - padding('bottom'),
    ),
  }
}

// A swipe under way: where it started, and whether it is read as a swipe
// of the pages yet
interface Swipe {
  pointer: number
  x: number
  y: number
  at: number
  dx: number
  // Decided once the finger travelled the slop: a swipe across the page,
  // or anything else, left alone
  decided: 'swipe' | 'other' | null
}

// The chapter in pages. It measures its box (kept here: it is what the
// window gives the reader, not a state of the app), lays the text out,
// and tells the page each layout shows (`Paginated`): the page of the
// target of a move, once per move, or after a new size, new reading
// settings or an image loaded, the page that holds the first word shown
// before, so the reader stays at its text. A page turned comes back as
// `page`; a swipe moves the pages with the finger, then turns one or goes
// back. A tap on a side of the page turns it, in the middle shows or hides
// the bars
const PagedChapterView = ({
  book,
  content,
  moveTarget,
  moveSeq,
  reading,
  focused,
  title,
  author,
  chapter,
  page,
  count,
  bookmarks,
  marked,
  backEdge,
  dispatch,
}: PagedChapterProps) => {
  const area = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const columns = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState<PageBox | null>(null)
  // The move last laid out: a layout for another one goes to its target
  const laidOutMove = useRef<number | null>(null)
  // The first word of the page shown, found again after a new layout
  const anchor = useRef<Range | null>(null)
  const swipe = useRef<Swipe | null>(null)
  // A swipe just ended: the click that follows it is no tap
  const swiped = useRef(false)
  const wheel = useRef<{ travel: number; turned: boolean; timer: number }>({
    travel: 0,
    turned: false,
    timer: 0,
  })
  const stride = box === null ? 0 : strideOf(box)
  // The page shown, also while the model is told of a new layout: the
  // layout moves the columns at once, before it paints
  const shownPage = useRef(page)
  shownPage.current = page

  // The box, now and on every new size of the reader
  useLayoutEffect(() => {
    const element = frame.current
    if (element === null) {
      return
    }
    const measure = () => {
      const next = boxOf(element)
      setBox((before) =>
        before !== null && PageBoxEq.equals(before, next) ? before : next,
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // Lays the text out: on a move, at its target; else at the text shown
  const layOut = () => {
    const element = columns.current
    if (element === null || box === null || box.width <= 0) {
      return
    }
    const moved = laidOutMove.current !== moveSeq
    laidOutMove.current = moveSeq
    const counted = countOf(element, stride)
    const kept =
      anchor.current === null
        ? null
        : pageOfRect(element, stride, anchor.current.getBoundingClientRect())
    const shown = Math.min(
      counted - 1,
      moved
        ? pageOfTarget(element, stride, counted, moveTarget)
        : (kept ?? shownPage.current),
    )
    // Moved at once, with no slide: a new layout is no page turned
    element.style.transitionProperty = 'none'
    element.style.transform = `translateX(${-shown * stride}px)`
    element.dataset.page = String(shown)
    void element.offsetWidth
    element.style.transitionProperty = ''
    anchor.current = anchorOfPage(element, stride, shown)
    dispatch({
      _tag: 'Paginated',
      id: book,
      chapter,
      box,
      count: counted,
      page: shown,
      marks: marksOf(element, stride, counted, bookmarks),
    })
  }

  // The bookmarks by their contents, a new array on every render
  const bookmarksKey = JSON.stringify(bookmarks)
  // A move, a new box or new reading settings, or the bookmarks of the
  // chapter changed
  useLayoutEffect(
    layOut,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      moveSeq,
      content.html,
      content.base,
      box,
      reading.fontSize,
      reading.lineHeight,
      reading.width,
      reading.font,
      reading.sentenceLines,
      reading.position,
      reading.focusPosition,
      focused,
      bookmarksKey,
    ],
  )

  // An image makes the text longer once it loads (a load event does not
  // bubble, so it is caught on its way down)
  useEffect(() => {
    const element = columns.current
    if (element === null) {
      return
    }
    const loaded = () => layOut()
    element.addEventListener('load', loaded, true)
    element.addEventListener('error', loaded, true)
    return () => {
      element.removeEventListener('load', loaded, true)
      element.removeEventListener('error', loaded, true)
    }
  })

  // A page turned: its first word is the text kept through a new layout
  useEffect(() => {
    const element = columns.current
    // A reader with no room yet has laid nothing out (`layOut`)
    if (element !== null && box !== null && box.width > 0) {
      anchor.current = anchorOfPage(element, strideOf(box), page)
    }
  }, [page, box])

  // The pages under a finger: moved with it, or back to the page shown
  const follow = (dx: number | null) => {
    const element = columns.current
    if (element === null) {
      return
    }
    element.style.transitionProperty = dx === null ? '' : 'none'
    element.style.transform = `translateX(${-shownPage.current * stride + (dx ?? 0)}px)`
  }

  const turn = (by: 1 | -1) => dispatch({ _tag: 'TurnPage', by })

  return (
    <div
      ref={area}
      {...{ [CHAPTER_AREA]: '' }}
      className='relative flex min-h-0 flex-1 flex-col overflow-hidden'
      // The pages take every swipe; the reader never scrolls
      style={{ touchAction: 'none' }}
      onPointerDown={(event) => {
        // A browser sends no click after a swipe: a new press is a new
        // gesture, whose click is a tap
        swiped.current = false
        if (event.pointerType === 'mouse' || !event.isPrimary) {
          return
        }
        const left = area.current?.getBoundingClientRect().left ?? 0
        // The strip of the back swipe of a phone is the page behind's
        if (event.clientX - left <= backEdge) {
          return
        }
        swipe.current = {
          pointer: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          at: event.timeStamp,
          dx: 0,
          decided: null,
        }
      }}
      onPointerMove={(event) => {
        const current = swipe.current
        if (current === null || current.pointer !== event.pointerId) {
          return
        }
        const dx = event.clientX - current.x
        const dy = event.clientY - current.y
        if (current.decided === null) {
          if (Math.hypot(dx, dy) < SWIPE_SLOP_PX) {
            return
          }
          current.decided = Math.abs(dx) > Math.abs(dy) ? 'swipe' : 'other'
          if (current.decided === 'swipe') {
            event.currentTarget.setPointerCapture(event.pointerId)
          }
        }
        if (current.decided === 'swipe') {
          current.dx = dx
          follow(dx)
        }
      }}
      onPointerUp={(event) => {
        const current = swipe.current
        swipe.current = null
        if (
          current === null ||
          current.pointer !== event.pointerId ||
          current.decided !== 'swipe'
        ) {
          return
        }
        swiped.current = true
        const speed = current.dx / Math.max(1, event.timeStamp - current.at)
        const far = Math.abs(current.dx) >= stride * TURN_SHARE
        const flick = Math.abs(speed) >= FLICK_SPEED
        follow(null)
        if (far || flick) {
          turn(current.dx < 0 ? 1 : -1)
        }
      }}
      onPointerCancel={() => {
        if (swipe.current?.decided === 'swipe') {
          follow(null)
        }
        swipe.current = null
      }}
      onWheel={(event) => {
        // Across or down, whichever the gesture goes most
        const delta =
          Math.abs(event.deltaX) > Math.abs(event.deltaY)
            ? event.deltaX
            : event.deltaY
        const state = wheel.current
        window.clearTimeout(state.timer)
        state.timer = window.setTimeout(() => {
          state.travel = 0
          state.turned = false
        }, WHEEL_PAUSE_MS)
        if (state.turned) {
          return
        }
        state.travel += delta
        if (Math.abs(state.travel) >= WHEEL_TURN_PX) {
          state.turned = true
          turn(state.travel > 0 ? 1 : -1)
        }
      }}
      onClick={(event) => {
        if (swiped.current) {
          swiped.current = false
          return
        }
        const pressed = event.target instanceof Element ? event.target : null
        const link = pressed?.closest('a[href]') ?? null
        const href = link?.getAttribute('href')
        if (href?.startsWith(BOOK_ORIGIN) === true) {
          event.preventDefault()
          const { path, fragment } = resolvePath('', href)
          dispatch({ _tag: 'GoTo', path, fragment, via: 'link' })
          return
        }
        if (
          pressed === null ||
          link !== null ||
          pressed.closest('button') !== null ||
          // A word selected is not a tap
          !(window.getSelection()?.isCollapsed ?? true)
        ) {
          return
        }
        const rect = event.currentTarget.getBoundingClientRect()
        const at =
          rect.width <= 0 ? 0.5 : (event.clientX - rect.left) / rect.width
        if (at < SIDE_SHARE) {
          turn(-1)
        } else if (at > 1 - SIDE_SHARE) {
          turn(1)
        } else {
          dispatch({ _tag: 'Bars', page: 'content', msg: { _tag: 'Toggle' } })
        }
      }}
    >
      {/* The ribbon of the page: on while the page holds a bookmark, and a
          press adds one there or takes it away */}
      <button
        type='button'
        aria-pressed={marked}
        aria-label={
          marked ? 'Remove the bookmark of this page' : 'Bookmark this page'
        }
        title={
          marked ? 'Remove the bookmark of this page' : 'Bookmark this page'
        }
        onClick={(event) => {
          event.stopPropagation()
          dispatch({ _tag: 'ToggleBookmark' })
        }}
        className={clsx(
          'absolute right-2 z-10 flex items-center justify-center rounded-md p-1.5',
          marked
            ? 'text-theme-accent'
            : 'text-theme-text-muted opacity-40 hover:opacity-100 focus-visible:opacity-100',
        )}
        style={{ top: `var(${BARS_HEIGHT}, 0px)` }}
      >
        {marked ? (
          <IconBookmarkFilled size='1.25rem' />
        ) : (
          <IconBookmark size='1.25rem' />
        )}
      </button>
      <div
        ref={frame}
        className='min-h-0 flex-1 overflow-clip'
        style={{
          paddingTop: `calc(2rem + var(${BARS_HEIGHT}, 0px))`,
          paddingBottom: '0.5rem',
          paddingLeft: `${PAGE_MARGIN_PX}px`,
          paddingRight: `${PAGE_MARGIN_PX}px`,
        }}
      >
        {box !== null && (
          <div
            ref={columns}
            {...{ [PAGE_COLUMNS]: '' }}
            data-stride={stride}
            data-page={page}
            className={clsx(
              'transition-transform duration-300 ease-out motion-reduce:transition-none',
              readingFontClass(reading.font),
            )}
            style={{
              ...columnsStyle(box, reading, focused),
              transform: `translateX(${-page * stride}px)`,
            }}
          >
            {pageTextView({
              content,
              reading,
              title,
              author,
              marks: moveTarget._tag === 'Match' ? moveTarget.words : undefined,
            })}
          </div>
        )}
      </div>
      {/* Where the reader is in the chapter; above the home indicator of a
          phone */}
      <footer
        className='text-theme-text-muted flex shrink-0 justify-center pt-1 pb-2 text-xs'
        style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
        aria-live='polite'
      >
        {count === null ? ' ' : `${page + 1} of ${count}`}
      </footer>
    </div>
  )
}

export const PagedChapterMemo = memo(
  PagedChapterView,
  PagedChapterPropsEq.equals,
)

// --- The counter of the pages of the other chapters

export interface PageCounterProps {
  book: string
  chapter: number
  // The layout the pages are counted in, and its box
  layout: string
  box: PageBox
  content: ChapterContent
  reading: Reading
  focused: boolean
  title: string
  author: string | null
  dispatch: Dispatcher<Msg>
}

export const PageCounterPropsEq: EqClass.Eq<PageCounterProps> =
  EqClass.struct<PageCounterProps>({
    book: S.Eq,
    chapter: N.Eq,
    layout: S.Eq,
    box: PageBoxEq,
    content: ChapterContentEq,
    reading: ReadingEq,
    focused: B.Eq,
    title: S.Eq,
    author: NullableEq(S.Eq),
    dispatch: EqAlways,
  })

// How long the counter waits for the images of a chapter before it counts
// with what loaded: a broken one never ends its wait
const IMAGES_WAIT_MS = 3000

// A chapter laid out as the reader would lay it out, out of sight and out
// of reach, to count its pages once its images loaded (`PagesCounted`)
const PageCounterView = ({
  book,
  chapter,
  layout,
  box,
  content,
  reading,
  focused,
  title,
  author,
  dispatch,
}: PageCounterProps) => {
  const columns = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = columns.current
    if (element === null) {
      return
    }
    const told = { done: false }
    const count = () => {
      if (told.done) {
        return
      }
      told.done = true
      dispatch({
        _tag: 'PagesCounted',
        id: book,
        chapter,
        layout,
        count: countOf(element, strideOf(box)),
      })
    }
    const images = () =>
      Array.from(element.querySelectorAll('img')).every(
        (image) => image.complete,
      )
    const loaded = () => {
      if (images()) {
        count()
      }
    }
    const timer = window.setTimeout(count, IMAGES_WAIT_MS)
    element.addEventListener('load', loaded, true)
    element.addEventListener('error', loaded, true)
    loaded()
    return () => {
      window.clearTimeout(timer)
      element.removeEventListener('load', loaded, true)
      element.removeEventListener('error', loaded, true)
    }
    // Once per chapter and layout
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, chapter, layout, content.html])
  return (
    <div
      aria-hidden='true'
      inert
      className='pointer-events-none invisible absolute top-0 left-0 overflow-hidden'
      style={{ width: `${strideOf(box)}px`, height: `${box.height}px` }}
    >
      <div
        ref={columns}
        // The rules of a page (`[data-page-columns]` of `index.css`), as the
        // reader lays it out
        {...{ [PAGE_COLUMNS]: '' }}
        className={readingFontClass(reading.font)}
        style={columnsStyle(box, reading, focused)}
      >
        {pageTextView({ content, reading, title, author, marks: undefined })}
      </div>
    </div>
  )
}

export const PageCounterMemo = memo(PageCounterView, PageCounterPropsEq.equals)
