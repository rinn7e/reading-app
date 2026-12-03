/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, it } from 'vitest'

import {
  type ArticleContentProps,
  ArticleContentPropsEq,
} from '../src/article-content'
import { type Focus, FocusEq, type LayoutConfig } from '../src/layout/layout'
import {
  type DragHandle,
  DragHandleEq,
  type Navigation,
  NavigationEq,
  PhoneBarPropsEq,
  TitleBarEq,
  type TopBarProps,
  TopBarPropsEq,
} from '../src/layout/view'
import { DEFAULT_PROFILE, type ProfileModel } from '../src/profile/profile'
import { ProfileContentPropsEq } from '../src/profile/view'
import { READING_DEFAULTS } from '../src/reading/reading'
import { type WorkerVersion, WorkerVersionEq } from '../src/settings/version'
import {
  ReadingSettingsPropsEq,
  ThemeSettingsPropsEq,
} from '../src/settings/view'
import {
  type Leaving,
  LeavingEq,
  type SyncKey,
  type SyncModel,
  SyncModelEq,
  type SyncStatus,
  SyncStatusEq,
  readKey,
} from '../src/sync/sync'
import { DEFAULT_THEME } from '../src/theme/theme'
import { type Toast, ToastEq } from '../src/toast/toast'
import { type ToastProps, ToastPropsEq } from '../src/toast/view'
import { type Tooltip } from '../src/tooltip/tooltip'
import { type TooltipProps, TooltipPropsEq } from '../src/tooltip/view'
import { checkPropsEq, checkVariantsDiffer } from './check-props-eq'

const COMPUTER_READING = READING_DEFAULTS.computer

const dispatch = () => undefined

type Panel = 'feeds' | 'content'
const CONFIG: LayoutConfig<Panel> = {
  panels: ['feeds', 'content'],
  content: 'content',
  defaultOrder: ['feeds', 'content'],
  defaultWidths: { feeds: 16, content: 40 },
  growing: ['content', 'feeds'],
  storageKey: 'layout:v1',
  phonePage: 'InPlace',
  phoneFloating: 'InPlace',
  phoneDragEdge: {},
}
// Made once, as an app makes them
const FEEDS_ICON = <span>F</span>
const CONTENT_ICON = <span>R</span>
const LOGO = <span>LOGO</span>
const NAVIGATION: Navigation = {
  canBack: true,
  canForward: false,
  backTitle: 'Back',
  forwardTitle: 'Forward',
}

const profile: ProfileModel = {
  name: 'Work',
  seed: 3,
  changedAt: 5,
}
const otherProfiles: ProfileModel[] = [
  { ...profile, name: 'Home' },
  { ...profile, seed: 4 },
  { ...profile, changedAt: 6 },
]

const keyOf = (typed: string): SyncKey => {
  const key = readKey(typed)
  if (typeof key !== 'string') {
    throw new Error(key.error)
  }
  return key
}

