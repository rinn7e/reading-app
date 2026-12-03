/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import {
  IconArticle,
  IconListDetails,
  IconRefresh,
  IconRss,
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
import { overlayView } from 'reader-ui/overlay/view'
import { ToastMemo } from 'reader-ui/toast/view'
import { shownTooltipOf, tooltipIdOf } from 'reader-ui/tooltip/tooltip'
import { TooltipMemo, TooltipProvider } from 'reader-ui/tooltip/view'
import { type Dispatcher } from 'tea-cup-fp'

import { APP_NAME, LAYOUT, type NormalPanel } from './app'
import {
  DialogMemo,
  type DialogShown,
  DialogShownEq,
  dialogShown,
} from './dialog'
import { logoView } from './logo'
import { ArticlesPanelMemo, articlesPanelProps } from './panel/articles'
import { FeedsPanelMemo, feedsPanelProps } from './panel/feeds'
import { ReaderPanelMemo, readerPanelProps } from './panel/reader'
import { BUTTON } from './style'
import { type Dialog, DialogEq, type Model, type Msg, dialogOf } from './type'

// The page: the top bar, the panels and the dialog open, each a memo
// component (`doc/code-convention.md`, section Views), with the props
// worked out here from the model, so a message redraws only what it
// changes

interface Props {
  model: Model
  dispatch: Dispatcher<Msg>
}

// Made once: the top bar compares them as they are (`EqSame`)
const PANEL_LABELS: Record<NormalPanel, PanelLabel> = {
  feeds: { label: 'Feeds', icon: <IconRss size='1rem' /> },
  articles: { label: 'Articles', icon: <IconListDetails size='1rem' /> },
  content: { label: 'Reader', icon: <IconArticle size='1rem' /> },
}
const LOGO = logoView()

const SETTINGS_TITLE =
  'Profile, import and export, sync, and customize the look'

export const appView = ({ model, dispatch }: Props) => {
  const layoutDispatch = (msg: LayoutMsg<NormalPanel>) =>
    dispatch({ _tag: 'Layout', msg })
  const topBarDispatch = (msg: TopBarMsg<NormalPanel>) => {
    switch (msg._tag) {
      case 'Layout':
        return dispatch(msg)
      case 'OpenSearch':
        return dispatch({ _tag: 'OpenDialog', dialog: { _tag: 'Search' } })
      case 'OpenSettings':
        return dispatch({
          _tag: 'OpenDialog',
          dialog: { _tag: 'Settings', tab: 'profile' },
        })
      // A browser tab has its own back and forward (`navigation` none)
      case 'MoveInHistory':
        return undefined
    }
  }
  return (
    // The triggers of the tooltips send through the root `dispatch`
    <TooltipProvider dispatch={dispatch} openId={tooltipIdOf(model.tooltip)}>
      <div className='flex h-full flex-col'>
        <TopBarMemo
          bar={topBarStateOf(model.layout, LAYOUT)}
          config={LAYOUT}
          labels={PANEL_LABELS}
          logo={LOGO}
          searchOpen={dialogOf(model)?._tag === 'Search'}
          settings={{
            profile: model.profile,
            appName: APP_NAME,
            title: SETTINGS_TITLE,
            open: dialogOf(model)?._tag === 'Settings',
          }}
          navigation={null}
          titleBar={null}
          dispatch={topBarDispatch}
        />
        {model.outdated &&
          dialogView({
            title: 'This page is out of date',
            description:
              'The reader was updated, or this device was cleared, in another tab. Reload to keep going: until then, nothing more is saved here.',
            // It cannot be closed: the page is of no more use until reloaded
            onClose: () => undefined,
            actions: (
              <button
                type='button'
                autoFocus
                onClick={() => dispatch({ _tag: 'ReloadPage' })}
                className={BUTTON}
              >
                <IconRefresh size='0.875rem' />
                Reload
              </button>
            ),
          })}
        {model.notice !== null && (
          <div
            role='status'
            className='bg-theme-panel border-theme-line flex items-center gap-2 border-b px-4 py-2 text-xs'
          >
            <span className='flex-1'>{model.notice}</span>
            <button
              type='button'
              aria-label='Close'
              onClick={() => dispatch({ _tag: 'CloseNotice' })}
              className='hover:bg-theme-hover rounded p-0.5'
            >
              <IconX size='0.75rem' />
            </button>
          </div>
        )}
        <ToastMemo {...model.toast} />
        <div className='relative min-h-0 flex-1'>
          {panelsView({
            model: model.layout,
            dispatch: layoutDispatch,
            config: LAYOUT,
            render: (panel, handle) =>
              panel === 'feeds' ? (
                <FeedsPanelMemo {...feedsPanelProps(model, handle, dispatch)} />
              ) : panel === 'articles' ? (
                <ArticlesPanelMemo
                  {...articlesPanelProps(model, handle, dispatch)}
                />
              ) : (
                <ReaderPanelMemo
                  {...readerPanelProps(model, handle, dispatch)}
                />
              ),
          })}
        </div>
        {/* A dialog on a desktop, a sheet from the bottom on a phone */}
        {overlayView<Dialog, never, DialogShown | null>({
          model: model.dialog,
          dispatch: (msg) => dispatch({ _tag: 'DialogOverlay', msg }),
          itemEq: DialogEq,
          parent: dialogShown(model),
          parentEq: NullableEq(DialogShownEq),
          render: (_dialog, surface, _send, shown) =>
            shown === null ? null : (
              <DialogMemo
                dialog={shown}
                surface={surface}
                dispatch={dispatch}
              />
            ),
        })}
        <TooltipMemo tooltip={shownTooltipOf(model.tooltip)} />
      </div>
    </TooltipProvider>
  )
}
