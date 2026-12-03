/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways, NullableEq } from '@rinn7e/tea-cup-prelude'
import {
  IconBookmarkFilled,
  IconCurrentLocation,
  IconPencil,
  IconTrash,
} from '@tabler/icons-react'
import clsx from 'clsx'
import * as A from 'fp-ts/Array'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { memo, useLayoutEffect, useRef } from 'react'
import { screenOf } from 'reader-ui/layout/layout'
import {
  type DragHandle,
  DragHandleEq,
  type PhoneBarProps,
} from 'reader-ui/layout/view'
import { type ReadingFont, readingFontClass } from 'reader-ui/reading/reading'
import { SCROLLBAR } from 'reader-ui/style'
import {
  UNREAD_TITLE,
  markIconView,
  markLabel,
  unreadDotView,
} from 'reader-ui/unread'
import { type Dispatcher } from 'tea-cup-fp'

import { actionsButtonView, openActionsMsg } from '../actions'
import {
  type PagePhone,
  PagePhoneEq,
  isBareTap,
  pageBarsView,
  underBars,
} from '../bars'
import { NO_BOOKMARKS, shownBookmarks } from '../bookmark'
import {
  type ShownDownload,
  ShownDownloadEq,
  downloadView,
  shownDownloadOf,
} from '../download'
import {
  type Epub,
  type LabelRun,
  LabelRunEq,
  type TocEntry,
  chapterOf,
} from '../epub/epub'
import {
  contentsTargetOf,
  entryLabelOf,
  isEntryUnread,
  lastReadEntryOf,
  unreadCount,
} from '../library'
import { useLongPress } from '../long-press'
import { pageOfProgress } from '../pages'
import {
  ICON_BUTTON,
  PANEL_HEADER,
  TOC_ROW,
  TOUCH_ROW,
  emptyView,
  lastReadBadgeView,
} from '../style'
import { type Model, type Msg, type TocTab, openBookOf } from '../type'

// The Table of contents panel: the entries of the book open, each row a
// memo component, so a chapter marked read redraws its rows alone

// An entry of the contents as its row shows it
export interface TocItem {
  label: string
  runs: LabelRun[]
  // The file of its chapter and the place in it; none for a heading that
  // only groups the entries under it
  path: string | null
  fragment: string | null
  // Its chapter in the spine, -1 for none
  chapter: number
  // In the chapter on screen
  current: boolean
  // Not read: its chapter, or for a heading, any entry under it
  unread: boolean
  // Holds the place reached in the book (`entryOfPlace`): marked Last
  // read, and picked, it goes on at that place
  lastRead: boolean
  // In Swipe mode, the pages of its chapter once counted, listed under the
  // first entry of the chapter, and the page on screen when the chapter is
  // the one on screen; none for every other entry
  pages: EntryPages | null
}

// The pages of a chapter, as its first entry lists them
export interface EntryPages {
  count: number
  current: number | null
}

const EntryPagesEq: EqClass.Eq<EntryPages> = EqClass.struct<EntryPages>({
  count: N.Eq,
  current: NullableEq(N.Eq),
})

export const TocItemEq: EqClass.Eq<TocItem> = EqClass.struct<TocItem>({
  label: S.Eq,
  runs: A.getEq(LabelRunEq),
  path: NullableEq(S.Eq),
  fragment: NullableEq(S.Eq),
  chapter: N.Eq,
  current: B.Eq,
  unread: B.Eq,
  lastRead: B.Eq,
  pages: NullableEq(EntryPagesEq),
})

// An entry and the entries under it
export interface TocNode {
  item: TocItem
  children: TocNode[]
}

// The entries under an entry are nodes too: their `Eq` is looked up when
// called, as `TocNodeEq` is not defined yet while it is built
export const TocNodeEq: EqClass.Eq<TocNode> = EqClass.struct<TocNode>({
  item: TocItemEq,
  children: { equals: (x, y) => A.getEq(TocNodeEq).equals(x, y) },
})

export interface TocRowProps {
  // The book open, whose contents these are
  book: string
  item: TocItem
  // Its place within its level, as the contents page of a book numbers it
  index: number
  depth: number
  // What was read from the book is kept, so its chapters can be marked
  markable: boolean
  // The device has no hover: its `...` button or a long press opens the
  // actions of the entry in a drawer, and its control on hover is not
  // drawn
  touch: boolean
  dispatch: Dispatcher<Msg>
}

