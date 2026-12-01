/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { DocumentEvents, WindowEvents } from 'react-tea-cup'
import { floatingSidesOf, openFloatingOf } from 'reader-ui/layout/layout'
import { screenChanges } from 'reader-ui/overlay/overlay'
import { Sub, Time } from 'tea-cup-fp'

import { PAGE_OUTDATED_EVENT } from './storage/db'
import { CURRENT_SCHEMA_VERSION, SCHEMA_KEY } from './storage/schema'
import { type Model, type Msg } from './type'
import { SYNC_EVERY_MS, menuOf } from './update'
import { decodeAppUrl } from './url'

const documentEvents = new DocumentEvents<Msg>()
const windowEvents = new WindowEvents<Msg>()

// Escape closes the dialog, else the menu of the Feeds panel, else the
// floating panel on top, and a press outside the menu or the floating panels
// closes them; while a divider is dragged, the
// pointer resizes its panel. With sync on, the changes of the other devices
// come in now and then, and when the page comes back
export const subscriptions = (model: Model): Sub<Msg> =>
  Sub.batch([
    // A newer release in another tab migrated the stored settings, or
    // needs the database, or another tab cleared this device (Log out,
    // Delete account, which remove the format): this page is out of date
    model.outdated
      ? Sub.none()
      : Sub.batch([
          windowEvents.on('storage', (event): Msg =>
            event.key === SCHEMA_KEY &&
            event.newValue !== String(CURRENT_SCHEMA_VERSION)
              ? { _tag: 'PageOutdated' }
              : { _tag: 'NoOp' },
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
    model.dialog !== null ||
    menuOf(model) !== null ||
    openFloatingOf(model.layout).length > 0 ||
    floatingSidesOf(model.layout).length > 0
      ? documentEvents.on('keydown', (event): Msg =>
          event.key !== 'Escape'
            ? { _tag: 'NoOp' }
            : model.dialog !== null
              ? { _tag: 'CloseDialog' }
              : menuOf(model) !== null
                ? { _tag: 'CloseMenu' }
                : { _tag: 'Layout', msg: { _tag: 'CloseTopFloating' } },
        )
      : Sub.none(),
    // A press outside the menu (and its button) closes it
    menuOf(model) !== null && model.dialog === null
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
    model.dialog === null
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
