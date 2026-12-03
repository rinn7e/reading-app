/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { DocumentEvents, WindowEvents } from 'react-tea-cup'
import { floatingSidesOf, openFloatingOf } from 'reader-ui/layout/layout'
import { overlaySubscriptions, screenChanges } from 'reader-ui/overlay/overlay'
import { READING_DEFAULTS, type Reading } from 'reader-ui/reading/reading'
import { type FollowedSetting, followedSetting } from 'reader-ui/storage/follow'
import { readingDefaultsOf } from 'reader-ui/sync/settings'
import { toastRequests } from 'reader-ui/toast/toast'
import { tooltipSubscriptions } from 'reader-ui/tooltip/tooltip'
import { Sub, Time } from 'tea-cup-fp'

import { LAYOUT } from './app'
import { PAGE_OUTDATED_EVENT } from './storage/db'
import {
  CURRENT_SCHEMA_VERSION,
  SCHEMA_KEY,
  STORAGE_PREFIX,
} from './storage/schema'
import { type Dialog, type Model, type Msg, dialogOf } from './type'
import { SYNC_EVERY_MS, menuOf } from './update'
import { decodeAppUrl } from './url'

const documentEvents = new DocumentEvents<Msg>()
const windowEvents = new WindowEvents<Msg>()

// What another tab stored: a newer format (or none: this device cleared)
// makes this page out of date, and a setting is followed
export const storageMsg = (
  // The reading settings of a new reader of the kind of this device
  readingDefaults: Reading,
  key: string | null,
  value: string | null,
): Msg =>
  key === SCHEMA_KEY && value !== String(CURRENT_SCHEMA_VERSION)
    ? { _tag: 'PageOutdated' }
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

// Escape closes the dialog, else the menu of the Feeds panel, else the
// floating panel on top, and a press outside the menu or the floating panels
// closes them; while a divider is dragged, the
// pointer resizes its panel. With sync on, the changes of the other devices
// come in now and then, and when the page comes back
export const subscriptions = (model: Model): Sub<Msg> =>
  Sub.batch([
    // A toast a component asked for (`showToastCmd`), held by the page
    toastRequests().map((msg): Msg => ({ _tag: 'Toast', msg })),
    // The open tooltip closes on a key, a scroll, a resize or a press
    tooltipSubscriptions(model.tooltip).map((msg): Msg => ({
      _tag: 'Tooltip',
      msg,
    })),
    // A newer release in another tab migrated the stored settings, or
    // needs the database, or another tab cleared this device (Log out,
    // Delete account, which remove the format): this page is out of date
    model.outdated
      ? Sub.none()
      : Sub.batch([
          windowEvents.on('storage', (event) =>
            storageMsg(
              readingDefaultsOf(
                model.settingsSync,
                model.startKind,
                READING_DEFAULTS,
              ),
              event.key,
              event.newValue,
            ),
          ),
          windowEvents.on(PAGE_OUTDATED_EVENT, (): Msg => ({
            _tag: 'PageOutdated',
          })),
        ]),
    // A window made as narrow as a phone, or wider, or less motion asked
    // for
    screenChanges((screen): Msg => ({
      _tag: 'Layout',
      msg: { _tag: 'ScreenChanged', screen },
    })),
    // A sheet of a dialog follows a drag of its own
    overlaySubscriptions<Dialog, never>(model.dialog).map((msg): Msg => ({
      _tag: 'DialogOverlay',
      msg,
    })),
    // The back and forward of the browser (the writes of the page itself
    // fire no popstate)
    windowEvents.on('popstate', (): Msg => ({
      _tag: 'UrlChanged',
      appUrl: decodeAppUrl(window.location.search),
    })),
    model.sync._tag === 'KeyOn' &&
    model.load._tag === 'Ready' &&
    !model.outdated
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
    dialogOf(model) !== null ||
    menuOf(model) !== null ||
    openFloatingOf(model.layout).length > 0 ||
    floatingSidesOf(model.layout).length > 0
      ? documentEvents.on('keydown', (event): Msg =>
          event.key !== 'Escape'
            ? { _tag: 'NoOp' }
            : dialogOf(model) !== null
              ? { _tag: 'CloseDialog' }
              : menuOf(model) !== null
                ? { _tag: 'CloseMenu' }
                : { _tag: 'Layout', msg: { _tag: 'CloseTopFloating' } },
        )
      : Sub.none(),
    // A press outside the menu (and its button) closes it
    menuOf(model) !== null && dialogOf(model) === null
      ? documentEvents.on('pointerdown', (event): Msg =>
          event.target instanceof Element &&
          event.target.closest('[data-menu]') !== null
            ? { _tag: 'NoOp' }
            : { _tag: 'CloseMenu' },
        )
      : Sub.none(),
    // A press outside the floating panels (and their icons) closes them
    (openFloatingOf(model.layout).length > 0 ||
      floatingSidesOf(model.layout).length > 0) &&
    dialogOf(model) === null
      ? documentEvents.on('pointerdown', (event): Msg =>
          event.target instanceof Element &&
          event.target.closest('[data-floating]') !== null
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
