/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { DocumentEvents, WindowEvents } from 'react-tea-cup'
import { floatingSidesOf } from 'reader-ui/layout/layout'
import { Sub } from 'tea-cup-fp'

import { CURRENT_SCHEMA_VERSION, STORAGE_PREFIX } from './storage/schema'
import { type Model, type Msg } from './type'

const documentEvents = new DocumentEvents<Msg>()
const windowEvents = new WindowEvents<Msg>()

// Escape closes the dialog, else the floating panel on top, and a press
// outside the floating panels closes them; while a divider is dragged, the
// pointer resizes its panel. Books dropped on the window are added, and
// the library is looked at again when the window comes back
export const subscriptions = (model: Model): Sub<Msg> =>
  Sub.batch([
    // A newer release in another window migrated the stored settings
    model.outdated
      ? Sub.none()
      : windowEvents.on('storage', (event): Msg =>
          event.key === `${STORAGE_PREFIX}schema` &&
          event.newValue !== null &&
          event.newValue !== String(CURRENT_SCHEMA_VERSION)
            ? { _tag: 'PageOutdated' }
            : { _tag: 'NoOp' },
        ),
    // Books put in a library folder outside the app show when it comes back
    windowEvents.on('focus', (): Msg => ({ _tag: 'Rescan' })),
    // A file dragged over the window would otherwise open in it
    documentEvents.on('dragover', (event): Msg => {
      event.preventDefault()
      return { _tag: 'NoOp' }
    }),
    documentEvents.on('drop', (event): Msg => {
      event.preventDefault()
      const files = Array.from(event.dataTransfer?.files ?? [])
      return files.length === 0
        ? { _tag: 'NoOp' }
        : { _tag: 'FilesDropped', files }
    }),
    model.dialog !== null ||
    model.layout.floating.length > 0 ||
    floatingSidesOf(model.layout).length > 0
      ? documentEvents.on('keydown', (event): Msg =>
          event.key !== 'Escape'
            ? { _tag: 'NoOp' }
            : model.dialog !== null
              ? { _tag: 'CloseDialog' }
              : { _tag: 'Layout', msg: { _tag: 'CloseTopFloating' } },
        )
      : Sub.none(),
    (model.layout.floating.length > 0 ||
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