export const TocRowPropsEq: EqClass.Eq<TocRowProps> =
  EqClass.struct<TocRowProps>({
    book: S.Eq,
    item: TocItemEq,
    index: N.Eq,
    depth: N.Eq,
    markable: B.Eq,
    touch: B.Eq,
    dispatch: EqAlways,
  })

// The label of an entry with the bold and italic the book gives it
const tocLabelView = (runs: LabelRun[]) => (
  <span className='min-w-0 flex-1'>
    {runs.map((run, index) => (
      <span
        key={index}
        className={clsx(run.bold && 'font-semibold', run.italic && 'italic')}
      >
        {run.text}
      </span>
    ))}
  </span>
)

// The dot of an entry not read yet, on the first line of a long title and
// said in words to a screen reader. Sized from the text of the contents,
// the same on a heading (0.65 of the text) as on an entry (0.75); on a phone,
// where they are 15/18 and 17/18 of the text, a little smaller on a heading
const tocDotView = (unread: boolean, size: string) => (
  <>
    <span aria-hidden='true' className='shrink-0 [&>svg]:inline'>
      {unreadDotView(!unread, size)}
    </span>
    {unread && <span className='sr-only'>Not read: </span>}
  </>
)

// The row of an entry and its control only, so a hover shows the control
// of this entry and not of the entries under it
const TocRowView = ({
  book,
  item: {
    label,
    runs,
    path,
    fragment,
    chapter,
    current,
    unread,
    lastRead,
    pages,
  },
  index,
  depth,
  markable,
  touch,
  dispatch,
}: TocRowProps) => {
  const indent = { paddingLeft: `${0.5 + depth * 1.25}rem` }
  // The entries of a chapter can be marked; a heading that only groups the
  // entries under it has nothing to offer
  const marks = chapter >= 0 && markable
  const openActions = () =>
    dispatch(
      openActionsMsg({
        _tag: 'Entry',
        book,
        chapter,
        label,
        read: !unread,
      }),
    )
  const longPress = useLongPress(touch && marks ? openActions : null)
  const number = (
    <span className='text-theme-text-muted min-w-[1.5em] shrink-0 text-right tabular-nums'>
      {index + 1}.
    </span>
  )
  return (
    <>
      <div
        {...longPress}
        className={clsx('group relative', touch && marks && TOUCH_ROW)}
      >
        {path === null ? (
          // A heading that only groups the entries under it
          <span
            style={indent}
            className='text-theme-text-muted flex items-baseline gap-2 px-2 pt-2 pb-1 text-[calc(1em*0.65)] font-semibold max-md:text-[calc(1em*15/18)]'
          >
            {tocDotView(unread, `${(0.5 * 0.75) / 0.65}em`)}
            {number}
            {tocLabelView(runs)}
          </span>
        ) : (
          <button
            type='button'
            aria-current={current ? 'location' : undefined}
            onClick={() =>
              dispatch(
                lastRead
                  ? { _tag: 'ContinueReading' }
                  : { _tag: 'GoTo', path, fragment, via: 'contents' },
              )
            }
            style={indent}
            // The number on the first line of a long title
            className={clsx(
              TOC_ROW,
              // Room for the mark control, or the actions button on touch,
              // which is 44pt on a phone (`reader.css`). The control is
              // 1.75em of the panel from `right-1`, and the row is 0.75 of
              // the panel (`TOC_ROW`), so its room is counted in the em of
              // the panel, with a little more as a gap
              chapter >= 0 &&
                'pr-[calc(2em/0.75+0.25rem)] max-md:pr-[calc(44px+0.25rem)]',
              current && 'bg-theme-hover',
              // One weight: not read wins over the chapter on screen
              unread ? UNREAD_TITLE : current && 'font-medium',
            )}
          >
            {tocDotView(unread, '0.5em')}
            {number}
            {tocLabelView(runs)}
            {lastRead && lastReadBadgeView('self-center text-[0.75em]')}
          </button>
        )}
        {marks &&
          touch &&
          actionsButtonView({
            title: label,
            onClick: openActions,
            // Sized from the text of the contents, as the mark control, and
            // in the middle of the row on a phone, where it taps on 44pt
            // (`reader.css`)
            className:
              'absolute top-[0.2em] right-1 h-[1.75em] w-[1.75em] max-md:top-1/2 max-md:-translate-y-1/2',
          })}
        {marks && !touch && (
          // As the control of an article of the RSS reader; the entries in
          // one chapter mark it together
          <button
            type='button'
            // Named with its chapter, as a screen reader goes from one row to
            // the next
            aria-label={`${markLabel(!unread)}: ${label}`}
            title={markLabel(!unread)}
            onClick={() =>
              dispatch({ _tag: 'MarkChapter', chapter, read: unread })
            }
            // Sized from the text of the contents, as its rows are
            className='text-theme-text-muted hover:text-theme-text-main hover:bg-theme-bg absolute top-[0.2em] right-1 flex h-[1.75em] w-[1.75em] items-center justify-center rounded-md opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
          >
            {markIconView(!unread)}
          </button>
        )}
      </div>
      {/* Under the row, apart from it, so the controls of the row stay in
        the middle of the row and not of its pages */}
      {pages !== null &&
        entryPagesView({ chapter, label, pages, indent, dispatch })}
    </>
  )
}

