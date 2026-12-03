/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as Drawer from '@rinn7e/tea-cup-drawer'
import { DEFAULT_PROFILE } from 'reader-ui/profile/profile'
import { READING_DEFAULTS } from 'reader-ui/reading/reading'
import {
  checkPropsEq,
  checkVariantsDiffer,
} from 'reader-ui/test/check-props-eq'
import { DEFAULT_THEME } from 'reader-ui/theme/theme'
import { describe, it } from 'vitest'

import {
  type ActionsDrawerProps,
  ActionsDrawerPropsEq,
  type RowActions,
  RowActionsEq,
  initActions,
} from '../src/renderer/actions'
import { type PagePhone, PagePhoneEq } from '../src/renderer/bars'
import { type ChapterProps, ChapterPropsEq } from '../src/renderer/chapter'
import {
  type DialogProps,
  DialogPropsEq,
  type DialogShown,
  DialogShownEq,
  type DriveShown,
  DriveShownEq,
  type FolderRow,
  FolderRowEq,
} from '../src/renderer/dialog'
import { type LabelRun, LabelRunEq } from '../src/renderer/epub/epub'
import { type BookGroup, getBookGroupEq } from '../src/renderer/group'
import {
  type PageCounterProps,
  PageCounterPropsEq,
  type PagedChapterProps,
  PagedChapterPropsEq,
} from '../src/renderer/paged'
import { type Pagination, PaginationEq } from '../src/renderer/pages'
import {
  type BookPlace,
  BookPlaceEq,
  type BookRead,
  BookReadEq,
  type BookRow,
  BookRowEq,
  type BookRowProps,
  BookRowPropsEq,
  type BooksPanelProps,
  BooksPanelPropsEq,
} from '../src/renderer/panel/books'
import {
  type ReaderBook,
  ReaderBookEq,
  type ReaderChapter,
  ReaderChapterEq,
  type ReaderDownload,
  ReaderDownloadEq,
  type ReaderPanelProps,
  ReaderPanelPropsEq,
  ReaderPhoneEq,
  type ReaderShown,
  ReaderShownEq,
} from '../src/renderer/panel/reader'
import {
  type BookmarkItem,
  BookmarkItemEq,
  type BookmarkRowProps,
  BookmarkRowPropsEq,
  type TocContents,
  TocContentsEq,
  type TocItem,
  TocItemEq,
  type TocNode,
  TocNodeEq,
  type TocPanelProps,
  TocPanelPropsEq,
  type TocRowProps,
  TocRowPropsEq,
} from '../src/renderer/panel/toc'
import { type Found, type FoundAt, FoundAtEq } from '../src/renderer/search'
import { type EbookBackup } from '../src/renderer/sync/backup'
import { EMPTY_SNAPSHOT } from '../src/renderer/sync/snapshot'
import {
  type ChapterContent,
  ChapterContentEq,
  type Dialog,
  DialogEq,
  type Msg,
  type Target,
  TargetEq,
} from '../src/renderer/type'
import { type DriveStatus, DriveStatusEq } from '../src/shared/api'

const COMPUTER_READING = READING_DEFAULTS.computer

// Each table names a change for every field of the props of a memoized
// view (`checkPropsEq`), and of what they hold: a field its `Eq` leaves out
// fails here

type Shown<T extends DialogShown['_tag']> = Extract<DialogShown, { _tag: T }>

const dispatch = () => undefined

// The bar of a page of a phone and the phase of its bars
const phone: PagePhone = {
  bar: {
    page: 'content',
    title: 'Reader',
    back: true,
    searchOpen: false,
    settings: {
      profile: DEFAULT_PROFILE,
      appName: 'App',
      title: 'Settings',
      open: false,
    },
    onPage: true,
    dispatch,
  },
  bars: 'Shown',
}
const handle = { draggable: true, title: 'Drag to move this panel' }
const otherHandles = [{ draggable: false }]

const read: BookRead = {
  title: 'A',
  author: 'Someone',
  unread: 3,
  bookmarks: 0,
}
const row: BookRow = {
  id: 'a',
  fileName: 'a.epub',
  place: { _tag: 'Local' },
  read,
  error: null,
  current: false,
  movable: true,
  download: null,
  lastRead: false,
}

