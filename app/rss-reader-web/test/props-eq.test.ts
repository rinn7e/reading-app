/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { DEFAULT_PROFILE } from 'reader-ui/profile/profile'
import { READING_DEFAULTS } from 'reader-ui/reading/reading'
import {
  checkPropsEq,
  checkVariantsDiffer,
} from 'reader-ui/test/check-props-eq'
import { DEFAULT_THEME } from 'reader-ui/theme/theme'
import { describe, it } from 'vitest'

import {
  type Article,
  type Feed,
  type Folder,
  articleIdOf,
} from '../src/common/type/feed'
import {
  type DialogProps,
  DialogPropsEq,
  type DialogShown,
  DialogShownEq,
} from '../src/dialog'
import {
  type ArticleItem,
  type ArticleRowProps,
  ArticleRowPropsEq,
  type ArticlesPanelProps,
  ArticlesPanelPropsEq,
} from '../src/panel/articles'
import {
  type FeedRow,
  type FeedRowProps,
  FeedRowPropsEq,
  type FeedsPanelProps,
  FeedsPanelPropsEq,
  type FolderRow,
} from '../src/panel/feeds'
import { type ReaderPanelProps, ReaderPanelPropsEq } from '../src/panel/reader'
import {
  type AddState,
  AddStateEq,
  type FeedDrag,
  FeedDragEq,
  type Menu,
  MenuEq,
  type Selection,
  SelectionEq,
} from '../src/type'
import { keyOf } from './sync-key'

const COMPUTER_READING = READING_DEFAULTS.computer

// Each table names a change for every field of the props of a memoized
// view (`checkPropsEq`): a field its `Eq` leaves out fails here

const dispatch = () => undefined
const FEED = 'https://a.example/feed.xml'

const feed: Feed = {
  url: FEED,
  title: 'A',
  siteUrl: 'https://a.example/',
  addedAt: 1,
  lastFetchedAt: 2,
  error: null,
  folder: { id: 'f1', at: 3 },
}
// Every field of a feed changed, one at a time
const otherFeeds: Feed[] = [
  { ...feed, url: 'https://b.example/feed.xml' },
  { ...feed, title: 'B' },
  { ...feed, siteUrl: null },
  { ...feed, addedAt: 9 },
  { ...feed, lastFetchedAt: null },
  { ...feed, error: 'Not found' },
  { ...feed, folder: undefined },
  { ...feed, folder: { id: null, at: 3 } },
  { ...feed, folder: { id: 'f1', at: 4 } },
]

const folder: Folder = { id: 'f1', name: 'News', at: 1 }
const otherFolders: Folder[] = [
  { ...folder, id: 'f2' },
  { ...folder, name: 'Tech' },
  { ...folder, at: 2 },
]

const article: Article = {
  id: articleIdOf(FEED, 'g1'),
  feedUrl: FEED,
  title: 'One',
  link: 'https://a.example/1',
  summary: 'The first',
  published: 1000,
  fetchedAt: 2000,
  read: false,
  content: '<p>One</p>',
}
// An article as the Articles panel and the reader show it
const item: ArticleItem = {
  article,
  feedTitle: 'A',
  icon: 'https://a.example/favicon.ico',
  summary: 'The first',
  date: '1 Jan',
}
// Every field of an item changed, one at a time (but its article)
const otherItems: ArticleItem[] = [
  { ...item, feedTitle: 'B' },
  { ...item, feedTitle: null },
  { ...item, icon: 'https://b.example/favicon.ico' },
  { ...item, icon: null },
  { ...item, summary: 'Another' },
  { ...item, summary: null },
  { ...item, date: '1 Jan 2025' },
]
const otherArticles: Article[] = [
  { ...article, id: articleIdOf(FEED, 'g2') },
  { ...article, feedUrl: 'https://b.example/feed.xml' },
  { ...article, title: 'Two' },
  { ...article, link: null },
  { ...article, summary: '' },
  { ...article, published: null },
  { ...article, fetchedAt: 3000 },
  { ...article, read: true },
  { ...article, content: undefined },
  { ...article, content: '<p>Two</p>' },
]

const handle = {
  draggable: true,
  title: 'Drag to move this panel',
  onDragStart: () => undefined,
  onDragEnd: () => undefined,
}
const lockedHandle = { draggable: false }