// The pages of a chapter under its entry, folded behind their count, each
// a button that opens its page; the page on screen is marked
const entryPagesView = ({
  chapter,
  label,
  pages,
  indent,
  dispatch,
}: {
  chapter: number
  label: string
  pages: EntryPages
  indent: { paddingLeft: string }
  dispatch: Dispatcher<Msg>
}) => (
  <details
    style={indent}
    className='text-theme-text-muted px-2 pb-1 text-[0.75em] max-md:text-[calc(1em*15/18)]'
  >
    <summary className='hover:text-theme-text-main w-fit cursor-pointer rounded-md py-0.5 pl-[calc(1.5em+0.5rem)]'>
      {pages.count === 1 ? '1 page' : `${pages.count} pages`}
    </summary>
    <ul
      aria-label={`Pages of ${label}`}
      className='flex flex-wrap gap-1 pt-1 pl-[calc(1.5em+0.5rem)]'
    >
      {Array.from({ length: pages.count }, (_, page) => (
        <li key={page}>
          <button
            type='button'
            aria-current={page === pages.current ? 'page' : undefined}
            aria-label={`Page ${page + 1} of ${pages.count}`}
            onClick={() => dispatch({ _tag: 'GoToPage', chapter, page })}
            className={clsx(
              'min-w-[2.25em] rounded-md border px-1 py-0.5 tabular-nums',
              page === pages.current
                ? 'bg-theme-accent text-theme-bg border-transparent'
                : 'border-theme-line hover:bg-theme-hover',
            )}
          >
            {page + 1}
          </button>
        </li>
      ))}
    </ul>
  </details>
)

export const TocRowMemo = memo(TocRowView, TocRowPropsEq.equals)

// --- The bookmarks of the book open

// A bookmark as its row shows it
export interface BookmarkItem {
  id: string
  // Its name, or else the words of its place
  title: string
  named: boolean
  // The entry of the contents its chapter belongs to, or else the number
  // of its chapter
  entry: string
  // Its page in the layout on screen, once its chapter is counted
  page: number | null
  // The bookmark of the place on screen
  current: boolean
}

export const BookmarkItemEq: EqClass.Eq<BookmarkItem> =
  EqClass.struct<BookmarkItem>({
    id: S.Eq,
    title: S.Eq,
    named: B.Eq,
    entry: S.Eq,
    page: NullableEq(N.Eq),
    current: B.Eq,
  })

export interface BookmarkRowProps {
  // The book open, whose bookmark this is
  book: string
  item: BookmarkItem
  // The device has no hover (`TocRowProps`)
  touch: boolean
  dispatch: Dispatcher<Msg>
}

export const BookmarkRowPropsEq: EqClass.Eq<BookmarkRowProps> =
  EqClass.struct<BookmarkRowProps>({
    book: S.Eq,
    item: BookmarkItemEq,
    touch: B.Eq,
    dispatch: EqAlways,
  })

// The hover buttons of a bookmark: sized from the text of the contents, as
// the mark control of an entry
const BOOKMARK_ACTION =
  'text-theme-text-muted hover:text-theme-text-main hover:bg-theme-bg flex h-[1.75em] w-[1.75em] items-center justify-center rounded-md opacity-0 group-hover:opacity-100 focus-visible:opacity-100'