const group: BookGroup<BookRow> = {
  id: '/Books',
  name: 'Books',
  kind: 'folder',
  books: [row],
  groups: [
    {
      id: '/Books/Old',
      name: 'Old',
      kind: 'folder',
      books: [],
      groups: [],
    },
  ],
}
const BookGroupEq = getBookGroupEq(BookRowEq)

const run: LabelRun = { text: 'One', bold: false, italic: false }
const item: TocItem = {
  label: 'One',
  runs: [run],
  path: 'c1.xhtml',
  fragment: null,
  chapter: 0,
  current: true,
  unread: false,
  lastRead: false,
  added: false,
}
const node: TocNode = { item, children: [] }
const contents: TocContents = {
  book: 'a',
  nodes: [node],
  markable: true,
  canMarkRead: true,
  canMarkUnread: false,
  scroll: 0,
  target: [0],
  jump: null,
  bookmarks: [],
}
const bookmarkItem: BookmarkItem = {
  id: 'b1',
  title: 'It was a dark and stormy night',
  named: false,
  entry: 'One',
  page: 2,
  current: false,
}

const content: ChapterContent = {
  html: '<p>One.</p>',
  base: 'https://book.invalid/c1.xhtml',
}
const TOP: Target = { _tag: 'Top' }
const chapter: ReaderChapter = {
  content,
  moveTarget: TOP,
  moveSeq: 1,
  bookmarks: [],
  chapter: 0,
  chapters: 3,
  previous: null,
  next: 'Two',
  pages: null,
}
const book: ReaderBook = {
  title: 'A',
  author: null,
  copied: false,
  url: null,
  shareCopied: false,
  bookmark: 'Absent',
}

const status: DriveStatus = {
  available: true,
  connected: true,
  canImport: false,
  error: null,
}
const drive: DriveShown = {
  status,
  connected: true,
  email: null,
  count: 1,
  imported: 0,
  addTo: false,
  keyOn: false,
  busy: false,
}
const folder: FolderRow = { folder: '/Books', count: 2, addTo: true }
const settings: Shown<'Settings'> = {
  _tag: 'Settings',
  tab: 'profile',
  profile: DEFAULT_PROFILE,
  sync: {
    _tag: 'Off',
    joinKey: '',
    joinError: null,
    confirmReplace: false,
    leaving: { _tag: 'None' },
  },
  theme: DEFAULT_THEME,
  workerVersion: { _tag: 'Loading' },
  systemDark: false,
  folders: [folder],
  drive,
  web: { count: 0, dead: 0, browser: null },
  devices: null,
}