const row: FeedRow = { feed, count: 2, fetching: false }
const otherRows: FeedRow[] = [
  ...otherFeeds.map((each) => ({ ...row, feed: each })),
  { ...row, count: 3 },
  { ...row, fetching: true },
]
const folderRow: FolderRow = { folder, count: 2, feeds: [row] }

describe('the views of the reader redraw on every change they show', () => {
  it('a feed of the Feeds panel', () => {
    const base: FeedRowProps = {
      row,
      folderId: 'f1',
      folders: [folder],
      selected: false,
      menuOpen: false,
      dragged: false,
      locked: false,
      dispatch,
    }
    checkPropsEq(FeedRowPropsEq, base, {
      row: otherRows,
      folderId: [null, 'f2'],
      folders: [[], ...otherFolders.map((each) => [each])],
      selected: [true],
      menuOpen: [true],
      dragged: [true],
      locked: [true],
    })
  })

  it('the Feeds panel', () => {
    const base: FeedsPanelProps = {
      handle,
      noFeedYet: false,
      hasFeeds: true,
      unread: 2,
      folders: [folderRow],
      loose: [],
      selection: { _tag: 'All' },
      menu: null,
      drag: null,
      closedFolders: [],
      locked: false,
      dispatch,
    }
    checkPropsEq(FeedsPanelPropsEq, base, {
      handle: [lockedHandle, { ...handle, title: 'Other' }],
      noFeedYet: [true],
      hasFeeds: [false],
      unread: [3],
      folders: [
        [],
        ...otherFolders.map((each) => [{ ...folderRow, folder: each }]),
        [{ ...folderRow, count: 3 }],
        [{ ...folderRow, feeds: [] }],
        ...otherRows.map((each) => [{ ...folderRow, feeds: [each] }]),
      ],
      loose: [[row], ...otherRows.map((each) => [each])],
      selection: [{ _tag: 'Unread' }],
      menu: [{ _tag: 'Feed', url: FEED }],
      drag: [
        { url: FEED, over: null },
        { url: FEED, over: { folderId: null } },
      ],
      closedFolders: [['f1']],
      locked: [true],
    })
  })

  it('an article of the Articles panel', () => {
    const base: ArticleRowProps = { item, selected: false, dispatch }
    checkPropsEq(ArticleRowPropsEq, base, {
      item: [
        ...otherArticles.map((each) => ({ ...item, article: each })),
        ...otherItems,
      ],
      selected: [true],
    })
  })

  it('the Articles panel', () => {
    const base: ArticlesPanelProps = {
      handle,
      title: 'A',
      feed,
      items: [item],
      empty: null,
      selectedId: null,
      dispatch,
    }
    checkPropsEq(ArticlesPanelPropsEq, base, {
      handle: [lockedHandle],
      title: ['B'],
      feed: [null, ...otherFeeds],
      items: [
        [],
        [item, item],
        ...otherArticles.map((each) => [{ ...item, article: each }]),
        ...otherItems.map((each) => [each]),
      ],
      empty: ['All read.'],
      selectedId: [article.id],
    })
  })

  it('the Reader panel', () => {
    const base: ReaderPanelProps = {
      handle,
      selected: { id: article.id, copied: false, marks: [] },
      item,
      reading: COMPUTER_READING,
      readingOpen: false,
      focused: false,
      dispatch,
    }
    checkPropsEq(ReaderPanelPropsEq, base, {
      handle: [lockedHandle],
      selected: [
        null,
        { id: article.id, copied: true, marks: [] },
        { id: article.id, copied: false, marks: ['found'] },
        { id: 'other', copied: false, marks: [] },
      ],
      item: [
        null,
        ...otherArticles.map((each) => ({ ...item, article: each })),
        ...otherItems,
      ],
      reading: [
        { ...COMPUTER_READING, fontSize: 24 },
        { ...COMPUTER_READING, lineHeight: 2 },
        { ...COMPUTER_READING, width: 'wide' },
        { ...COMPUTER_READING, font: 'sans' },
        { ...COMPUTER_READING, font: 'palatino' },
        { ...COMPUTER_READING, sentenceLines: true },
        { ...COMPUTER_READING, position: 0 },
        { ...COMPUTER_READING, focusPosition: 0 },
      ],
      readingOpen: [true],
      focused: [true],
    })
  })
})

