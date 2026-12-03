/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways, NullableEq } from '@rinn7e/tea-cup-prelude'
import {
  IconBookmark,
  IconBookmarkFilled,
  IconChevronLeft,
  IconChevronRight,
  IconTypography,
} from '@tabler/icons-react'
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import * as A from 'fp-ts/ReadonlyArray'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import {
  type CSSProperties,
  type PointerEvent,
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { ArticleContentMemo } from 'reader-ui/article-content'
import { type BarsPhase, isBarsHidden } from 'reader-ui/layout/bars'
import {
  READING_BASE_PX,
  READING_WIDTH,
  type Reading,
  ReadingEq,
  readingFontClass,
} from 'reader-ui/reading/reading'
import { firstMatchOf } from 'reader-ui/search/match'
import { type Dispatcher } from 'tea-cup-fp'

import {
  type BookPage,
  BookPageEq,
  bookPageText,
  chapterLeftText,
} from './book-pages'
import { BOOK_ORIGIN, resolvePath } from './epub/epub'
import {
  CHAPTER_AREA,
  PAGE_COLUMNS,
  PAGE_SHOWN,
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
// shows or hides the page controls of a phone
const SIDE_SHARE = 0.25
// The least width of a side of the page a click turns it from, where the
// margin beside the text is narrower (a phone, a narrow window)
const SIDE_MIN_PX = 72

// How long the pages slide to a new one (\`duration-300\` of the columns)
const SLIDE_MS = 300

// The sides of a page a click turns it from: the margins beside its text,
// from the edge of the text to the edge of the reader, each at least
// \`SIDE_MIN_PX\` (or a quarter of a narrow page), in px from the left of the
// reader as wide as \`width\`
interface Sides {
  width: number
  before: number
  next: number
}

// The text column of a page in the reader: where it starts, in px from the
// left of the reader, and how wide it is, as \`columnsStyle\` places it
const columnOf = (
  box: PageBox,
  reading: Reading,
  focused: boolean,
): { left: number; width: number } => {
  const width = Math.min(
    box.width,
    READING_WIDTH[reading.width] * READING_BASE_PX,
  )
  const position = focused ? reading.focusPosition : reading.position
  return { left: PAGE_MARGIN_PX + (box.width - width) * position, width }
}

const sidesOf = (box: PageBox, reading: Reading, focused: boolean): Sides => {
  const width = strideOf(box)
  const { left: before, width: column } = columnOf(box, reading, focused)
  const least = Math.min(width * SIDE_SHARE, SIDE_MIN_PX)
  return {
    width,
    before: Math.max(before, least),
    next: Math.max(width - before - column, least),
  }
}

// The side of a page a point is on, `x` from the left of the reader as
// wide as `shown` on screen (none on a reader not laid out yet)
const sideAt = (
  sides: Sides,
  x: number,
  shown: number,
): 'before' | 'next' | null =>
  shown <= 0
    ? null
    : x < sides.before
      ? 'before'
      : x > sides.width - sides.next
        ? 'next'
        : null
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

export const PageBookmarkEq: EqClass.Eq<PageBookmark> =
  EqClass.struct<PageBookmark>({
    id: S.Eq,
    words: S.Eq,
    progress: N.Eq,
  })

// A chapter beside the one on screen, read ahead: laid out beside it, so a
// turn across chapters slides as any other
export interface PageNeighbour {
  chapter: number
  content: ChapterContent
}

export const PageNeighbourEq: EqClass.Eq<PageNeighbour> =
  EqClass.struct<PageNeighbour>({ chapter: N.Eq, content: ChapterContentEq })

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
  // The page shown in the whole book, once every chapter is counted in the
  // layout on screen (`book-pages.ts`); the page of the chapter until then
  bookPage: BookPage | null
  bookmarks: readonly PageBookmark[]
  // The page shown holds a bookmark: its ribbon is on
  marked: boolean
  // On a page of a phone, the strip at its left edge that drags the page
  // back to the contents (`dragEdge`), where a swipe turns no page; 0
  // elsewhere
  backEdge: number
  // The page controls of a page of a phone, which has no bars to hold
  // them (`pageControlsView`); none where the header of the reader holds
  // them, and the ribbon alone shows
  controls: PageControls | null
  // The chapters just before and after it, once read ahead
  neighbours: readonly PageNeighbour[]
  dispatch: Dispatcher<Msg>
}

// The page controls of a phone: whether the reading settings are open, and
// the phase of the bars of the reader page, which hide and show them as
// they hide and show the bars of Scroll mode (`reader-ui/layout/bars`)
export interface PageControls {
  settings: 'Closed' | 'Open'
  bars: BarsPhase
}

export const PageControlsEq: EqClass.Eq<PageControls> =
  EqClass.struct<PageControls>({ settings: S.Eq, bars: S.Eq })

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
    bookPage: NullableEq(BookPageEq),
    bookmarks: A.getEq(PageBookmarkEq),
    marked: B.Eq,
    backEdge: N.Eq,
    controls: NullableEq(PageControlsEq),
    neighbours: A.getEq(PageNeighbourEq),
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

// The text of a chapter as its pages lay it out: the book above the text
// on the first page, the text, and the mark of its end, whose page is the
// last one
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

// Loads every image of a chapter in pages: the sanitizer makes them lazy,
// and a lazy image on a page far out of sight never loads, so it would be
// laid out, and its pages counted, with no height
const loadImages = (columns: Element) => {
  for (const image of columns.querySelectorAll('img')) {
    image.setAttribute('loading', 'eager')
  }
}

// How far the pages are moved across, now: in the middle of a slide, the
// place the slide is at (the computed style follows a transition), and
// under a finger, the place it dragged them to
const translateOf = (element: HTMLElement): number => {
  const transform = getComputedStyle(element).transform
  const matrix = /^matrix(3d)?\((.+)\)$/.exec(transform)
  if (matrix !== null) {
    const values = (matrix[2] ?? '').split(',').map(Number)
    return values[matrix[1] === undefined ? 4 : 12] ?? 0
  }
  // A style not computed into a matrix (jsdom)
  return Number(/translateX\((-?[\d.]+)px\)/.exec(transform)?.[1] ?? 0)
}

const translate = (x: number): string => `translateX(${x}px)`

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

// The faint look of a page control: its colour at 40%, so the only
// opacity is the fade of the controls
const FAINT =
  'text-theme-text-muted/40 hover:text-theme-text-muted focus-visible:text-theme-text-muted'

// How a page control shows: faded in as it comes (`starting:`) and out as
// it hides (`opacity` only, none when the system asks for less motion),
// out of reach while it fades out
const controlClass = (bars: BarsPhase): string =>
  clsx(
    'transition-opacity duration-200 ease-out starting:opacity-0 motion-reduce:transition-none',
    isBarsHidden(bars) && 'opacity-0',
  )

// The page controls, in place of the bars of a page of a phone: back to
// the table of contents at the top left, and the reading settings (the A)
// beside the ribbon at the top right. Each taps on 44pt, drawn small and
// faint, sized in whole pixels: the rem of a phone is 17px, whose halves
// WebKit rounds one way for a faded icon and another for a plain one, so a
// press moved them. They hide on a new chapter and a page turned, and a tap
// in the middle of the page shows or hides them; the ribbon of a page with
// a bookmark stays, as the mark of the page. Once hidden they are not
// drawn at all: WebKit kept painting the A of a holder hidden and faded
// out, its computed style hidden. On a desktop (`controls` none) none is
// drawn, not even the ribbon: the bookmark button of the header of the
// reader holds it, filled while the page has a bookmark
const pageControlsView = ({
  controls,
  marked,
  dispatch,
}: {
  controls: PageControls | null
  marked: boolean
  dispatch: Dispatcher<Msg>
}) => {
  if (controls === null) {
    return null
  }
  const hiding = isBarsHidden(controls.bars)
  const drawn = controls.bars !== 'Hidden'
  const faded = controlClass(controls.bars)
  return (
    <>
      {drawn && (
        <div
          inert={hiding}
          className={clsx('absolute top-0 left-[8px] z-10', faded)}
        >
          <button
            type='button'
            aria-label='Back to the table of contents'
            title='Back to the table of contents'
            onClick={(event) => {
              event.stopPropagation()
              dispatch({ _tag: 'Layout', msg: { _tag: 'PhoneBack' } })
            }}
            className={clsx(
              FAINT,
              'flex items-center justify-center rounded-md p-[6px]',
            )}
          >
            <IconChevronLeft size={20} />
          </button>
        </div>
      )}
      <div className='absolute top-0 right-[8px] z-10 flex items-center'>
        {drawn && (
          <div inert={hiding} className={faded}>
            <button
              type='button'
              aria-label='Reading settings'
              title='Reading settings'
              aria-pressed={controls.settings === 'Open'}
              data-floating=''
              onClick={(event) => {
                event.stopPropagation()
                dispatch({
                  _tag: 'Layout',
                  msg: { _tag: 'ToggleFloating', panel: 'reading' },
                })
              }}
              // Only the A, in a small box while the settings are open
              className={clsx(
                'flex items-center justify-center',
                controls.settings === 'Closed' && FAINT,
              )}
            >
              <span
                className={clsx(
                  'flex items-center justify-center rounded p-[2px]',
                  controls.settings === 'Open' &&
                    'bg-theme-accent text-theme-bg',
                )}
              >
                {/* The A fills more of its box than the ribbon: drawn
                    smaller, with about its line */}
                <IconTypography size={18} stroke={2.2} />
              </span>
            </button>
          </div>
        )}
        {/* The ribbon: on while the page holds a bookmark, and a press adds
            one there or takes it away */}
        {(drawn || marked) && (
          <div inert={hiding && !marked} className={marked ? '' : faded}>
            <button
              type='button'
              aria-pressed={marked}
              aria-label={
                marked
                  ? 'Remove the bookmark of this page'
                  : 'Bookmark this page'
              }
              title={
                marked
                  ? 'Remove the bookmark of this page'
                  : 'Bookmark this page'
              }
              onClick={(event) => {
                event.stopPropagation()
                dispatch({ _tag: 'ToggleBookmark' })
              }}
              className={clsx(
                'flex items-center justify-center rounded-md p-[6px]',
                marked ? 'text-theme-accent' : FAINT,
              )}
            >
              {marked ? (
                <IconBookmarkFilled size={20} />
              ) : (
                <IconBookmark size={20} />
              )}
            </button>
          </div>
        )}
      </div>
    </>
  )
}

// The chapter in pages. It measures its box (kept here: it is what the
// window gives the reader, not a state of the app), lays the text out,
// and tells the page each layout shows (`Paginated`): the page of the
// target of a move, once per move, or after a new size, new reading
// settings or an image loaded, the page that holds the first word shown
// before, so the reader stays at its text. A page turned comes back as
// `page`; a swipe moves the pages with the finger, then turns one or goes
// back. A tap on a side of the page turns it, in the middle shows or hides
// the page controls of a phone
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
  bookPage,
  bookmarks,
  marked,
  backEdge,
  controls,
  neighbours,
  dispatch,
}: PagedChapterProps) => {
  const area = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  // The pages, moved across as one: the chapter on screen and its
  // neighbours beside it, each in a slot of its own
  const track = useRef<HTMLDivElement>(null)
  // The columns of the chapter on screen
  const columns = useRef<HTMLDivElement>(null)
  const slots = useRef(new Map<number, HTMLDivElement>())
  // The chapter last laid out, and where each slot was put then, in px from
  // the start of the chapter on screen: the place of the next chapter on
  // screen before it is, when a turn takes it there
  const placedChapter = useRef<number | null>(null)
  const offsets = useRef(new Map<number, number>())
  // The page the pages are moved to
  const shownAt = useRef<number | null>(null)
  const [box, setBox] = useState<PageBox | null>(null)
  // The move last laid out: a layout for another one goes to its target
  const laidOutMove = useRef<number | null>(null)
  // The first word of the page shown, found again after a new layout
  const anchor = useRef<Range | null>(null)
  const swipe = useRef<Swipe | null>(null)
  // A swipe let go that turns the page: the pages stay under the finger
  // until the turn places them
  const released = useRef(false)
  // A swipe just ended: the click that follows it is no tap
  const swiped = useRef(false)
  const wheel = useRef<{ travel: number; turned: boolean; timer: number }>({
    travel: 0,
    turned: false,
    timer: 0,
  })
  const stride = box === null ? 0 : strideOf(box)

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

  // The neighbours beside the chapter on screen of `count` pages: the
  // chapter before ending right before its first page, the chapter after
  // starting right past its last. Placed again as their images load
  const placeNeighbours = (count: number) => {
    const placed = new Map<number, number>()
    for (const [at, slot] of slots.current) {
      const slotColumns = slot.firstElementChild
      // Its images loaded ahead too, so it is laid out, and placed, with
      // their heights before a turn takes it on screen
      if (slotColumns !== null) {
        loadImages(slotColumns)
      }
      const left =
        at === chapter
          ? 0
          : at < chapter
            ? -(slotColumns === null ? 0 : countOf(slotColumns, stride)) *
              stride
            : count * stride
      slot.style.left = `${left}px`
      placed.set(at, left)
    }
    offsets.current = placed
  }

  // Lays the text out: on a move, at its target; else at the text shown.
  // A turn across chapters, onto a neighbour laid out beside the chapter
  // before, slides there from where the pages are, as a turn inside a
  // chapter does; any other new layout moves at once
  const layOut = () => {
    const element = columns.current
    if (element !== null) {
      loadImages(element)
    }
    const moving = track.current
    if (element === null || moving === null || box === null || box.width <= 0) {
      return
    }
    const moved = laidOutMove.current !== moveSeq
    laidOutMove.current = moveSeq
    // Where the pages are now, measured from this chapter, when it was a
    // neighbour of the chapter laid out before
    const beside =
      placedChapter.current === null || placedChapter.current === chapter
        ? undefined
        : offsets.current.get(chapter)
    const from = beside === undefined ? null : translateOf(moving) + beside
    placedChapter.current = chapter
    const counted = countOf(element, stride)
    const kept =
      anchor.current === null
        ? null
        : pageOfRect(element, stride, anchor.current.getBoundingClientRect())
    const shown = Math.min(
      counted - 1,
      moved
        ? pageOfTarget(element, stride, counted, moveTarget)
        : (kept ?? shownAt.current ?? page),
    )
    placeNeighbours(counted)
    const to = -shown * stride
    // About a page away: a turn, not a jump of the contents to a chapter
    // beside
    const slide = from !== null && Math.abs(from - to) <= stride * 1.5
    released.current = false
    moving.style.transitionProperty = 'none'
    moving.style.transform = translate(slide ? from : to)
    void moving.offsetWidth
    moving.style.transitionProperty = ''
    moving.style.transform = translate(to)
    shownAt.current = shown
    element.dataset.page = String(shown)
    anchor.current = anchorOfPage(element, stride, shown)
    dispatch({
      _tag: 'Paginated',
      id: book,
      chapter,
      box,
      count: counted,
      settled: Array.from(element.querySelectorAll('img')).every(
        (image) => image.complete,
      ),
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

  // A neighbour read ahead, or no longer beside the chapter: put in place
  // (its chapter, and its file and length for a content read again)
  const neighboursKey = neighbours
    .map(
      ({ chapter, content }) =>
        `${chapter}:${content.base}:${content.html.length}`,
    )
    .join()
  useLayoutEffect(() => {
    if (columns.current !== null && stride > 0) {
      placeNeighbours(countOf(columns.current, stride))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [neighboursKey])

  // A page turned inside the chapter: the pages slide to it. Not while the
  // page told is of a layout before (`count` none, after a move to another
  // chapter), which `layOut` places
  useLayoutEffect(() => {
    const moving = track.current
    if (
      moving === null ||
      count === null ||
      stride <= 0 ||
      shownAt.current === page
    ) {
      return
    }
    shownAt.current = page
    released.current = false
    if (columns.current !== null) {
      columns.current.dataset.page = String(page)
    }
    moving.style.transitionProperty = ''
    moving.style.transform = translate(-page * stride)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page])

  // An image makes the text longer once it loads (a load event does not
  // bubble, so it is caught on its way down): of the chapter on screen, its
  // pages are laid out anew, and of a neighbour, its place beside it
  useEffect(() => {
    const element = frame.current
    if (element === null) {
      return
    }
    const loaded = (event: Event) => {
      const current = columns.current
      if (
        current !== null &&
        event.target instanceof Node &&
        !current.contains(event.target)
      ) {
        if (stride > 0) {
          placeNeighbours(countOf(current, stride))
        }
        return
      }
      layOut()
    }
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
    // A reader with no room yet has laid nothing out (`layOut`), and a page
    // of a layout before is not of this chapter
    if (element !== null && box !== null && box.width > 0 && count !== null) {
      anchor.current = anchorOfPage(element, strideOf(box), page)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, box])

  // The pages under a finger: moved with it, or back to the page shown.
  // Past the first or last page of the chapter the neighbour beside it
  // comes in under the finger
  const follow = (dx: number | null) => {
    const moving = track.current
    if (moving === null) {
      return
    }
    moving.style.transitionProperty = dx === null ? '' : 'none'
    moving.style.transform = translate(
      -(shownAt.current ?? page) * stride + (dx ?? 0),
    )
  }

  const turn = (by: 1 | -1) => dispatch({ _tag: 'TurnPage', by })

  // The side of the page a mouse is over, whose click turns the page: drawn
  // as an arrow at that edge with a hand cursor, so the turns can be found.
  // A look of the mouse alone, never of a finger, kept in the view as it
  // changes nothing of the model
  const [hovered, setHovered] = useState<'before' | 'next' | null>(null)
  // While the pages slide to a new one the arrow hides, so it does not ride
  // over the text going by; its side still turns the page. Marked on the
  // reader itself (\`data-sliding\`), so a turn redraws nothing more
  const turnedFrom = useRef(`${chapter}:${page}`)
  useEffect(() => {
    const element = area.current
    const at = `${chapter}:${page}`
    if (turnedFrom.current === at || element === null) {
      return
    }
    turnedFrom.current = at
    element.dataset.sliding = ''
    const timer = window.setTimeout(() => {
      delete element.dataset.sliding
    }, SLIDE_MS)
    return () => window.clearTimeout(timer)
  }, [chapter, page])
  const sides = box === null ? null : sidesOf(box, reading, focused)
  const hoverAt = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse') {
      return
    }
    const rect = event.currentTarget.getBoundingClientRect()
    const pressed = event.target instanceof Element ? event.target : null
    const side =
      sides === null || pressed?.closest('a[href], button') != null
        ? null
        : sideAt(sides, event.clientX - rect.left, rect.width)
    if (side !== hovered) {
      setHovered(side)
    }
  }

  return (
    <div
      ref={area}
      {...{ [CHAPTER_AREA]: '' }}
      className={clsx(
        'group relative flex min-h-0 flex-1 flex-col overflow-hidden',
        hovered !== null && 'cursor-pointer',
      )}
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
      onPointerLeave={() => setHovered(null)}
      onPointerMove={(event) => {
        hoverAt(event)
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
        if (!(far || flick)) {
          follow(null)
          return
        }
        // Left under the finger: the turn slides from there, also onto a
        // chapter beside. A turn refused (the end of the book) leaves them
        // there, so they go back to the page shown once it is told
        released.current = true
        turn(current.dx < 0 ? 1 : -1)
        window.setTimeout(() => {
          if (released.current) {
            released.current = false
            follow(null)
          }
        })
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
        const side =
          sides === null
            ? null
            : sideAt(sides, event.clientX - rect.left, rect.width)
        if (side === 'before') {
          turn(-1)
        } else if (side === 'next') {
          turn(1)
        } else {
          // The middle shows or hides the page controls of a phone
          dispatch({ _tag: 'Bars', page: 'content', msg: { _tag: 'Toggle' } })
        }
      }}
    >
      {/* The arrows of the sides of the page, shown while a mouse is over
          one: a click there turns the page that way */}
      {(['before', 'next'] as const).map((side) => (
        <span
          key={side}
          aria-hidden='true'
          className={clsx(
            'text-theme-text-muted pointer-events-none absolute top-1/2 z-10 -translate-y-1/2 transition-opacity duration-150 motion-reduce:transition-none',
            hovered === side
              ? 'opacity-70 group-data-[sliding]:opacity-0'
              : 'opacity-0',
          )}
          // Just beside the edge of the text, in the side it turns from
          style={
            side === 'before'
              ? { left: `${Math.max(8, (sides?.before ?? 0) - 40)}px` }
              : { right: `${Math.max(8, (sides?.next ?? 0) - 40)}px` }
          }
        >
          {side === 'before' ? (
            <IconChevronLeft size='1.75rem' stroke={1.5} />
          ) : (
            <IconChevronRight size='1.75rem' stroke={1.5} />
          )}
        </span>
      ))}
      {pageControlsView({ controls, marked, dispatch })}
      <div
        ref={frame}
        // Under the buttons at its top, drawn small within their 44pt
        className='min-h-0 flex-1 overflow-clip pt-[max(2rem,32px)] max-md:pt-[max(2.5rem,44px)]'
        style={{
          paddingBottom: '0.5rem',
          paddingLeft: `${PAGE_MARGIN_PX}px`,
          paddingRight: `${PAGE_MARGIN_PX}px`,
        }}
      >
        {box !== null && (
          // Moved only by the layout, the page effect and a finger, never
          // by a render: a render after a turn across chapters would move
          // it before the layout knows where it was
          <div
            ref={track}
            className='relative transition-transform duration-300 ease-out motion-reduce:transition-none'
            style={{ height: `${box.height}px` }}
          >
            {[
              ...neighbours.filter((each) => each.chapter === chapter - 1),
              { chapter, content },
              ...neighbours.filter((each) => each.chapter === chapter + 1),
            ].map((slot) => {
              const shown = slot.chapter === chapter
              return (
                // By chapter, so a neighbour that comes on screen keeps its
                // layout, its images and its place on screen
                <div
                  key={slot.chapter}
                  ref={(element) => {
                    if (element === null) {
                      slots.current.delete(slot.chapter)
                    } else {
                      slots.current.set(slot.chapter, element)
                    }
                  }}
                  {...(shown
                    ? { [PAGE_SHOWN]: '' }
                    : { 'aria-hidden': true, inert: true })}
                  className='absolute top-0 left-0'
                >
                  <div
                    ref={shown ? columns : undefined}
                    {...{ [PAGE_COLUMNS]: '' }}
                    data-stride={stride}
                    className={readingFontClass(reading.font)}
                    style={columnsStyle(box, reading, focused)}
                  >
                    {pageTextView({
                      content: slot.content,
                      reading,
                      title,
                      author,
                      marks:
                        shown && moveTarget._tag === 'Match'
                          ? moveTarget.words
                          : undefined,
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
      {/* Where the reader is in the book once its pages are counted, else
          the pages left in the chapter (always in a big book), centred
          under the text column wherever its position puts it; above the
          home indicator of a phone */}
      <footer
        className='text-theme-text-muted flex shrink-0 pt-1 pb-2 text-xs'
        style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
        aria-live='polite'
      >
        {/* One line whatever its length, so the box of a page never depends
            on its text (a second line would shrink it, lay the pages out
            anew and count the book again): a text wider than the column, at
            a large text size of a phone, is cut at its end, so the page of
            the book always shows, and is read whole by a screen reader */}
        <span
          className='block truncate text-center'
          style={
            box === null
              ? { width: '100%' }
              : {
                  marginLeft: `${columnOf(box, reading, focused).left}px`,
                  width: `${columnOf(box, reading, focused).width}px`,
                }
          }
        >
          {bookPage !== null
            ? bookPageText(bookPage)
            : count === null
              ? ' '
              : chapterLeftText(count - page - 1)}
        </span>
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
  // The layout the pages are counted in, and the box of a page in it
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
export const IMAGES_WAIT_MS = 3000

// A chapter laid out as the reader would lay it out (the same text,
// `pageTextView`, and the same columns, `columnsStyle`, under the rules of
// a page of `index.css`), out of sight and out of reach, its pages counted
// once its images loaded (`PagesCounted`)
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
    const loaded = () => {
      if (
        Array.from(element.querySelectorAll('img')).every(
          (image) => image.complete,
        )
      ) {
        count()
      }
    }
    loadImages(element)
    const timer = window.setTimeout(count, IMAGES_WAIT_MS)
    element.addEventListener('load', loaded, true)
    element.addEventListener('error', loaded, true)
    loaded()
    return () => {
      told.done = true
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
