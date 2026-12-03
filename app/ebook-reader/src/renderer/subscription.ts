/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as Drawer from '@rinn7e/tea-cup-drawer'
import { DocumentEvents, WindowEvents } from 'react-tea-cup'
import {
  floatingSidesOf,
  floatingSurfaceOf,
  layoutSubscriptions,
  openFloatingOf,
  phonePanelOf,
  screenOf,
} from 'reader-ui/layout/layout'
import { overlaySubscriptions, screenChanges } from 'reader-ui/overlay/overlay'
import { type Reading } from 'reader-ui/reading/reading'
import { type FollowedSetting, followedSetting } from 'reader-ui/storage/follow'
import { readingDefaultsOf } from 'reader-ui/sync/settings'
import { toastRequests } from 'reader-ui/toast/toast'
import { tooltipSubscriptions } from 'reader-ui/tooltip/tooltip'
import { Sub, Time } from 'tea-cup-fp'

import { APP_READING_DEFAULTS, LAYOUT, ON_WEB } from './app'
import { LIBRARY_KEY, decodeLibrary } from './library'
import { CHAPTER_AREA } from './pages'
import { CURRENT_SCHEMA_VERSION, STORAGE_PREFIX } from './storage/schema'
import { type Dialog, type Model, type Msg, dialogOf, openBookOf } from './type'
import { SYNC_EVERY_MS } from './update'
import { decodeAppUrl, readEntryState } from './url'
import { WEB_KEY, decodeWeb } from './web'

const documentEvents = new DocumentEvents<Msg>()
const windowEvents = new WindowEvents<Msg>()

// What another tab stored: a newer format (or none: this device cleared)
// makes this page out of date, a setting is followed, and so are the books,
// their places and the books of the web, which tabs of the web release
// share (the app has one window)
export const storageMsg = (
  // The reading settings of a new reader of the kind of this device
  readingDefaults: Reading,
  key: string | null,
  value: string | null,
): Msg =>
  key === `${STORAGE_PREFIX}schema` && value !== String(CURRENT_SCHEMA_VERSION)
    ? { _tag: 'PageOutdated' }
    : key === `${STORAGE_PREFIX}${LIBRARY_KEY}` && value !== null
      ? { _tag: 'LibraryFollowed', books: decodeLibrary(value) }
      : key === `${STORAGE_PREFIX}${WEB_KEY}` && value !== null
        ? { _tag: 'WebFollowed', web: decodeWeb(value) }
        : followedMsg(
            followedSetting(
              STORAGE_PREFIX,
              LAYOUT.storageKey,
              readingDefaults,
              key,
              value,
            ),
          )

// A setting another tab stored, taken by its component with no write back
// (`reader-ui/storage/follow`)
export const followedMsg = (followed: FollowedSetting | null): Msg => {
  if (followed === null) {
    return { _tag: 'NoOp' }
  }
  switch (followed._tag) {
    case 'Theme':
      return { _tag: 'Theme', msg: { _tag: 'Followed', theme: followed.theme } }
    case 'Reading':
      return {
        _tag: 'Reading',
        msg: { _tag: 'Followed', reading: followed.reading },
      }
    case 'Layout':
      return {
        _tag: 'Layout',
        msg: { _tag: 'Followed', layout: followed.layout },
      }
    case 'SettingsSync':
      return {
        _tag: 'SettingsSync',
        msg: { _tag: 'Followed', model: followed.model },
      }
  }
}