describe('the open dialog redraws on every change it shows', () => {
  const addFeed: DialogShown = {
    _tag: 'AddFeed',
    url: 'a.example',
    adding: { _tag: 'Idle' },
  }
  const removeFeed: DialogShown = {
    _tag: 'RemoveFeed',
    url: FEED,
    title: 'A',
  }
  const nameFolder: DialogShown = {
    _tag: 'NameFolder',
    id: 'f1',
    name: 'News',
    error: null,
  }
  const removeFolder: DialogShown = {
    _tag: 'RemoveFolder',
    id: 'f1',
    name: 'News',
  }
  const removeAllFeeds: DialogShown = {
    _tag: 'RemoveAllFeeds',
    feeds: 52,
    folders: 3,
    synced: true,
  }
  const REQUEST = { words: ['perfect'], scope: null, field: 'both' as const }
  const search: Extract<DialogShown, { _tag: 'Search' }> = {
    _tag: 'Search',
    search: {
      query: 'perfect',
      scope: null,
      field: 'both',
      seq: 1,
      run: {
        _tag: 'Searching',
        hits: [
          {
            key: article.id,
            title: [{ text: 'Perfect', marked: true }],
            where: 'A',
            excerpt: null,
            target: article.id,
          },
        ],
        request: REQUEST,
        sources: [article.id, 'other'],
        searched: 1,
        skipped: 0,
      },
      picked: null,
      scroll: 0,
    },
    sources: [{ id: FEED, name: 'A' }],
  }
  const searching = search.search.run
  const settings: DialogShown = {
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
    workerVersion: { _tag: 'Unknown' },
    systemDark: false,
    hasFeeds: true,
    hasFolders: false,
    devices: {
      devices: [{ id: 'mac', name: 'Mac', kind: 'computer', here: true }],
      own: [],
    },
  }

  const importBackup: DialogShown = {
    _tag: 'ImportBackup',
    exportedAt: 5,
    summary: ['2 feeds'],
    confirm: false,
    synced: false,
  }

  it('its props', () => {
    const base: DialogProps = { dialog: addFeed, surface: 'Dialog', dispatch }
    checkPropsEq(DialogPropsEq, base, {
      dialog: [
        removeFeed,
        { _tag: 'AddFeed', url: 'b', adding: { _tag: 'Idle' } },
      ],
      surface: ['BottomSheet'],
    })
  })

  it('each dialog, and each field of each', () => {
    checkVariantsDiffer(DialogShownEq, [
      addFeed,
      removeFeed,
      nameFolder,
      removeFolder,
      removeAllFeeds,
      settings,
      search,
      importBackup,
    ])
    checkPropsEq(DialogShownEq, importBackup, {
      _tag: [],
      exportedAt: [6],
      summary: [['3 feeds'], []],
      confirm: [true],
      synced: [true],
    })
    checkPropsEq(DialogShownEq, addFeed, {
      _tag: [],
      url: ['b.example'],
      adding: [{ _tag: 'Adding' }],
    })
    checkPropsEq(DialogShownEq, removeFeed, {
      _tag: [],
      url: ['https://b.example/feed.xml'],
      title: [null, 'B'],
    })
    checkPropsEq(DialogShownEq, nameFolder, {
      _tag: [],
      id: [null, 'f2'],
      name: ['Tech'],
      error: ['That name is taken'],
    })
    checkPropsEq(DialogShownEq, removeFolder, {
      _tag: [],
      id: ['f2'],
      name: [null, 'Tech'],
    })
    checkPropsEq(DialogShownEq, removeAllFeeds, {
      _tag: [],
      feeds: [51],
      folders: [0],
      synced: [false],
    })
    checkPropsEq(DialogShownEq, settings, {
      _tag: [],
      tab: ['customize'],
      // None without a sync account
      profile: [{ ...DEFAULT_PROFILE, name: 'Work' }, null],
      sync: [
        {
          _tag: 'KeyOn',
          key: keyOf('acid-acorn-abacus-agent-alarm-album'),
          showKey: false,
          copied: false,
          status: { _tag: 'Idle' },
          replacing: false,
          joining: false,
          leaving: { _tag: 'None' },
        },
      ],
      theme: [
        { ...DEFAULT_THEME, scheme: 'dark' },
        { ...DEFAULT_THEME, darkerText: true },
      ],
      workerVersion: [{ _tag: 'Loading' }],
      systemDark: [true],
      devices: [
        null,
        {
          devices: [
            { id: 'mac', name: 'MacBook', kind: 'computer', here: true },
          ],
          own: [],
        },
        {
          devices: [{ id: 'mac', name: 'Mac', kind: 'computer', here: false }],
          own: [],
        },
        {
          devices: [{ id: 'pc', name: 'Mac', kind: 'computer', here: true }],
          own: [],
        },
        { devices: [], own: [] },
        {
          devices: [{ id: 'mac', name: 'Mac', kind: 'computer', here: true }],
          own: ['scheme'],
        },
        {
          devices: [{ id: 'mac', name: 'Mac', kind: 'phone', here: true }],
          own: [],
        },
      ],
      hasFeeds: [false],
      hasFolders: [true],
    })
    checkPropsEq(DialogShownEq, search, {
      _tag: [],
      search: [
        { ...search.search, query: 'other' },
        { ...search.search, scope: FEED },
        { ...search.search, field: 'title' },
        { ...search.search, seq: 2 },
        { ...search.search, picked: article.id },
        { ...search.search, scroll: 120 },
        { ...search.search, run: { _tag: 'Idle' } },
        {
          ...search.search,
          run: { _tag: 'Waiting', request: REQUEST, hits: [] },
        },
        {
          ...search.search,
          run: {
            _tag: 'Done',
            request: REQUEST,
            hits: [],
            total: 1,
            skipped: 0,
          },
        },
        ...(searching._tag === 'Searching'
          ? [
              { ...searching, request: { ...REQUEST, words: ['other'] } },
              { ...searching, request: { ...REQUEST, scope: FEED } },
              {
                ...searching,
                request: { ...REQUEST, field: 'title' as const },
              },
              { ...searching, sources: [article.id] },
              { ...searching, hits: [] },
              {
                ...searching,
                hits: searching.hits.map((each) => ({ ...each, key: 'k' })),
              },
              {
                ...searching,
                hits: searching.hits.map((each) => ({ ...each, title: [] })),
              },
              {
                ...searching,
                hits: searching.hits.map((each) => ({ ...each, where: 'B' })),
              },
              {
                ...searching,
                hits: searching.hits.map((each) => ({
                  ...each,
                  excerpt: [{ text: 'x', marked: false }],
                })),
              },
              {
                ...searching,
                hits: searching.hits.map((each) => ({ ...each, target: 'b' })),
              },
              { ...searching, searched: 2 },
              { ...searching, skipped: 1 },
            ].map((run) => ({ ...search.search, run }))
          : []),
      ],
      sources: [[], [{ id: FEED, name: 'Other' }]],
    })
  })
})