describe('the shared views redraw on every change they show', () => {
  it('the top bar', () => {
    // One `Eq` serves every app, whatever its panels
    const base: TopBarProps<string> = {
      bar: {
        order: ['feeds', 'content'],
        hidden: [],
        locked: false,
        focus: { _tag: 'Unfocused' },
        dragging: null,
        phoneView: 'feeds',
      },
      config: CONFIG,
      labels: {
        feeds: { label: 'Feeds', icon: FEEDS_ICON },
        content: { label: 'Reader', icon: CONTENT_ICON },
      },
      logo: LOGO,
      searchOpen: false,
      settings: {
        profile,
        appName: 'App',
        title: 'Settings',
        open: false,
      },
      navigation: null,
      titleBar: null,
      dispatch,
    }
    checkPropsEq(TopBarPropsEq, base, {
      bar: [
        { ...base.bar, order: ['content', 'feeds'] },
        { ...base.bar, hidden: ['feeds'] },
        { ...base.bar, locked: true },
        { ...base.bar, focus: { _tag: 'Focused', floatingSides: [] } },
        { ...base.bar, dragging: 'feeds' },
        { ...base.bar, phoneView: 'content' },
      ],
      config: [
        { ...CONFIG, panels: ['content', 'feeds'] },
        { ...CONFIG, content: 'feeds' },
        { ...CONFIG, defaultOrder: ['content', 'feeds'] },
        { ...CONFIG, defaultWidths: { feeds: 20, content: 40 } },
        { ...CONFIG, growing: ['feeds'] },
        { ...CONFIG, storageKey: 'layout:v2' },
        { ...CONFIG, phonePage: 'SidePage' },
        { ...CONFIG, phoneFloating: 'BottomSheet' },
        { ...CONFIG, phoneDragEdge: { content: 30 } },
      ],
      labels: [
        { ...base.labels, feeds: { label: 'Sources', icon: FEEDS_ICON } },
        { ...base.labels, feeds: { label: 'Feeds', icon: <span>F</span> } },
      ],
      logo: [<span key='logo'>LOGO</span>],
      searchOpen: [true],
      settings: [
        ...otherProfiles.map((each) => ({ ...base.settings, profile: each })),
        // No sync account: no profile, the button says Settings
        { ...base.settings, profile: null },
        { ...base.settings, appName: 'Other' },
        { ...base.settings, title: 'Other' },
        { ...base.settings, open: true },
      ],
      navigation: [NAVIGATION],
      titleBar: [{ height: 38, inset: 80 }],
    })
  })

  it('the bar of a page of a phone', () => {
    const settings = {
      profile: DEFAULT_PROFILE,
      appName: 'App',
      title: 'Settings',
      open: false,
    }
    checkPropsEq(
      PhoneBarPropsEq,
      {
        page: 'toc',
        title: 'Table of contents',
        back: true,
        searchOpen: false,
        settings,
        onPage: false,
        dispatch,
      },
      {
        page: ['content'],
        title: ['Reader'],
        back: [false],
        searchOpen: [true],
        settings: [{ ...settings, open: true }],
        onPage: [true],
      },
    )
  })

  it('the back and forward buttons', () => {
    checkPropsEq(NavigationEq, NAVIGATION, {
      canBack: [false],
      canForward: [true],
      backTitle: ['Other'],
      forwardTitle: ['Other'],
    })
  })

  it('a title bar', () => {
    checkPropsEq(
      TitleBarEq,
      { height: 38, inset: 80 },
      { height: [40], inset: [70] },
    )
  })

  it('the focus of the layout, each variant', () => {
    checkVariantsDiffer(FocusEq, [
      { _tag: 'Unfocused' },
      { _tag: 'Focused', floatingSides: [] },
    ])
    const focused: Extract<Focus<string>, { _tag: 'Focused' }> = {
      _tag: 'Focused',
      floatingSides: ['feeds'],
    }
    checkPropsEq(FocusEq, focused, { _tag: [], floatingSides: [[], ['toc']] })
  })

  it('the handle of a panel header', () => {
    const base: DragHandle = {
      draggable: true,
      title: 'Drag to move this panel',
      onDragStart: () => undefined,
      onDragEnd: () => undefined,
    }
    checkPropsEq(DragHandleEq, base, {
      draggable: [false],
      title: [undefined, 'Other'],
      // They only send the drag messages of the panel (`dragHandleOf`)
      onDragStart: [],
      onDragEnd: [],
    })
  })

  it('the reading settings', () => {
    const reading = COMPUTER_READING
    checkPropsEq(
      ReadingSettingsPropsEq,
      { reading, focused: false, pages: true, dispatch },
      {
        reading: [
          { ...reading, fontSize: 24 },
          { ...reading, lineHeight: 2 },
          { ...reading, width: 'wide' },
          { ...reading, font: 'sans' },
          { ...reading, font: 'palatino' },
          { ...reading, sentenceLines: true },
          { ...reading, position: 0.7 },
          { ...reading, focusPosition: 0.2 },
          { ...reading, mode: 'scroll' },
        ],
        focused: [true],
        pages: [false],
      },
    )
  })

  it('the Customize tab', () => {
    const theme = DEFAULT_THEME
    checkPropsEq(
      ThemeSettingsPropsEq,
      {
        theme,
        readerHint: 'Hint',
        systemDark: false,
        contents: true,
        dispatch,
      },
      {
        theme: [
          { ...theme, theme: 'cream' },
          { ...theme, scheme: 'dark' },
          { ...theme, fontSize: 18 },
          { ...theme, darkerText: true },
          { ...theme, addMissingChapters: false },
        ],
        readerHint: ['Other'],
        systemDark: [true],
        contents: [false],
      },
    )
  })

  it('the profile in the settings', () => {
    checkPropsEq(
      ProfileContentPropsEq,
      { profile, appName: 'App', hint: 'Hint', dispatch },
      {
        profile: [DEFAULT_PROFILE, ...otherProfiles],
        appName: ['Other'],
        hint: ['Other'],
      },
    )
  })

  it('the content of an article', () => {
    const base: ArticleContentProps = {
      html: '<p>One</p>',
      base: 'https://a.example/',
      sentenceLines: false,
      options: { book: true, allowLocal: false },
      marks: ['one'],
    }
    checkPropsEq(ArticleContentPropsEq, base, {
      html: ['<p>Two</p>'],
      base: ['https://b.example/'],
      sentenceLines: [true],
      options: [
        undefined,
        { book: false, allowLocal: false },
        { book: true },
        { book: true, allowLocal: true },
      ],
      marks: [undefined, [], ['two'], ['one', 'two']],
    })
  })
})

