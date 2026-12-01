/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways, NullableEq } from '@rinn7e/tea-cup-prelude'
import clsx from 'clsx'
import * as A from 'fp-ts/Array'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { memo } from 'react'
import { type DragHandle, DragHandleEq } from 'reader-ui/layout/view'
import { SCROLLBAR } from 'reader-ui/style'
import {
  UNREAD_TITLE,
  markIconView,
  markLabel,
  unreadDotView,
} from 'reader-ui/unread'
import { type Dispatcher } from 'tea-cup-fp'

import {
  type Epub,
  type LabelRun,
  LabelRunEq,
  type TocEntry,
  chapterOf,
} from '../epub/epub'
import { isEntryUnread, unreadCount } from '../library'
import { ICON_BUTTON, PANEL_HEADER, TOC_ROW, emptyView } from '../style'
import { type Model, type Msg, openBookOf } from '../type'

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
}

export const TocItemEq: EqClass.Eq<TocItem> = EqClass.struct<TocItem>({
  label: S.Eq,
  runs: A.getEq(LabelRunEq),
  path: NullableEq(S.Eq),
  fragment: NullableEq(S.Eq),
  chapter: N.Eq,
  current: B.Eq,
  unread: B.Eq,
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
  item: TocItem
  // Its place within its level, as the contents page of a book numbers it
  index: number
  depth: number
  // What was read from the book is kept, so its chapters can be marked
  markable: boolean
  dispatch: Dispatcher<Msg>
}

export const TocRowPropsEq: EqClass.Eq<TocRowProps> =
  EqClass.struct<TocRowProps>({
    item: TocItemEq,
    index: N.Eq,
    depth: N.Eq,
    markable: B.Eq,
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
// the same on a heading (0.75em) as on an entry (0.875em)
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
  item: { label, runs, path, fragment, chapter, current, unread },
  index,
  depth,
  markable,
  dispatch,
}: TocRowProps) => {
  const indent = { paddingLeft: `${0.5 + depth * 1.25}rem` }
  const number = (
    <span className='text-theme-text-muted min-w-[1.5em] shrink-0 text-right tabular-nums'>
      {index + 1}.
    </span>
  )
  return (
    <div className='group relative'>
      {path === null ? (
        // A heading that only groups the entries under it
        <span
          style={indent}
          className='text-theme-text-muted flex items-baseline gap-2 px-2 pt-2 pb-1 text-[0.75em] font-semibold'
        >
          {tocDotView(unread, `${(0.5 * 0.875) / 0.75}em`)}
          {number}
          {tocLabelView(runs)}
        </span>
      ) : (
        <button
          type='button'
          aria-current={current ? 'location' : undefined}
          onClick={() =>
            dispatch({ _tag: 'GoTo', path, fragment, via: 'contents' })
          }
          style={indent}
          // The number on the first line of a long title
          className={clsx(
            TOC_ROW,
            chapter >= 0 && 'pr-[2.5em]',
            current && 'bg-theme-hover',
            // One weight: not read wins over the chapter on screen
            unread ? UNREAD_TITLE : current && 'font-medium',
          )}
        >
          {tocDotView(unread, '0.5em')}
          {number}
          {tocLabelView(runs)}
        </button>
      )}
      {chapter >= 0 && markable && (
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
          className='text-theme-text-muted hover:text-theme-text-main hover:bg-theme-bg absolute top-[0.2em] right-1 flex h-[1.75em] w-[1.75em] items-center justify-center rounded-md opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100'
        >
          {markIconView(!unread)}
        </button>
      )}
    </div>
  )
}

export const TocRowMemo = memo(TocRowView, TocRowPropsEq.equals)

const tocListView = ({
  nodes,
  depth,
  markable,
  dispatch,
}: {
  nodes: TocNode[]
  depth: number
  markable: boolean
  dispatch: Dispatcher<Msg>
}): React.ReactNode => (
  <ul className='flex flex-col gap-0.5'>
    {nodes.map(({ item, children }, index) => (
      <li key={`${item.path ?? 'heading'}#${item.fragment ?? ''}-${index}`}>
        <TocRowMemo
          item={item}
          index={index}
          depth={depth}
          markable={markable}
          dispatch={dispatch}
        />
        {children.length > 0 &&
          tocListView({
            nodes: children,
            depth: depth + 1,
            markable,
            dispatch,
          })}
      </li>
    ))}
  </ul>
)

// The contents of the book open
export interface TocContents {
  nodes: TocNode[]
  // What was read from the book is kept: none while its title is still
  // being read (a book the URL opened), and nothing to mark then
  markable: boolean
  // A chapter counted is not read, and one is read
  canMarkRead: boolean
  canMarkUnread: boolean
}

export const TocContentsEq: EqClass.Eq<TocContents> =
  EqClass.struct<TocContents>({
    nodes: A.getEq(TocNodeEq),
    markable: B.Eq,
    canMarkRead: B.Eq,
    canMarkUnread: B.Eq,
  })

export interface TocPanelProps {
  handle: DragHandle
  // None with no book open
  contents: TocContents | null
  // In the font of the book and sized from its text size, as the reading
  // settings say
  fontSize: number
  serif: boolean
  dispatch: Dispatcher<Msg>
}

export const TocPanelPropsEq: EqClass.Eq<TocPanelProps> =
  EqClass.struct<TocPanelProps>({
    handle: DragHandleEq,
    contents: NullableEq(TocContentsEq),
    fontSize: N.Eq,
    serif: B.Eq,
    dispatch: EqAlways,
  })

const TocPanelView = ({
  handle,
  contents,
  fontSize,
  serif,
  dispatch,
}: TocPanelProps) => (
  <>
    <header {...handle} className={PANEL_HEADER}>
      <h2 className='flex-1 text-sm font-semibold'>Table of contents</h2>
      {contents !== null && (
        <>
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
    <nav
      aria-label='Table of contents'
      style={{ fontSize: `${fontSize}px` }}
      className={clsx(
        'reading-font flex min-h-0 flex-1 flex-col p-2',
        serif && 'reading-serif',
        SCROLLBAR,
      )}
    >
      {contents === null
        ? emptyView('The table of contents of the book open shows here.')
        : contents.nodes.length === 0
          ? emptyView('This book has no table of contents.')
          : tocListView({
              nodes: contents.nodes,
              depth: 0,
              markable: contents.markable,
              dispatch,
            })}
    </nav>
  </>
)

export const TocPanelMemo = memo(TocPanelView, TocPanelPropsEq.equals)

const tocNodesOf = (
  epub: Epub,
  entries: TocEntry[],
  chapterOnScreen: number,
  read: number[],
): TocNode[] =>
  entries.map((entry) => {
    const chapter = entry.path === null ? -1 : chapterOf(epub, entry.path)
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
      },
      children: tocNodesOf(epub, entry.children, chapterOnScreen, read),
    }
  })

// What the Table of contents panel shows of the model
export const tocPanelProps = (
  model: Model,
  handle: DragHandle,
  dispatch: Dispatcher<Msg>,
): TocPanelProps => {
  const book = openBookOf(model)
  // What is kept of the book open, none while its title is still being read
  const kept =
    book === null ? undefined : model.books.find((each) => each.id === book.id)
  return {
    handle,
    contents:
      book === null
        ? null
        : {
            nodes: tocNodesOf(
              book.epub,
              book.epub.toc,
              book.chapter,
              kept?.read ?? [],
            ),
            markable: kept !== undefined,
            canMarkRead: kept !== undefined && unreadCount(kept) !== 0,
            canMarkUnread: kept !== undefined && kept.read.length > 0,
          },
    fontSize: model.reading.fontSize,
    serif: model.reading.font === 'serif',
    dispatch,
  }
}
