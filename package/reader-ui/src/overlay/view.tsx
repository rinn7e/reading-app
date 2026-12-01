/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as Drawer from '@rinn7e/tea-cup-drawer'
import { DrawerMemo, drawerHandleView } from '@rinn7e/tea-cup-drawer/component'
// The look of the drawer the overlays move on: without it a sheet is laid
// out under the page instead of over it
import '@rinn7e/tea-cup-drawer/drawer.css'
import type * as EqClass from 'fp-ts/Eq'
import { type ReactNode } from 'react'
import { type Dispatcher } from 'tea-cup-fp'

import {
  DESKTOP,
  type OverlayModel,
  type OverlayMsg,
  type Surface,
  drawerConfigOf,
} from './overlay'

export interface OverlayViewProps<Item, ItemMsg, Parent> {
  model: OverlayModel<Item>
  dispatch: Dispatcher<OverlayMsg<Item, ItemMsg>>
  itemEq: EqClass.Eq<Item>
  // What the content shows of the owner, compared with `parentEq`
  parent: Parent
  parentEq: EqClass.Eq<Parent>
  // The content, from its arguments only: the payload, the surface it is
  // drawn on (a dialog frames itself, a sheet does not), a dispatch for its
  // messages, which reach the owner with the key of the payload, and
  // `parent`
  render: (
    item: Item,
    surface: Surface,
    contentDispatch: Dispatcher<ItemMsg>,
    parent: Parent,
  ) => ReactNode
}

// A view helper, not a memo component: `render` is a render function no
// `Eq` can compare. The drawer is the memo (`DrawerMemo`, over the model
// and `parent`), and a dialog draws a memo component of the owner. An
// overlay in place draws nothing: the owner shows it in its layout
export const overlayView = <Item, ItemMsg, Parent>({
  model,
  dispatch,
  itemEq,
  parent,
  parentEq,
  render,
}: OverlayViewProps<Item, ItemMsg, Parent>): ReactNode => {
  const shown = model.shown
  if (shown._tag === 'Fixed') {
    return shown.surface === 'Dialog'
      ? render(
          shown.item,
          'Dialog',
          (msg) =>
            dispatch({
              _tag: 'ContentMsg',
              key: model.config.key(shown.item),
              msg,
            }),
          parent,
        )
      : null
  }
  const drawerDispatch = (msg: Drawer.Msg<Item, ItemMsg>) =>
    dispatch({ _tag: 'DrawerMsg', msg })
  // Once closed, a closed drawer stays mounted, so the drawer sees itself
  // close and gives the focus back once
  const drawer =
    shown._tag === 'Drawer'
      ? shown.drawer
      : Drawer.defaultModel(drawerConfigOf(model.config, 'SidePage', DESKTOP))
  const surface = shown._tag === 'Drawer' ? shown.surface : 'SidePage'
  return (
    <DrawerMemo<Item, ItemMsg, Parent>
      model={drawer}
      dispatch={drawerDispatch}
      itemEq={itemEq}
      parent={parent}
      parentEq={parentEq}
      renderContent={(item, contentDispatch, drawn) => (
        <>
          {surface === 'BottomSheet' &&
            drawerHandleView(drawer.config, drawerDispatch)}
          {render(item, surface, contentDispatch, drawn)}
        </>
      )}
    />
  )
}