describe('the toast tells every change apart', () => {
  const toast: Toast = {
    text: 'Share link copied',
    tone: 'Done',
    about: 'share:a',
    phase: 'Shown',
  }

  it('the toast shown', () => {
    checkPropsEq(ToastEq, toast, {
      text: ['Link copied'],
      tone: ['Failed'],
      about: [null, 'share:b'],
      phase: ['Entering', 'Leaving'],
    })
  })

  it('the props of its view', () => {
    const base: ToastProps = { toast, seq: 1 }
    checkPropsEq(ToastPropsEq, base, {
      toast: [null, { ...toast, phase: 'Leaving' }],
      seq: [2],
    })
  })
})

describe('the tooltip', () => {
  it('the props of its view', () => {
    const tooltip: Tooltip = {
      id: 'search',
      anchor: {
        top: 8,
        bottom: 40,
        left: 960,
        right: 992,
        viewportWidth: 1000,
      },
      content: { title: 'Search', text: null },
      phase: 'Shown',
    }
    const base: TooltipProps = { tooltip }
    checkPropsEq(TooltipPropsEq, base, {
      tooltip: [
        null,
        { ...tooltip, id: 'settings' },
        { ...tooltip, phase: 'Leaving' },
        { ...tooltip, anchor: { ...tooltip.anchor, top: 9 } },
        { ...tooltip, anchor: { ...tooltip.anchor, bottom: 41 } },
        { ...tooltip, anchor: { ...tooltip.anchor, left: 961 } },
        { ...tooltip, anchor: { ...tooltip.anchor, right: 993 } },
        { ...tooltip, anchor: { ...tooltip.anchor, viewportWidth: 1200 } },
        { ...tooltip, content: { title: 'Settings', text: null } },
        { ...tooltip, content: { title: 'Search', text: 'More' } },
      ],
    })
  })
})