// Command (or Control) with [ and ] go back and forward, as in a browser
export const historyKey = (
  event: Pick<
    KeyboardEvent,
    'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'
  >,
): Msg =>
  (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey
    ? event.key === '['
      ? { _tag: 'MoveInHistory', by: -1 }
      : event.key === ']'
        ? { _tag: 'MoveInHistory', by: 1 }
        : { _tag: 'NoOp' }
    : { _tag: 'NoOp' }

// The keys that turn a page in Swipe mode, as in any ebook reader: the
// arrows, Page Up and Down, and Space (with Shift, back), pressed in the
// reader or with the focus on nothing (a press on the page leaves it on the
// body). Not with Command, Control or Alt (Command [ goes back), not a key
// a control took already (the arrows of the tabs of the contents), and a
// key pressed in another panel keeps its own move (a list scrolls), as
// Space on a button presses it
export const pageKey = (
  event: Pick<
    KeyboardEvent,
    | 'key'
    | 'metaKey'
    | 'ctrlKey'
    | 'altKey'
    | 'shiftKey'
    | 'target'
    | 'defaultPrevented'
  >,
): 1 | -1 | null => {
  const target = event.target instanceof Element ? event.target : null
  const inReader =
    target === null ||
    target === target.ownerDocument.body ||
    target === target.ownerDocument.documentElement ||
    (target.closest(`[${CHAPTER_AREA}]`) ?? null) !== null
  if (
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.defaultPrevented ||
    !inReader
  ) {
    return null
  }
  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowDown':
    case 'PageDown':
      return 1
    case 'ArrowLeft':
    case 'ArrowUp':
    case 'PageUp':
      return -1
    case ' ':
      return (target?.closest('button, a, summary') ?? null) !== null
        ? null
        : event.shiftKey
          ? -1
          : 1
    default:
      return null
  }
}

// Whether the keys turn the pages of the book open: in Swipe mode, with
// the reader on screen (the page of a phone on top) and nothing over it
const turnsPages = (model: Model): boolean =>
  model.reading.mode === 'swipe' &&
  (openBookOf(model)?.pages ?? null) !== null &&
  dialogOf(model) === null &&
  !Drawer.isOpen(model.actions.animate) &&
  (!screenOf(model.layout).phone ||
    phonePanelOf(model.layout, LAYOUT) === 'content')

// The side buttons of a mouse: back (3) and forward (4)
export const historyButton = (button: number): Msg =>
  button === 3
    ? { _tag: 'MoveInHistory', by: -1 }
    : button === 4
      ? { _tag: 'MoveInHistory', by: 1 }
      : { _tag: 'NoOp' }

// The entry of the history that back or forward landed on, from its state
// (`readEntryState`); the location stands in for a place it does not hold
export const urlChanged = (state: unknown): Msg => {
  const { place, index } = readEntryState(state)
  return {
    _tag: 'UrlChanged',
    appUrl: decodeAppUrl(
      place ?? `${window.location.search}${window.location.hash}`,
    ),
    index,
  }
}

// What Escape closes: the layer on top, the dialog, else the drawer of the
// actions of a row, else the floating panel on top
export const escapeMsg = (model: Model): Msg =>
  dialogOf(model) !== null
    ? { _tag: 'CloseDialog' }
    : Drawer.isOpen(model.actions.animate)
      ? { _tag: 'Actions', msg: { _tag: 'Dismiss' } }
      : { _tag: 'Layout', msg: { _tag: 'CloseTopFloating' } }