describe('the Eq of the props of each memoized view', () => {
  it('the Books panel and its rows', () => {
    checkPropsEq(BookReadEq, read, {
      title: ['B'],
      author: [null, 'Another'],
      unread: [0],
      bookmarks: [1],
    })
    checkPropsEq(BookRowEq, row, {
      id: ['b'],
      fileName: ['b.epub'],
      place: [
        { _tag: 'Drive', cached: true, size: null },
        { _tag: 'Drive', cached: false, size: null },
      ],
      read: [null, { ...read, unread: 2 }, { ...read, bookmarks: 3 }],
      error: ['Locked'],
      current: [true],
      movable: [false],
      download: [
        { _tag: 'Downloading', received: 0, total: 10 },
        { _tag: 'Failed', error: 'Lost' },
      ],
      lastRead: [true],
    })
    const inDrive: BookPlace = { _tag: 'Drive', cached: false, size: 1 }
    const onTheWeb: BookPlace = {
      _tag: 'Web',
      cached: false,
      size: 1,
      url: 'https://example.org/a.epub',
      dead: false,
      copied: null,
    }
    checkVariantsDiffer(BookPlaceEq, [
      { _tag: 'Local' },
      { _tag: 'InApp' },
      inDrive,
      onTheWeb,
    ])
    checkPropsEq(BookPlaceEq, inDrive, {
      _tag: [],
      cached: [true],
      size: [null, 2],
    })
    checkPropsEq<Extract<BookPlace, { _tag: 'Web' }>>(BookPlaceEq, onTheWeb, {
      _tag: [],
      cached: [true],
      size: [null, 2],
      url: ['https://example.org/b.epub'],
      dead: [true],
      copied: ['ShareLink', 'Link'],
    })
    checkPropsEq<BookRowProps>(
      BookRowPropsEq,
      { row, touch: false, dispatch },
      { row: [{ ...row, current: true }], touch: [true] },
    )
    checkPropsEq(BookGroupEq, group, {
      id: ['/More'],
      name: ['More'],
      kind: ['drive'],
      books: [[], [{ ...row, read: null }]],
      groups: [[], [{ ...group, groups: [{ ...group, name: 'Deeper' }] }]],
    })
    checkPropsEq<BooksPanelProps>(
      BooksPanelPropsEq,
      {
        handle,
        groups: [group],
        closedGroups: [],
        adding: false,
        driveTakesBooks: false,
        canImport: false,
        driveBusy: false,
        touch: false,
        phone: null,
        dispatch,
      },
      {
        handle: otherHandles,
        groups: [null, [], [group, { ...group, id: '/More' }]],
        closedGroups: [['/Books']],
        adding: [true],
        driveTakesBooks: [true],
        canImport: [true],
        driveBusy: [true],
        touch: [true],
        phone: [phone],
      },
    )
  })

  it('the Table of contents panel and its rows', () => {
    checkPropsEq(LabelRunEq, run, {
      text: ['Two'],
      bold: [true],
      italic: [true],
    })
    checkPropsEq(TocItemEq, item, {
      label: ['Two'],
      runs: [[], [run, run], [{ ...run, italic: true }]],
      path: [null, 'c2.xhtml'],
      fragment: ['part'],
      chapter: [-1, 1],
      current: [false],
      unread: [true],
      lastRead: [true],
      added: [true],
    })
    checkPropsEq(TocNodeEq, node, {
      item: [{ ...item, unread: true }],
      children: [[node], [{ item, children: [node] }]],
    })
    checkPropsEq<TocRowProps>(
      TocRowPropsEq,
      {
        book: 'a',
        item,
        index: 0,
        depth: 0,
        markable: true,
        touch: false,
        dispatch,
      },
      {
        book: ['b'],
        item: [{ ...item, current: false }],
        index: [1],
        depth: [1],
        markable: [false],
        touch: [true],
      },
    )
    checkPropsEq(TocContentsEq, contents, {
      book: ['b'],
      nodes: [
        [],
        [node, node],
        [
          {
            item,
            children: [{ item: { ...item, unread: true }, children: [] }],
          },
        ],
      ],
      markable: [false],
      canMarkRead: [false],
      canMarkUnread: [true],
      scroll: [0.5],
      target: [null, [1], [0, 0]],
      jump: [1],
      bookmarks: [[bookmarkItem], [bookmarkItem, bookmarkItem]],
    })
    checkPropsEq(BookmarkItemEq, bookmarkItem, {
      id: ['b2'],
      title: ['The storm'],
      named: [true],
      entry: ['Chapter 3'],
      page: [null, 3],
      current: [true],
    })
    checkPropsEq<BookmarkRowProps>(
      BookmarkRowPropsEq,
      { book: 'a', item: bookmarkItem, touch: false, dispatch },
      {
        book: ['b'],
        item: [{ ...bookmarkItem, current: true }],
        touch: [true],
      },
    )
    checkPropsEq<TocPanelProps>(
      TocPanelPropsEq,
      {
        handle,
        tab: 'contents',
        pages: true,
        contents,
        download: null,
        fontSize: 16,
        font: 'iowan',
        touch: false,
        phone: null,
        dispatch,
      },
      {
        handle: otherHandles,
        tab: ['bookmarks'],
        pages: [false],
        contents: [null, { ...contents, canMarkRead: false }],
        download: [
          {
            id: 'drive:a',
            title: 'A',
            from: 'drive',
            download: { _tag: 'Downloading', received: 1, total: 10 },
          },
        ],
        fontSize: [18],
        font: ['sans', 'palatino'],
        touch: [true],
        phone: [phone],
      },
    )
  })

  it('the drawer of the actions of a row', () => {
    const bookActions: Extract<RowActions, { _tag: 'Book' }> = {
      _tag: 'Book',
      id: 'a',
      title: 'A',
      inDrive: false,
      movable: true,
      url: null,
      note: null,
    }
    const entryActions: Extract<RowActions, { _tag: 'Entry' }> = {
      _tag: 'Entry',
      book: 'a',
      chapter: 0,
      label: 'One',
      read: false,
    }
    const bookmarkActions: Extract<RowActions, { _tag: 'Bookmark' }> = {
      _tag: 'Bookmark',
      book: 'a',
      id: 'b1',
      title: 'The storm',
    }
    checkVariantsDiffer(RowActionsEq, [
      bookActions,
      entryActions,
      bookmarkActions,
    ])
    checkPropsEq(RowActionsEq, bookmarkActions, {
      _tag: [],
      book: ['b'],
      id: ['b2'],
      title: ['The flood'],
    })
    checkPropsEq(RowActionsEq, bookActions, {
      _tag: [],
      id: ['b'],
      title: ['B'],
      inDrive: [true],
      movable: [false],
      url: ['https://example.org/a.epub'],
      note: ['The link no longer gives the book'],
    })
    checkPropsEq(RowActionsEq, entryActions, {
      _tag: [],
      book: ['b'],
      chapter: [1],
      label: ['Two'],
      read: [true],
    })
    const closed = initActions()
    const [open] = Drawer.update<RowActions, Msg>(
      { _tag: 'Open', internal: bookActions },
      closed,
    )
    checkPropsEq<ActionsDrawerProps>(
      ActionsDrawerPropsEq,
      { model: open, dispatch },
      {
        model: [
          closed,
          Drawer.update<RowActions, Msg>(
            { _tag: 'Open', internal: entryActions },
            closed,
          )[0],
        ],
      },
    )
  })

  it('the Reader panel and its chapter', () => {
    checkPropsEq(ChapterContentEq, content, {
      html: ['<p>Two.</p>'],
      base: ['https://book.invalid/c2.xhtml'],
    })
    checkVariantsDiffer(TargetEq, [
      { _tag: 'Top' },
      { _tag: 'Progress', progress: 0.5 },
      { _tag: 'Progress', progress: 0.6 },
      { _tag: 'Fragment', id: 'a' },
      { _tag: 'Fragment', id: 'b' },
      { _tag: 'Match', words: ['a'] },
      { _tag: 'Match', words: ['a', 'b'] },
      { _tag: 'Text', progress: 0.5, words: 'a b' },
      { _tag: 'Text', progress: 0.6, words: 'a b' },
      { _tag: 'Text', progress: 0.5, words: 'a c' },
    ])
    checkPropsEq(ReaderBookEq, book, {
      title: ['B'],
      author: ['Someone'],
      copied: [true],
      url: ['https://e.org/a.epub'],
      shareCopied: [true],
      bookmark: ['Present', 'Unavailable'],
    })
    const bookPage = { page: 12, count: 40, left: 2 }
    const pages = {
      page: 0,
      count: 3,
      bookPage: null,
      bookmarks: [],
      marked: false,
      neighbours: [],
    }
    const neighbour = { chapter: 1, content }
    const bookmarked = { id: 'b1', words: 'It was', progress: 0.5 }
    checkPropsEq(ReaderChapterEq, chapter, {
      content: [{ ...content, html: '<p>Two.</p>' }],
      moveTarget: [{ _tag: 'Fragment', id: 'note' }],
      moveSeq: [2],
      chapter: [1],
      chapters: [4],
      previous: ['One'],
      next: [null, 'Three'],
      bookmarks: [[bookmarked], [{ ...bookmarked, progress: 0.6 }]],
      pages: [
        pages,
        { ...pages, page: 1 },
        { ...pages, count: null },
        { ...pages, count: 4 },
        { ...pages, bookPage },
        { ...pages, bookPage: { ...bookPage, page: 13 } },
        { ...pages, bookPage: { ...bookPage, count: 41 } },
        { ...pages, bookPage: { ...bookPage, left: 1 } },
        { ...pages, bookmarks: [bookmarked] },
        { ...pages, marked: true },
        { ...pages, neighbours: [neighbour] },
        { ...pages, neighbours: [{ ...neighbour, chapter: 2 }] },
        {
          ...pages,
          neighbours: [
            { ...neighbour, content: { ...content, html: '<p>Two.</p>' } },
          ],
        },
      ],
    })
    const open: Extract<ReaderShown, { _tag: 'Book' }> = {
      _tag: 'Book',
      id: 'a',
      book,
      chapter,
      failed: null,
      counter: null,
    }
    const counter = {
      chapter: 2,
      layout: '[1]',
      box: { width: 300, height: 500 },
      content,
    }
    checkPropsEq<Extract<ReaderShown, { _tag: 'Book' }>>(ReaderShownEq, open, {
      _tag: [],
      id: ['b'],
      book: [{ ...book, copied: true }],
      chapter: [null, { ...chapter, moveSeq: 2 }],
      failed: ['The book has no file c1.xhtml'],
      counter: [
        counter,
        { ...counter, chapter: 3 },
        { ...counter, layout: '[2]' },
        { ...counter, box: { width: 301, height: 500 } },
        { ...counter, box: { width: 300, height: 501 } },
        { ...counter, content: { ...content, html: '<p>Two.</p>' } },
      ],
    })
    checkPropsEq<PageCounterProps>(
      PageCounterPropsEq,
      {
        book: 'a',
        chapter: 2,
        layout: '[1]',
        box: { width: 300, height: 500 },
        content,
        reading: READING_DEFAULTS.computer,
        focused: false,
        title: 'A',
        author: null,
        dispatch,
      },
      {
        book: ['b'],
        chapter: [3],
        layout: ['[2]'],
        box: [
          { width: 301, height: 500 },
          { width: 300, height: 501 },
        ],
        content: [{ ...content, html: '<p>Two.</p>' }],
        reading: [{ ...READING_DEFAULTS.computer, font: 'sans' }],
        focused: [true],
        title: ['B'],
        author: ['Someone'],
      },
    )
    checkPropsEq<PagedChapterProps>(
      PagedChapterPropsEq,
      {
        book: 'a',
        content,
        moveTarget: TOP,
        moveSeq: 1,
        reading: READING_DEFAULTS.computer,
        focused: false,
        title: 'A',
        author: null,
        chapter: 0,
        page: 0,
        count: 3,
        bookPage: null,
        bookmarks: [],
        marked: false,
        backEdge: 0,
        controls: null,
        neighbours: [],
        dispatch,
      },
      {
        book: ['b'],
        content: [{ ...content, html: '<p>Two.</p>' }],
        moveTarget: [{ _tag: 'Progress', progress: 0.5 }],
        moveSeq: [2],
        reading: [{ ...READING_DEFAULTS.computer, fontSize: 24 }],
        focused: [true],
        title: ['B'],
        author: ['Someone'],
        chapter: [1],
        page: [1],
        count: [null, 4],
        bookPage: [
          bookPage,
          { ...bookPage, page: 13 },
          { ...bookPage, count: 41 },
          { ...bookPage, left: 1 },
        ],
        bookmarks: [
          [bookmarked],
          [{ ...bookmarked, id: 'b2' }],
          [{ ...bookmarked, words: 'It is' }],
          [{ ...bookmarked, progress: 0.6 }],
        ],
        marked: [true],
        backEdge: [30],
        controls: [
          { settings: 'Closed', bars: 'Shown' },
          { settings: 'Open', bars: 'Shown' },
          { settings: 'Closed', bars: 'Hidden' },
        ],
        neighbours: [
          [{ chapter: 1, content }],
          [{ chapter: 2, content }],
          [{ chapter: 1, content: { ...content, html: '<p>Two.</p>' } }],
        ],
      },
    )
    const pagination: Pagination = { count: 3, page: 0, marks: {} }
    checkPropsEq(PaginationEq, pagination, {
      count: [4],
      page: [1],
      marks: [{ b1: 0 }],
    })
    const downloading: ReaderDownload = {
      id: 'drive:a',
      title: 'A',
      from: 'drive',
      download: { _tag: 'Downloading', received: 1, total: 10 },
    }
    checkPropsEq(ReaderDownloadEq, downloading, {
      id: ['drive:b'],
      title: ['B'],
      from: ['web'],
      download: [
        { _tag: 'Downloading', received: 2, total: 10 },
        { _tag: 'Downloading', received: 1, total: null },
        { _tag: 'Failed', error: 'Lost' },
      ],
    })
    checkVariantsDiffer(ReaderShownEq, [
      { _tag: 'None' },
      { _tag: 'Opening', download: null },
      { _tag: 'Opening', download: downloading },
      open,
    ])
    checkPropsEq<PagePhone>(PagePhoneEq, phone, {
      bar: [{ ...phone.bar, searchOpen: true }],
      bars: ['Hiding', 'Hidden', 'Showing'],
    })
    checkPropsEq<ReaderPanelProps>(
      ReaderPanelPropsEq,
      {
        handle,
        shown: open,
        reading: COMPUTER_READING,
        readingShown: 'closed',
        focused: false,
        phone: null,
        dispatch,
      },
      {
        handle: otherHandles,
        shown: [{ _tag: 'None' }, { ...open, chapter: null }],
        reading: [{ ...COMPUTER_READING, fontSize: 24 }],
        readingShown: ['card', 'page'],
        focused: [true],
        phone: [
          { _tag: 'Bars', page: phone },
          { _tag: 'Pages', title: 'Reader', bars: 'Shown' },
        ],
      },
    )
    checkVariantsDiffer(ReaderPhoneEq, [
      { _tag: 'Bars', page: phone },
      { _tag: 'Bars', page: { ...phone, bars: 'Hidden' } },
      { _tag: 'Pages', title: 'Reader', bars: 'Shown' },
      { _tag: 'Pages', title: 'Book', bars: 'Shown' },
      { _tag: 'Pages', title: 'Reader', bars: 'Hidden' },
    ])
    // The chapter as a scroll, Scroll mode: the pages are the other view's
    const { pages: _pages, ...scrolled } = chapter
    checkPropsEq<ChapterProps>(
      ChapterPropsEq,
      {
        ...scrolled,
        book: 'a',
        reading: COMPUTER_READING,
        focused: false,
        title: 'A',
        author: null,
        dispatch,
      },
      {
        content: [{ ...content, base: 'https://book.invalid/c2.xhtml' }],
        moveTarget: [{ _tag: 'Progress', progress: 0.5 }],
        moveSeq: [2],
        reading: [{ ...COMPUTER_READING, sentenceLines: true }],
        focused: [true],
        title: ['B'],
        author: ['Someone'],
        chapter: [2],
        chapters: [1],
        previous: ['One'],
        next: [null, 'Three'],
        book: ['b'],
        bookmarks: [[bookmarked], [{ ...bookmarked, words: 'It is' }]],
      },
    )
  })

  it('the open dialog', () => {
    checkPropsEq(DriveStatusEq, status, {
      available: [false],
      connected: [false],
      canImport: [true],
      error: ['Offline'],
    })
    checkPropsEq(DriveShownEq, drive, {
      status: [null, { ...status, error: 'Offline' }],
      connected: [false],
      email: ['reader@example.com'],
      count: [2],
      imported: [3],
      addTo: [true],
      keyOn: [true],
      busy: [true],
    })
    checkPropsEq(FolderRowEq, folder, {
      folder: ['/Other'],
      count: [3],
      addTo: [false],
    })
    checkPropsEq<Shown<'Settings'>>(DialogShownEq, settings, {
      _tag: [],
      tab: ['library', 'customize'],
      // None without a sync account
      profile: [{ ...DEFAULT_PROFILE, name: 'Work' }, null],
      sync: [
        {
          _tag: 'Off',
          joinKey: 'acid',
          joinError: null,
          confirmReplace: false,
          leaving: { _tag: 'None' },
        },
      ],
      theme: [
        { ...DEFAULT_THEME, fontSize: 18 },
        { ...DEFAULT_THEME, darkerText: true },
        { ...DEFAULT_THEME, addMissingChapters: false },
      ],
      workerVersion: [{ _tag: 'Unknown' }],
      systemDark: [true],
      folders: [[], [{ ...folder, count: 1 }]],
      drive: [{ ...drive, busy: true }],
      web: [
        { count: 1, dead: 0, browser: null },
        { count: 0, dead: 1, browser: null },
        { count: 0, dead: 0, browser: { persisted: false } },
      ],
      devices: [
        {
          devices: [{ id: 'mac', name: 'Mac', kind: 'computer', here: true }],
          own: [],
        },
        { devices: [], own: ['reading.font'] },
        {
          devices: [{ id: 'mac', name: 'Mac', kind: 'phone', here: true }],
          own: [],
        },
      ],
    })
    const remove: Shown<'RemoveBook'> = {
      _tag: 'RemoveBook',
      id: 'a',
      title: 'A',
      inAppleBooks: false,
      inDrive: false,
      imported: false,
      inWeb: false,
    }
    checkPropsEq<Shown<'RemoveBook'>>(DialogShownEq, remove, {
      _tag: [],
      id: ['b'],
      title: [null, 'B'],
      inAppleBooks: [true],
      inDrive: [true],
      imported: [true],
      inWeb: [true],
    })
    const move: Shown<'MoveToDrive'> = {
      _tag: 'MoveToDrive',
      id: 'a',
      title: 'A',
      inAppleBooks: false,
    }
    checkPropsEq<Shown<'MoveToDrive'>>(DialogShownEq, move, {
      _tag: [],
      id: ['b'],
      title: [null],
      inAppleBooks: [true],
    })
    // The same book in another dialog is another dialog
    const big: Shown<'BigDownload'> = {
      _tag: 'BigDownload',
      id: 'drive:a',
      at: null,
      title: 'A',
      size: 329_000_000,
      fromWeb: false,
    }
    checkPropsEq<Shown<'BigDownload'>>(DialogShownEq, big, {
      _tag: [],
      id: ['drive:b'],
      at: [{ chapter: 2, target: { _tag: 'Top' } }],
      title: [null, 'B'],
      size: [null, 1],
      fromWeb: [true],
    })
    const REQUEST = { words: ['perfect'], scope: null, field: 'both' as const }
    const searchModel: Extract<Dialog, { _tag: 'Search' }>['search'] = {
      query: 'perfect',
      scope: null,
      field: 'both',
      seq: 1,
      run: {
        _tag: 'Done',
        request: REQUEST,
        hits: [
          {
            key: 'a#1',
            title: [{ text: 'One', marked: false }],
            where: 'A',
            excerpt: [{ text: 'perfect', marked: true }],
            target: { id: 'a', at: { _tag: 'Text', chapter: 1 } },
          },
        ],
        total: 1,
        skipped: 0,
      },
    }
    const search: Shown<'Search'> = {
      _tag: 'Search',
      search: searchModel,
      sources: [{ id: 'a', name: 'A' }],
    }
    const hit = (target: Found) => ({
      ...searchModel,
      run: {
        _tag: 'Done' as const,
        request: REQUEST,
        hits: [{ key: 'a#1', title: [], where: 'A', excerpt: null, target }],
        total: 1,
        skipped: 0,
      },
    })
    checkPropsEq<Shown<'Search'>>(DialogShownEq, search, {
      _tag: [],
      search: [
        { ...searchModel, query: 'other' },
        { ...searchModel, scope: 'a' },
        { ...searchModel, field: 'content' },
        { ...searchModel, seq: 2 },
        { ...searchModel, run: { _tag: 'Idle' } },
        {
          ...searchModel,
          run: { _tag: 'Waiting', request: REQUEST, hits: [] },
        },
        hit({ id: 'b', at: { _tag: 'Text', chapter: 1 } }),
        hit({ id: 'a', at: { _tag: 'Entry', chapter: 1, fragment: 'x' } }),
        hit({ id: 'a', at: { _tag: 'Left' } }),
      ],
      sources: [[], [{ id: 'a', name: 'B' }]],
    })
    // Where a result opens, each field of each kind
    checkVariantsDiffer<FoundAt>(FoundAtEq, [
      { _tag: 'Left' },
      { _tag: 'Entry', chapter: 1, fragment: null },
      { _tag: 'Text', chapter: 1 },
    ])
    checkPropsEq<Extract<FoundAt, { _tag: 'Entry' }>>(
      FoundAtEq,
      { _tag: 'Entry', chapter: 1, fragment: null },
      { _tag: [], chapter: [2], fragment: ['x'] },
    )
    checkPropsEq<Extract<FoundAt, { _tag: 'Text' }>>(
      FoundAtEq,
      { _tag: 'Text', chapter: 1 },
      { _tag: [], chapter: [2] },
    )
    const importBackup: Shown<'ImportBackup'> = {
      _tag: 'ImportBackup',
      exportedAt: 5,
      summary: ['2 books'],
      confirm: false,
      synced: false,
    }
    checkPropsEq<Shown<'ImportBackup'>>(DialogShownEq, importBackup, {
      _tag: [],
      exportedAt: [6],
      summary: [['3 books'], []],
      confirm: [true],
      synced: [true],
    })
    const rename: Shown<'RenameBookmark'> = {
      _tag: 'RenameBookmark',
      name: '',
      words: 'It was a dark and stormy night',
    }
    checkPropsEq<Shown<'RenameBookmark'>>(DialogShownEq, rename, {
      _tag: [],
      name: ['The storm'],
      words: ['The flood came'],
    })
    const fromUrl: Shown<'AddFromUrl'> = {
      _tag: 'AddFromUrl',
      url: 'https://example.org/a.epub',
      adding: { _tag: 'Typing' },
    }
    checkPropsEq<Shown<'AddFromUrl'>>(DialogShownEq, fromUrl, {
      _tag: [],
      url: ['https://example.org/b.epub'],
      adding: [
        { _tag: 'Adding', url: 'https://example.org/a.epub' },
        { _tag: 'Failed', error: 'Not an EPUB book' },
      ],
    })
    checkPropsEq<Shown<'AddFromUrl'>>(
      DialogShownEq,
      { ...fromUrl, adding: { _tag: 'Failed', error: 'Not an EPUB book' } },
      { _tag: [], url: [], adding: [{ _tag: 'Failed', error: 'Gone' }] },
    )
    checkVariantsDiffer<DialogShown>(DialogShownEq, [
      settings,
      remove,
      move,
      big,
      search,
      importBackup,
      fromUrl,
      rename,
    ])
    // A backup file read, told apart by when it was made
    const backup: EbookBackup = {
      app: 'ebook-reader',
      exportedAt: 5,
      snapshot: EMPTY_SNAPSHOT,
      device: null,
      local: { library: null, contents: {} },
    }
    // The dialog asked for, the payload of its overlay
    checkVariantsDiffer<Dialog>(DialogEq, [
      { _tag: 'Settings', tab: 'profile' },
      { _tag: 'RemoveBook', id: 'a' },
      { _tag: 'MoveToDrive', id: 'a' },
      { _tag: 'BigDownload', id: 'a', at: null },
      { _tag: 'Search', search: searchModel },
      { _tag: 'ImportBackup', backup, confirm: false },
      { _tag: 'AddFromUrl', url: '', adding: { _tag: 'Typing' } },
      { _tag: 'RenameBookmark', book: 'a', id: 'b1', name: '' },
    ])
    checkPropsEq<Extract<Dialog, { _tag: 'RenameBookmark' }>>(
      DialogEq,
      { _tag: 'RenameBookmark', book: 'a', id: 'b1', name: '' },
      { _tag: [], book: ['b'], id: ['b2'], name: ['The storm'] },
    )
    checkPropsEq<Extract<Dialog, { _tag: 'AddFromUrl' }>>(
      DialogEq,
      { _tag: 'AddFromUrl', url: '', adding: { _tag: 'Typing' } },
      {
        _tag: [],
        url: ['https://example.org/a.epub'],
        adding: [
          { _tag: 'Adding', url: 'https://example.org/a.epub' },
          { _tag: 'Failed', error: 'Gone' },
        ],
      },
    )
    checkPropsEq<Extract<Dialog, { _tag: 'ImportBackup' }>>(
      DialogEq,
      { _tag: 'ImportBackup', backup, confirm: false },
      { _tag: [], backup: [{ ...backup, exportedAt: 6 }], confirm: [true] },
    )
    checkPropsEq<Extract<Dialog, { _tag: 'Search' }>>(
      DialogEq,
      { _tag: 'Search', search: searchModel },
      { _tag: [], search: [{ ...searchModel, query: 'other' }] },
    )
    checkPropsEq<Extract<Dialog, { _tag: 'Settings' }>>(
      DialogEq,
      { _tag: 'Settings', tab: 'profile' },
      { _tag: [], tab: ['library'] },
    )
    checkPropsEq<Extract<Dialog, { _tag: 'RemoveBook' }>>(
      DialogEq,
      { _tag: 'RemoveBook', id: 'a' },
      { _tag: [], id: ['b'] },
    )
    checkPropsEq<Extract<Dialog, { _tag: 'BigDownload' }>>(
      DialogEq,
      { _tag: 'BigDownload', id: 'a', at: null },
      { _tag: [], id: ['b'], at: [{ chapter: 1, target: { _tag: 'Top' } }] },
    )
    checkPropsEq<DialogProps>(
      DialogPropsEq,
      { dialog: settings, surface: 'Dialog', dispatch },
      {
        dialog: [remove, { ...settings, tab: 'customize' }],
        surface: ['BottomSheet'],
      },
    )
  })
})