describe('the unions the views read tell every variant and field apart', () => {
  it('the version of the Worker', () => {
    const known: WorkerVersion = {
      _tag: 'Known',
      deployed: { version: '1.0.0', commit: 'abc' },
    }
    checkVariantsDiffer(WorkerVersionEq, [
      { _tag: 'Unknown' },
      { _tag: 'Loading' },
      known,
      { _tag: 'Unreachable' },
    ])
    checkPropsEq(WorkerVersionEq, known, {
      _tag: [],
      deployed: [
        { version: '1.0.1', commit: 'abc' },
        { version: null, commit: 'abc' },
        { version: '1.0.0', commit: 'abd' },
        { version: '1.0.0', commit: null },
      ],
    })
  })

  it('how syncing goes', () => {
    const syncing: SyncStatus = { _tag: 'Syncing', again: false }
    const synced: SyncStatus = { _tag: 'Synced', at: 1 }
    const failed: SyncStatus = { _tag: 'Failed', error: 'down' }
    checkVariantsDiffer(SyncStatusEq, [
      { _tag: 'Idle' },
      syncing,
      synced,
      failed,
    ])
    checkPropsEq(SyncStatusEq, syncing, { _tag: [], again: [true] })
    checkPropsEq(SyncStatusEq, synced, { _tag: [], at: [2] })
    checkPropsEq(SyncStatusEq, failed, { _tag: [], error: ['gone'] })
  })

  it('leaving the account', () => {
    const failed: Extract<Leaving, { _tag: 'Failed' }> = {
      _tag: 'Failed',
      leave: 'LogOut',
      error: 'blocked',
    }
    checkVariantsDiffer(LeavingEq, [
      { _tag: 'None' },
      { _tag: 'Asking', leave: 'LogOut' },
      { _tag: 'LastSync' },
      { _tag: 'Deleting' },
      { _tag: 'Clearing', leave: 'LogOut' },
      { _tag: 'LastSyncFailed', error: 'offline' },
      failed,
    ])
    checkPropsEq<typeof failed>(LeavingEq, failed, {
      _tag: [],
      leave: ['DeleteAccount'],
      error: ['gone'],
    })
    checkPropsEq<Extract<Leaving, { _tag: 'Asking' }>>(
      LeavingEq,
      { _tag: 'Asking', leave: 'LogOut' },
      { _tag: [], leave: ['DeleteAccount'] },
    )
    checkPropsEq<Extract<Leaving, { _tag: 'Clearing' }>>(
      LeavingEq,
      { _tag: 'Clearing', leave: 'LogOut' },
      { _tag: [], leave: ['DeleteAccount'] },
    )
    checkPropsEq<Extract<Leaving, { _tag: 'LastSyncFailed' }>>(
      LeavingEq,
      { _tag: 'LastSyncFailed', error: 'offline' },
      { _tag: [], error: ['gone'] },
    )
  })

  it('the sync key', () => {
    const off: SyncModel = {
      _tag: 'Off',
      joinKey: '',
      joinError: null,
      confirmReplace: false,
      leaving: { _tag: 'None' },
    }
    const on: SyncModel = {
      _tag: 'KeyOn',
      key: keyOf('acid-acorn-abacus-agent-alarm-album'),
      showKey: false,
      copied: false,
      status: { _tag: 'Idle' },
      replacing: false,
      joining: false,
      leaving: { _tag: 'None' },
    }
    checkVariantsDiffer(SyncModelEq, [off, on])
    checkPropsEq(SyncModelEq, off, {
      _tag: [],
      joinKey: ['acid'],
      joinError: ['Not a key'],
      confirmReplace: [true],
      leaving: [{ _tag: 'Asking', leave: 'DeleteAccount' }],
    })
    checkPropsEq(SyncModelEq, on, {
      _tag: [],
      key: [keyOf('acid-acorn-abacus-agent-alarm-alibi')],
      showKey: [true],
      copied: [true],
      status: [{ _tag: 'Syncing', again: false }],
      replacing: [true],
      joining: [true],
      leaving: [{ _tag: 'Deleting' }],
    })
  })
})