// A bookmark: a pick goes there, and its actions rename or remove it, from
// its buttons on hover or, with no hover, from the drawer
const BookmarkRowView = ({
  book,
  item: { id, title, named, entry, page, current },
  touch,
  dispatch,
}: BookmarkRowProps) => {
  const openActions = () =>
    dispatch(openActionsMsg({ _tag: 'Bookmark', book, id, title }))
  const longPress = useLongPress(touch ? openActions : null)
  return (
    <div {...longPress} className={clsx('group relative', touch && TOUCH_ROW)}>
      <button
        type='button'
        aria-current={current ? 'location' : undefined}
        onClick={() => dispatch({ _tag: 'GoToBookmark', id })}
        className={clsx(
          TOC_ROW,
          // Room for the two buttons on hover, or the actions button
          'pr-[calc(4em/0.75+0.5rem)] max-md:pr-[calc(44px+0.25rem)]',
          current && 'bg-theme-hover',
        )}
      >
        <IconBookmarkFilled
          aria-hidden='true'
          size='0.875em'
          className='text-theme-accent shrink-0 self-center'
        />
        <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
          <span className={clsx('line-clamp-2', !named && 'italic')}>
            {named ? title : `“${title}…”`}
          </span>
          <span className='text-theme-text-muted truncate text-[0.85em]'>
            {page === null ? entry : `${entry} · page ${page + 1}`}
          </span>
        </span>
      </button>
      {touch ? (
        actionsButtonView({
          title,
          onClick: openActions,
          className:
            'absolute top-[0.2em] right-1 h-[1.75em] w-[1.75em] max-md:top-1/2 max-md:-translate-y-1/2',
        })
      ) : (
        <span className='absolute top-[0.2em] right-1 flex gap-0.5'>
          <button
            type='button'
            aria-label={`Rename the bookmark: ${title}`}
            title='Rename'
            onClick={() => dispatch({ _tag: 'RenameBookmark', id })}
            className={BOOKMARK_ACTION}
          >
            <IconPencil size='0.875em' />
          </button>
          <button
            type='button'
            aria-label={`Remove the bookmark: ${title}`}
            title='Remove'
            onClick={() => dispatch({ _tag: 'RemoveBookmark', id })}
            className={BOOKMARK_ACTION}
          >
            <IconTrash size='0.875em' />
          </button>
        </span>
      )}
    </div>
  )
}

export const BookmarkRowMemo = memo(BookmarkRowView, BookmarkRowPropsEq.equals)

// The tabs of the header: the entries of the book, or its bookmarks
const TOC_TABS: { tab: TocTab; label: string }[] = [
  { tab: 'contents', label: 'Contents' },
  { tab: 'bookmarks', label: 'Bookmarks' },
]

// The ids that tie each tab to the list it shows
const tabId = (tab: TocTab): string => `toc-tab-${tab}`
const tabPanelId = (tab: TocTab): string => `toc-panel-${tab}`

// One tab in the order of the keys, the Left and Right arrows moving
// between them as the tabs of a system do
const tocTabsView = (tab: TocTab, dispatch: Dispatcher<Msg>) => (
  <div
    role='tablist'
    aria-label='Table of contents'
    className='flex gap-1'
    onKeyDown={(event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
        return
      }
      event.preventDefault()
      const at = TOC_TABS.findIndex((each) => each.tab === tab)
      const next =
        TOC_TABS[
          (at + (event.key === 'ArrowRight' ? 1 : -1) + TOC_TABS.length) %
            TOC_TABS.length
        ]
      if (next !== undefined) {
        event.currentTarget
          .querySelector<HTMLElement>(`#${tabId(next.tab)}`)
          ?.focus()
        dispatch({ _tag: 'ShowTocTab', tab: next.tab })
      }
    }}
  >
    {TOC_TABS.map((each) => (
      <button
        key={each.tab}
        id={tabId(each.tab)}
        type='button'
        role='tab'
        aria-selected={each.tab === tab}
        aria-controls={tabPanelId(each.tab)}
        tabIndex={each.tab === tab ? 0 : -1}
        onClick={() => dispatch({ _tag: 'ShowTocTab', tab: each.tab })}
        className={clsx(
          'rounded-md px-2 py-1 text-sm font-semibold',
          each.tab === tab
            ? 'bg-theme-hover'
            : 'text-theme-text-muted hover:bg-theme-hover',
        )}
      >
        {each.label}
      </button>
    ))}
  </div>
)

// The path of an entry in the tree, as an attribute of its item, so the
// button of the header finds the row to scroll to
const entryKey = (path: number[]): string => path.join('.')