// Escape closes the dialog, else the drawer of the actions of a row, else
// the floating panel on top, and a press outside the floating panels (and
// the drawer) closes them; while a divider is dragged, the
// pointer resizes its panel. Books dropped on the window are added, and
// the library is looked at again when the window comes back
export const subscriptions = (model: Model): Sub<Msg> =>
  Sub.batch([
    // A toast a component asked for (`showToastCmd`), held by the page
    toastRequests().map((msg): Msg => ({ _tag: 'Toast', msg })),
    // The open tooltip closes on a key, a scroll, a resize or a press
    tooltipSubscriptions(model.tooltip).map((msg): Msg => ({
      _tag: 'Tooltip',
      msg,
    })),
    // A newer release in another window migrated the stored settings, or
    // another window cleared this device (Log out, Delete account, which
    // remove the format)
    model.outdated
      ? Sub.none()
      : windowEvents.on('storage', (event) =>
          storageMsg(
            readingDefaultsOf(
              model.settingsSync,
              model.startKind,
              APP_READING_DEFAULTS,
            ),
            event.key,
            event.newValue,
          ),
        ),
    // Back and forward (the writes of the window itself fire no popstate)
    // read the place and the index from the state of the entry, kept by the
    // event: the location may already be rewritten when the mapper runs, a
    // task later
    windowEvents.on('popstate', (event) => urlChanged(event.state)),
    // Command [ and ] and the side buttons of a mouse, as in a browser:
    // the window of the app has no menu or button for them. A browser has
    // them itself, so the web release leaves them to it, or one press would
    // move two entries
    ON_WEB ? Sub.none() : documentEvents.on('keydown', historyKey),
    ON_WEB
      ? Sub.none()
      : documentEvents.on('mouseup', (event) => historyButton(event.button)),
    // The keys turn the pages; a key taken keeps its own move (Space and
    // the arrows scroll nothing in Swipe mode)
    turnsPages(model)
      ? documentEvents.on('keydown', (event): Msg => {
          const by = pageKey(event)
          if (by === null) {
            return { _tag: 'NoOp' }
          }
          event.preventDefault()
          return { _tag: 'TurnPage', by }
        })
      : Sub.none(),
    // Books put in a library folder outside the app show when it comes back
    windowEvents.on('focus', (): Msg => ({ _tag: 'Rescan' })),
    // With sync on, now and then and when the window comes back, the
    // changes of the other devices come in
    model.sync._tag === 'KeyOn' && !model.outdated
      ? Sub.batch([
          Time.every(SYNC_EVERY_MS, (): Msg => ({
            _tag: 'SyncTick',
            at: Date.now(),
          })),
          windowEvents.on('focus', (): Msg => ({
            _tag: 'SyncTick',
            at: Date.now(),
          })),
        ])
      : Sub.none(),
    // A file dragged over the window would otherwise open in it
    documentEvents.on('dragover', (event): Msg => {
      event.preventDefault()
      return { _tag: 'NoOp' }
    }),
    documentEvents.on('drop', (event): Msg => {
      event.preventDefault()
      // The entries are taken now: they are gone once the event is over
      const entries = Array.from(event.dataTransfer?.items ?? []).flatMap(
        (item) => {
          const entry = item.webkitGetAsEntry()
          return entry === null ? [] : [entry]
        },
      )
      // The browser keeps only books added from a URL
      return entries.length === 0 || ON_WEB
        ? { _tag: 'NoOp' }
        : { _tag: 'EntriesDropped', entries }
    }),
    // The drawer of the actions of a row follows a drag of its own, and so
    // do the pages of a phone and a sheet of a dialog
    Drawer.subscriptions(model.actions).map((msg): Msg => ({
      _tag: 'Actions',
      msg,
    })),
    layoutSubscriptions(model.layout).map((msg): Msg => ({
      _tag: 'Layout',
      msg,
    })),
    overlaySubscriptions<Dialog, never>(model.dialog).map((msg): Msg => ({
      _tag: 'DialogOverlay',
      msg,
    })),
    // A window made as narrow as a phone, or wider, shows the pages and the
    // dialog on the surfaces of that screen, and less motion asked for
    // slides nothing more
    screenChanges((screen): Msg => ({
      _tag: 'Layout',
      msg: { _tag: 'ScreenChanged', screen },
    })),
    dialogOf(model) !== null ||
    Drawer.isOpen(model.actions.animate) ||
    openFloatingOf(model.layout).length > 0 ||
    floatingSidesOf(model.layout).length > 0
      ? documentEvents.on('keydown', (event): Msg =>
          event.key !== 'Escape' ? { _tag: 'NoOp' } : escapeMsg(model),
        )
      : Sub.none(),
    // A press in the drawer of the actions of a row is not outside them.
    // A floating panel shown as a page or a sheet of a phone has no outside
    // here (a sheet closes from its own overlay, a tap above it)
    (openFloatingOf(model.layout).some(
      (panel) => floatingSurfaceOf(model.layout, panel) === 'InPlace',
    ) ||
      floatingSidesOf(model.layout).length > 0) &&
    dialogOf(model) === null
      ? documentEvents.on('pointerdown', (event): Msg =>
          event.target instanceof Element &&
          event.target.closest(
            '[data-floating], [data-drawer], [data-drawer-overlay]',
          ) !== null
            ? { _tag: 'NoOp' }
            : { _tag: 'Layout', msg: { _tag: 'CloseAllFloating' } },
        )
      : Sub.none(),
    model.layout.resizing !== null
      ? Sub.batch([
          documentEvents.on('pointermove', (event): Msg => ({
            _tag: 'Layout',
            msg: { _tag: 'ResizeMove', x: event.clientX },
          })),
          documentEvents.on('pointerup', (): Msg => ({
            _tag: 'Layout',
            msg: { _tag: 'ResizeEnd' },
          })),
        ])
      : Sub.none(),
  ])