describe('the unions of the model the views read', () => {
  it('the selection', () => {
    const folderSelection: Selection = { _tag: 'Folder', id: 'f1' }
    const feedSelection: Selection = { _tag: 'Feed', url: FEED }
    checkVariantsDiffer(SelectionEq, [
      { _tag: 'All' },
      { _tag: 'Unread' },
      folderSelection,
      feedSelection,
    ])
    checkPropsEq(SelectionEq, folderSelection, { _tag: [], id: ['f2'] })
    checkPropsEq(SelectionEq, feedSelection, {
      _tag: [],
      url: ['https://b.example/feed.xml'],
    })
  })

  it('the menu open in the Feeds panel', () => {
    const feedMenu: Menu = { _tag: 'Feed', url: FEED }
    const folderMenu: Menu = { _tag: 'Folder', id: 'f1' }
    checkVariantsDiffer(MenuEq, [feedMenu, folderMenu])
    checkPropsEq(MenuEq, feedMenu, {
      _tag: [],
      url: ['https://b.example/feed.xml'],
    })
    checkPropsEq(MenuEq, folderMenu, { _tag: [], id: ['f2'] })
  })

  it('a feed dragged in the Feeds panel, and where it is over', () => {
    const drag: FeedDrag = { url: FEED, over: { folderId: 'f1' } }
    checkPropsEq(FeedDragEq, drag, {
      url: ['https://b.example/feed.xml'],
      over: [null, { folderId: null }, { folderId: 'f2' }],
    })
  })

  it('how adding a feed goes', () => {
    const failed: AddState = { _tag: 'Failed', error: 'Not a feed' }
    checkVariantsDiffer(AddStateEq, [
      { _tag: 'Idle' },
      { _tag: 'Adding' },
      failed,
    ])
    checkPropsEq(AddStateEq, failed, { _tag: [], error: ['Gone'] })
  })
})