const tocListView = ({
  book,
  nodes,
  above,
  markable,
  touch,
  dispatch,
}: {
  book: string
  nodes: TocNode[]
  // The path of the entry these are under, empty at the top
  above: number[]
  markable: boolean
  touch: boolean
  dispatch: Dispatcher<Msg>
}): React.ReactNode => (
  <ul className='flex flex-col gap-0.5'>
    {nodes.map(({ item, children }, index) => (
      <li
        key={`${item.path ?? 'heading'}#${item.fragment ?? ''}-${index}`}
        data-entry={entryKey([...above, index])}
      >
        <TocRowMemo
          book={book}
          item={item}
          index={index}
          depth={above.length}
          markable={markable}
          touch={touch}
          dispatch={dispatch}
        />
        {children.length > 0 &&
          tocListView({
            book,
            nodes: children,
            above: [...above, index],
            markable,
            touch,
            dispatch,
          })}
      </li>
    ))}
  </ul>
)

// The contents of the book open
export interface TocContents {
  // The id of the book open
  book: string
  nodes: TocNode[]
  // What was read from the book is kept: none while its title is still
  // being read (a book the URL opened), and nothing to mark then
  markable: boolean
  // A chapter counted is not read, and one is read
  canMarkRead: boolean
  canMarkUnread: boolean
  // How far down the contents were scrolled when this book showed them
  // last, where they open again
  scroll: number
  // The entry the button of the header scrolls to (`contentsTargetOf`),
  // none when there is none, which disables it
  target: number[] | null
  // The last press of that button in this book, by its count: the
  // contents scroll to its entry once, when it changes
  jump: number | null
  // The bookmarks of the book, in reading order
  bookmarks: BookmarkItem[]
}

export const TocContentsEq: EqClass.Eq<TocContents> =
  EqClass.struct<TocContents>({
    book: S.Eq,
    nodes: A.getEq(TocNodeEq),
    markable: B.Eq,
    canMarkRead: B.Eq,
    canMarkUnread: B.Eq,
    scroll: N.Eq,
    target: NullableEq(A.getEq(N.Eq)),
    jump: NullableEq(N.Eq),
    bookmarks: A.getEq(BookmarkItemEq),
  })

export interface TocPanelProps {
  handle: DragHandle
  // The entries of the book, or its bookmarks
  tab: TocTab
  // Swipe mode: the book is read in pages, which have bookmarks, so the
  // Bookmarks tab shows
  pages: boolean
  // None with no book open
  contents: TocContents | null
  // On a phone, the download of the book being opened: its page slides in
  // at once, over the row that shows it on a desktop
  download: ShownDownload | null
  // In the font of the book and sized from its text size, as the reading
  // settings say
  fontSize: number
  font: ReadingFont
  // The device has no hover (`TocRowProps`)
  touch: boolean
  // On a page of a phone: its bar, drawn with the header as bars that
  // float over the contents and hide while they scroll, and their phase;
  // none in the layout, where the header stays above the contents
  phone: PagePhone | null
  dispatch: Dispatcher<Msg>
}

export const TocPanelPropsEq: EqClass.Eq<TocPanelProps> =
  EqClass.struct<TocPanelProps>({
    handle: DragHandleEq,
    tab: S.Eq,
    pages: B.Eq,
    contents: NullableEq(TocContentsEq),
    download: NullableEq(ShownDownloadEq),
    fontSize: N.Eq,
    font: S.Eq,
    touch: B.Eq,
    phone: NullableEq(PagePhoneEq),
    dispatch: EqAlways,
  })

