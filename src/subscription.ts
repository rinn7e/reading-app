/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { DocumentEvents } from 'react-tea-cup'
import { Sub } from 'tea-cup-fp'

import { type Model, type Msg } from './type'

const documentEvents = new DocumentEvents<Msg>()

// Escape closes the dialog, else the floating panel on top, else leaves
// focus, and a press
// outside the floating panels closes them; while a divider is dragged, the
// pointer resizes its panel
export const subscriptions = (model: Model): Sub<Msg> =>
  Sub.batch([
    model.dialog !== null ||
    model.layout.floating.length > 0 ||
    model.layout.focused
      ? documentEvents.on('keydown', (event): Msg =>
          event.key !== 'Escape'
            ? { _tag: 'NoOp' }
            : model.dialog !== null
              ? { _tag: 'CloseDialog' }
              : model.layout.floating.length > 0
                ? { _tag: 'Layout', msg: { _tag: 'CloseTopFloating' } }
                : { _tag: 'Layout', msg: { _tag: 'ToggleFocus' } },
        )
      : Sub.none(),
    // A press outside the floating panels (and their icons) closes them
    model.layout.floating.length > 0 && model.dialog === null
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
