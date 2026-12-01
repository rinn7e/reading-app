/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
  IconAlertCircle,
  IconBook,
  IconBooks,
  IconList,
  IconX,
} from '@tabler/icons-react'
import { type LayoutMsg, topBarStateOf } from 'reader-ui/layout/layout'
import {
  type PanelLabel,
  TopBarMemo,
  type TopBarMsg,
  dialogView,
  panelsView,
} from 'reader-ui/layout/view'
import { type Dispatcher } from 'tea-cup-fp'

import { ActionsDrawerMemo } from './actions'
import { APP_NAME, HISTORY_KEY, LAYOUT, type Panel, TITLE_BAR } from './app'
import { DialogMemo, dialogShown } from './dialog'
import { logoView } from './logo'
import { BooksPanelMemo, booksPanelProps } from './panel/books'
import { ReaderPanelMemo, readerPanelProps } from './panel/reader'
import { TocPanelMemo, tocPanelProps } from './panel/toc'
import { BUTTON, ICON_BUTTON } from './style'
import { type Model, type Msg } from './type'
import { canGoBack, canGoForward } from './url'

// The window: the top bar, the panels and the dialog open, each a memo
// component (`doc/code-convention.md`, section Views), with the props
// worked out here from the model, so a message redraws only what it
// changes

interface Props {
  model: Model
  dispatch: Dispatcher<Msg>
}

// Made once: the top bar compares them as they are (`EqSame`)
const PANEL_LABELS: Record<Panel, PanelLabel> = {
  books: { label: 'Books', icon: <IconBooks size='1rem' /> },
  content: { label: 'Reader', icon: <IconBook size='1rem' /> },
  toc: { label: 'Table of contents', icon: <IconList size='1rem' /> },
}
const LOGO = logoView()

const SETTINGS_TITLE =
  'Settings: profile and sync, library folders, and customize the look'

export const appView = ({ model, dispatch }: Props) => {
  const layoutDispatch = (msg: LayoutMsg<Panel>) =>
    dispatch({ _tag: 'Layout', msg })
  const topBarDispatch = (msg: TopBarMsg<Panel>) => {
    switch (msg._tag) {
      case 'Layout':
      case 'MoveInHistory':
        return dispatch(msg)
      case 'OpenSettings':
        return dispatch({
          _tag: 'OpenDialog',
          dialog: { _tag: 'Settings', tab: 'profile' },
        })
    }
  }
  const dialog = dialogShown(model)
  return (
    <div className='flex h-full flex-col'>
      <TopBarMemo
        bar={topBarStateOf(model.layout)}
        config={LAYOUT}
        labels={PANEL_LABELS}
        logo={LOGO}
        settings={{
          profile: model.profile,
          appName: APP_NAME,
          title: SETTINGS_TITLE,
          open: model.dialog?._tag === 'Settings',
        }}
        // Back and forward through the history of the window, as Command [
        // and ] and the side buttons of a mouse do, each disabled with no
        // entry that way
        navigation={{
          canBack: canGoBack(model.history),
          canForward: canGoForward(model.history),
          backTitle: `Back (${HISTORY_KEY} [)`,
          forwardTitle: `Forward (${HISTORY_KEY} ])`,
        }}
        titleBar={TITLE_BAR ?? null}
        dispatch={topBarDispatch}
      />
      {model.notice !== null && (
        <div
          role='status'
          className='bg-theme-panel border-theme-line flex items-center gap-2 border-b px-4 py-2 text-xs'
        >
          <IconAlertCircle size='0.875rem' className='text-theme-danger' />
          <span className='flex-1'>{model.notice}</span>
          <button
            type='button'
            aria-label='Close the notice'
            onClick={() => dispatch({ _tag: 'CloseNotice' })}
            className={ICON_BUTTON}
          >
            <IconX size='0.75rem' />
          </button>
        </div>
      )}
      {model.outdated &&
        dialogView({
          title: 'This window is out of date',
          description:
            'The reader was updated, or this device was cleared, in another window. Reload to keep going: until then, nothing more is saved here.',
          onClose: () => undefined,
          actions: (
            <button
              type='button'
              autoFocus
              onClick={() => dispatch({ _tag: 'ReloadPage' })}
              className={BUTTON}
            >
              Reload
            </button>
          ),
        })}
      <div className='relative min-h-0 flex-1'>
        {panelsView({
          model: model.layout,
          dispatch: layoutDispatch,
          config: LAYOUT,
          render: (panel, handle) => {
            switch (panel) {
              case 'books':
                return (
                  <BooksPanelMemo
                    {...booksPanelProps(model, handle, dispatch)}
                  />
                )
              case 'toc':
                return (
                  <TocPanelMemo {...tocPanelProps(model, handle, dispatch)} />
                )
              case 'content':
                return (
                  <ReaderPanelMemo
                    {...readerPanelProps(model, handle, dispatch)}
                  />
                )
            }
          },
        })}
      </div>
      {dialog !== null && <DialogMemo dialog={dialog} dispatch={dispatch} />}
      {/* The actions of a row on a device with no hover, from a long press */}
      <ActionsDrawerMemo
        model={model.actions}
        dispatch={(msg) => dispatch({ _tag: 'Actions', msg })}
      />
    </div>
  )
}