const TocPanelView = ({
  handle,
  tab,
  pages,
  contents,
  download,
  fontSize,
  font,
  touch,
  phone,
  dispatch,
}: TocPanelProps) => {
  const area = useRef<HTMLElement>(null)
  // Where the restore left the area, so its own scroll is not kept as a
  // scroll of the reader
  const restoredTo = useRef<number | null>(null)
  const book = contents?.book ?? null
  const drawn = (contents?.nodes.length ?? 0) > 0
  // The scroll kept, as the last render had it, for a restore that waits
  // for the area to have room
  const kept = useRef(0)
  // A restore is due: a book shown, or the area shown again
  const due = useRef(false)
  // On a page of a phone, whose bars are told where the restore put them
  const onPhone = useRef(false)
  useLayoutEffect(() => {
    kept.current = contents?.scroll ?? 0
    onPhone.current = phone !== null
  })
  // The contents go where they were left, once the area has room: a panel
  // hidden on a desktop (from the top bar, or floating in focus) stays drawn
  // with none, and its scroll is lost while it is hidden
  const restore = () => {
    const element = area.current
    if (
      element === null ||
      !due.current ||
      book === null ||
      !drawn ||
      element.clientHeight === 0
    ) {
      return
    }
    due.current = false
    element.scrollTop =
      kept.current * (element.scrollHeight - element.clientHeight)
    restoredTo.current = element.scrollTop
    // Not a scroll of the reader: the bars stay shown, and the next scroll
    // counts from here
    if (onPhone.current) {
      dispatch({
        _tag: 'Bars',
        page: 'toc',
        msg: { _tag: 'Placed', top: Math.max(element.scrollTop, 0) },
      })
    }
  }
  // Once per book shown: a scroll of the reader moves the scroll kept and
  // changes nothing here
  useLayoutEffect(() => {
    due.current = true
    restore()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, drawn])
  useLayoutEffect(() => {
    const element = area.current
    if (element === null) {
      return
    }
    const observer = new ResizeObserver(() => {
      if (element.clientHeight === 0) {
        due.current = true
      } else {
        restore()
      }
    })
    observer.observe(element)
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, drawn])
  // The press of the button of the header the contents went to last, in
  // the book they showed then: a press made before this panel was drawn (a
  // page of a phone opened again), or in a book shown again since, is not
  // one to go to
  const jump = contents?.jump ?? null
  const target = contents?.target ?? null
  const jumped = useRef({ book, jump })
  useLayoutEffect(() => {
    const element = area.current
    const before = jumped.current
    jumped.current = { book, jump }
    if (
      before.book !== book ||
      before.jump === jump ||
      element === null ||
      book === null ||
      target === null
    ) {
      return
    }
    const row = element.querySelector(
      `[data-entry="${entryKey(target)}"]`,
    )?.firstElementChild
    if (!(row instanceof HTMLElement)) {
      return
    }
    // A keyboard or a screen reader goes on from the entry, and the next
    // Tab does not scroll back to where the contents were
    row.querySelector('button')?.focus({ preventScroll: true })
    // In the middle of what shows of the contents: under the bars of a
    // phone, which float over their top (`underBars`)
    const shownTop = onPhone.current
      ? parseFloat(getComputedStyle(element).paddingTop) || 0
      : 0
    const rowTop =
      row.getBoundingClientRect().top -
      element.getBoundingClientRect().top +
      element.scrollTop
    element.scrollTop =
      rowTop +
      row.offsetHeight / 2 -
      (shownTop + (element.clientHeight - shownTop) / 2)
    // Kept as a scroll of the reader is, but the bars, shown by the press,
    // stay shown: the next scroll counts from here
    restoredTo.current = element.scrollTop
    const room = element.scrollHeight - element.clientHeight
    if (room <= 0) {
      return
    }
    const top = Math.min(Math.max(element.scrollTop, 0), room)
    if (onPhone.current) {
      dispatch({ _tag: 'Bars', page: 'toc', msg: { _tag: 'Placed', top } })
    }
    dispatch({
      _tag: 'ContentsScrolled',
      id: book,
      progress: element.scrollTop / room,
      top,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, jump])
  const onScroll = () => {
    const element = area.current
    if (element === null || book === null) {
      return
    }
    const room = element.scrollHeight - element.clientHeight
    if (room <= 0 || restoredTo.current === element.scrollTop) {
      return
    }
    restoredTo.current = null
    dispatch({
      _tag: 'ContentsScrolled',
      id: book,
      progress: element.scrollTop / room,
      // Within the contents, so the bounce of a touch screen past their
      // end is no scroll
      top: Math.min(Math.max(element.scrollTop, 0), room),
    })
  }
  const header = (
    <header {...handle} className={PANEL_HEADER}>
      <h2
        className={clsx(
          'flex-1 text-sm font-semibold',
          contents !== null && pages && 'sr-only',
        )}
      >
        Table of contents
      </h2>
      {contents !== null && pages && (
        <span className='flex-1'>{tocTabsView(tab, dispatch)}</span>
      )}
      {contents !== null && tab === 'contents' && (
        <>
          <button
            type='button'
            aria-label='Scroll to the current entry'
            title='Scroll to the current entry'
            disabled={contents.target === null}
            onClick={() => dispatch({ _tag: 'ShowCurrentEntry' })}
            className={ICON_BUTTON}
          >
            <IconCurrentLocation size='0.875rem' />
          </button>
          <button
            type='button'
            aria-label='Mark the book read'
            title='Mark every chapter of the book read'
            disabled={!contents.canMarkRead}
            onClick={() => dispatch({ _tag: 'MarkBook', read: true })}
            className={ICON_BUTTON}
          >
            {markIconView(false)}
          </button>
          <button
            type='button'
            aria-label='Mark the book unread'
            title='Mark every chapter of the book not read'
            disabled={!contents.canMarkUnread}
            onClick={() => dispatch({ _tag: 'MarkBook', read: false })}
            className={ICON_BUTTON}
          >
            {markIconView(true)}
          </button>
        </>
      )}
    </header>
  )
  const bookmarks = contents !== null && tab === 'bookmarks' && (
    <div
      role='tabpanel'
      id={tabPanelId('bookmarks')}
      aria-labelledby={tabId('bookmarks')}
      // The bars of a phone hide while the list scrolls, as the contents
      onScroll={
        phone === null
          ? undefined
          : (event) => {
              const element = event.currentTarget
              const room = element.scrollHeight - element.clientHeight
              dispatch({
                _tag: 'Bars',
                page: 'toc',
                msg: {
                  _tag: 'Scrolled',
                  top: Math.min(Math.max(element.scrollTop, 0), room),
                },
              })
            }
      }
      onClick={
        phone === null
          ? undefined
          : (event) => {
              if (isBareTap(event.target)) {
                dispatch({ _tag: 'Bars', page: 'toc', msg: { _tag: 'Show' } })
              }
            }
      }
      style={{ fontSize: `${fontSize}px`, paddingTop: underBars('0.5rem') }}
      className={clsx(
        'reading-font flex min-h-0 flex-1 flex-col p-2',
        readingFontClass(font),
        SCROLLBAR,
      )}
    >
      {contents.bookmarks.length === 0 ? (
        emptyView(
          'No bookmarks in this book yet. The ribbon at the top corner of a page, or the bookmark button of the Reader, adds one on the page shown.',
        )
      ) : (
        <ul className='flex flex-col gap-0.5'>
          {contents.bookmarks.map((item) => (
            <li key={item.id}>
              <BookmarkRowMemo
                book={contents.book}
                item={item}
                touch={touch}
                dispatch={dispatch}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
  const body = (
    <nav
      ref={area}
      // Kept while the bookmarks show, so the contents keep their scroll
      hidden={bookmarks !== false}
      // With a book open in pages, the list of the Contents tab
      {...(contents === null || !pages
        ? {}
        : {
            role: 'tabpanel',
            id: tabPanelId('contents'),
            'aria-labelledby': tabId('contents'),
          })}
      onScroll={onScroll}
      // A tap beside the entries shows the bars of a phone
      onClick={
        phone === null
          ? undefined
          : (event) => {
              if (isBareTap(event.target)) {
                dispatch({ _tag: 'Bars', page: 'toc', msg: { _tag: 'Show' } })
              }
            }
      }
      aria-label='Table of contents'
      // Under the bars of a phone, which float over its top
      style={{ fontSize: `${fontSize}px`, paddingTop: underBars('0.5rem') }}
      className={clsx(
        'reading-font flex min-h-0 flex-1 flex-col p-2',
        readingFontClass(font),
        SCROLLBAR,
      )}
    >
      {contents === null && download !== null
        ? downloadView({ ...download, dispatch })
        : contents === null
          ? emptyView('The table of contents of the book open shows here.')
          : contents.nodes.length === 0
            ? emptyView('This book has no table of contents.')
            : tocListView({
                book: contents.book,
                nodes: contents.nodes,
                above: [],
                markable: contents.markable,
                touch,
                dispatch,
              })}
    </nav>
  )
  return phone === null ? (
    <>
      {header}
      {body}
      {bookmarks}
    </>
  ) : (
    pageBarsView({
      phone,
      header,
      body: (
        <>
          {body}
          {bookmarks}
        </>
      ),
    })
  )
}

export const TocPanelMemo = memo(TocPanelView, TocPanelPropsEq.equals)

// The pages of each chapter under the first entry of it, in reading order
// (`firstEntries`); none in Scroll mode
interface ChapterPages {
  counts: Record<number, number>
  // The chapter on screen and its page
  page: number
  firsts: Set<TocEntry>
}

// The first entry of each chapter, in the order the contents list them
const firstEntriesOf = (epub: Epub, entries: TocEntry[]): Set<TocEntry> => {
  const seen = new Set<number>()
  const firsts = new Set<TocEntry>()
  const walk = (level: TocEntry[]) =>
    level.forEach((entry) => {
      const chapter = entry.path === null ? -1 : chapterOf(epub, entry.path)
      if (chapter >= 0 && !seen.has(chapter)) {
        seen.add(chapter)
        firsts.add(entry)
      }
      walk(entry.children)
    })
  walk(entries)
  return firsts
}

const tocNodesOf = (
  epub: Epub,
  entries: TocEntry[],
  chapterOnScreen: number,
  read: number[],
  // The path of the entry that holds the place reached, under this level
  lastRead: number[] | null,
  pages: ChapterPages | null,
): TocNode[] =>
  entries.map((entry, index) => {
    const chapter = entry.path === null ? -1 : chapterOf(epub, entry.path)
    const here = lastRead !== null && lastRead[0] === index
    const count =
      pages !== null && pages.firsts.has(entry)
        ? pages.counts[chapter]
        : undefined
    return {
      item: {
        label: entry.label,
        runs: entry.runs,
        path: entry.path,
        fragment: entry.fragment,
        chapter,
        // An entry is current when it is in the chapter on screen
        current: chapter >= 0 && chapter === chapterOnScreen,
        unread: isEntryUnread(epub, read, entry),
        lastRead: here && lastRead.length === 1,
        // A chapter that could not be counted (0) lists none
        pages:
          pages === null || count === undefined || count <= 0
            ? null
            : {
                count,
                current: chapter === chapterOnScreen ? pages.page : null,
              },
      },
      children: tocNodesOf(
        epub,
        entry.children,
        chapterOnScreen,
        read,
        here ? lastRead.slice(1) : null,
        pages,
      ),
    }
  })

// What the Table of contents panel shows of the model: in the layout, or on
// a page of a phone, under its bar (`phoneBar`), where the bars hide while
// the contents scroll
export const tocPanelProps = (
  model: Model,
  handle: DragHandle,
  dispatch: Dispatcher<Msg>,
  phoneBar: PhoneBarProps | null = null,
): TocPanelProps => {
  const book = openBookOf(model)
  // What is kept of the book open, none while its title is still being read
  const kept =
    book === null ? undefined : model.books.find((each) => each.id === book.id)
  // A book the reader has not moved in has no place to mark
  const lastRead = book === null ? null : lastReadEntryOf(book.epub, kept)
  // The pages of Swipe mode, once the chapter on screen is laid out
  const pagination =
    model.reading.mode === 'swipe' ? (book?.pages ?? null) : null
  const pageOf = (id: string, chapter: number, progress: number) => {
    if (pagination === null || book === null) {
      return null
    }
    const count = pagination.counts[chapter]
    return chapter === book.chapter && id in pagination.marks
      ? (pagination.marks[id] ?? null)
      : count === undefined || count <= 0
        ? null
        : pageOfProgress(progress, count)
  }
  return {
    handle,
    // Bookmarks are pages: Scroll mode shows the contents alone
    tab: model.reading.mode === 'swipe' ? model.tocTab : 'contents',
    pages: model.reading.mode === 'swipe',
    contents:
      book === null
        ? null
        : {
            book: book.id,
            nodes: tocNodesOf(
              book.epub,
              book.epub.toc,
              book.chapter,
              kept?.read ?? [],
              lastRead,
              pagination === null
                ? null
                : {
                    counts: pagination.counts,
                    page: pagination.page,
                    firsts: firstEntriesOf(book.epub, book.epub.toc),
                  },
            ),
            markable: kept !== undefined,
            canMarkRead: kept !== undefined && unreadCount(kept) !== 0,
            canMarkUnread: kept !== undefined && kept.read.length > 0,
            scroll: kept?.contentsScroll.progress ?? 0,
            target: contentsTargetOf(book.epub, book.chapter, lastRead),
            jump:
              model.contentsJump?.book === book.id
                ? model.contentsJump.seq
                : null,
            bookmarks: shownBookmarks(kept?.bookmarks ?? NO_BOOKMARKS).map(
              ({ id, bookmark }) => ({
                id,
                title: bookmark.name ?? bookmark.words,
                named: bookmark.name !== null,
                entry:
                  entryLabelOf(book.epub, bookmark.chapter) ??
                  `Chapter ${bookmark.chapter + 1}`,
                page: pageOf(id, bookmark.chapter, bookmark.progress),
                current:
                  pagination !== null &&
                  bookmark.chapter === book.chapter &&
                  pagination.marks[id] === pagination.page,
              }),
            ),
          },
    download: screenOf(model.layout).phone ? shownDownloadOf(model) : null,
    fontSize: model.reading.fontSize,
    font: model.reading.font,
    touch: model.touch,
    phone:
      phoneBar === null ? null : { bar: phoneBar, bars: model.bars.toc.phase },
    dispatch,
  }
}
