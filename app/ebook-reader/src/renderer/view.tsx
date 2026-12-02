/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as Drawer from '@rinn7e/tea-cup-drawer'
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import {
  IconAlertCircle,
  IconBook,
  IconBooks,
  IconList,
  IconX,
} from '@tabler/icons-react'
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import { Fragment } from 'react'
import {
  type FloatingPanel,
  type LayoutMsg,
  isFocused,
  pageTitleId,
  screenOf,
  slidingFloatingOf,
  slidingPagesOf,
  topBarStateOf,
} from 'reader-ui/layout/layout'
import {
  type DragHandle,
  type PanelLabel,
  type PhoneBarMsg,
  type PhoneBarProps,
  TopBarMemo,
  type TopBarMsg,
  dialogView,
  pageView,
  panelsView,
} from 'reader-ui/layout/view'
import { type OverlayMsg, isOverlayClosed } from 'reader-ui/overlay/overlay'
import { overlayView } from 'reader-ui/overlay/view'
import { type SettingsButton } from 'reader-ui/profile/view'
import {
  ReadingSettingsMemo,
  ReadingSettingsPropsEq,
} from 'reader-ui/settings/view'
import { SCROLLBAR_SMALL } from 'reader-ui/style'
import { ToastMemo } from 'reader-ui/toast/view'
import { type Dispatcher } from 'tea-cup-fp'

import { ActionsDrawerMemo } from './actions'
import { APP_NAME, HISTORY_KEY, LAYOUT, type Panel, TITLE_BAR } from './app'
import {
  DialogMemo,
  type DialogShown,
  DialogShownEq,
  dialogShown,
} from './dialog'
import { logoView } from './logo'
import { BooksPanelMemo, booksPanelProps } from './panel/books'
import {
  ReaderPanelMemo,
  type ReaderPanelProps,
  ReaderPanelPropsEq,
  readerPanelProps,
} from './panel/reader'
import { TocPanelMemo, TocPanelPropsEq, tocPanelProps } from './panel/toc'
import {
  ChapterProgressMemo,
  type ChapterProgressProps,
  ChapterProgressPropsEq,
  chapterProgressProps,
} from './progress'
import { BUTTON, ICON_BUTTON } from './style'
import { type Dialog, DialogEq, type Model, type Msg, dialogOf } from './type'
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

// A page of a phone is dragged by itself, not by the header of its panel
const NO_DRAG: DragHandle = { draggable: false }

const READING_TITLE = 'Reading settings'

// The reader page of a phone: the Reader panel, and the progress of its
// chapter over its bottom, which slides with the page
interface ReaderPage {
  reader: ReaderPanelProps
  progress: ChapterProgressProps | null
}

const ReaderPageEq: EqClass.Eq<ReaderPage> = EqClass.struct<ReaderPage>({
  reader: ReaderPanelPropsEq,
  progress: NullableEq(ChapterProgressPropsEq),
})

// The bar of a page of a phone, which its panel draws with its header as
// bars that hide while it scrolls (`pageBarsView`): back, but on the
// library, the first page, the name of the page, the search and the
// settings, in the color of the page
const phoneBarOf = (
  model: Model,
  dispatch: Dispatcher<Msg>,
  settings: SettingsButton,
  page: Panel | FloatingPanel,
  title: string,
  back: boolean,
): PhoneBarProps => ({
  page,
  title,
  back,
  searchOpen: dialogOf(model)?._tag === 'Search',
  settings,
  onPage: true,
  dispatch: (msg: PhoneBarMsg) => {
    switch (msg._tag) {
      case 'Back':
        return dispatch({ _tag: 'Layout', msg: { _tag: 'PhoneBack' } })
      case 'OpenSearch':
        return dispatch({ _tag: 'OpenSearch' })
      case 'OpenSettings':
        return dispatch({
          _tag: 'OpenDialog',
          dialog: { _tag: 'Settings', tab: 'profile' },
        })
    }
  },
})

// The pages that slide in on a phone over the library, each with a bar
// that goes back and names it: the table of contents and the reader; and
// the reading settings, a sheet from the bottom over the reader, as tall
// as its controls, so the chapter shows each change as it is made
const phonePagesView = (
  model: Model,
  dispatch: Dispatcher<Msg>,
  settings: SettingsButton,
) => {
  const barOf = (page: Panel | FloatingPanel, title: string) =>
    phoneBarOf(model, dispatch, settings, page, title, true)
  const pageDispatch = (name: Panel) => (msg: OverlayMsg<Panel>) =>
    dispatch({ _tag: 'Layout', msg: { _tag: 'PageMsg', name, msg } })
  return (
    <>
      {slidingPagesOf(model.layout).map((page) => {
        switch (page.name) {
          // The first panel is the layout itself
          case 'books':
            return null
          case 'toc':
            return (
              <Fragment key={page.name}>
                {pageView({
                  page,
                  dispatch: pageDispatch(page.name),
                  // The contents draw their bar themselves, with their
                  // header, as bars that hide while they scroll
                  parent: tocPanelProps(
                    model,
                    NO_DRAG,
                    dispatch,
                    barOf('toc', PANEL_LABELS.toc.label),
                  ),
                  parentEq: TocPanelPropsEq,
                  render: (shown) => <TocPanelMemo {...shown} />,
                })}
              </Fragment>
            )
          case 'content':
            return (
              <Fragment key={page.name}>
                {pageView({
                  page,
                  dispatch: pageDispatch(page.name),
                  // The reader draws its bar itself, with its header, as
                  // bars that hide while reading
                  parent: {
                    reader: readerPanelProps(
                      model,
                      NO_DRAG,
                      dispatch,
                      barOf('content', PANEL_LABELS.content.label),
                    ),
                    progress: chapterProgressProps(model, true),
                  },
                  parentEq: ReaderPageEq,
                  render: ({ reader, progress }) => (
                    <>
                      <ReaderPanelMemo {...reader} />
                      {progress !== null && (
                        <ChapterProgressMemo {...progress} />
                      )}
                    </>
                  ),
                })}
              </Fragment>
            )
        }
      })}
      {slidingFloatingOf(model.layout).map((page) => (
        <Fragment key={page.name}>
          {pageView({
            page,
            dispatch: (msg) =>
              dispatch({
                _tag: 'Layout',
                msg: { _tag: 'FloatingMsg', name: page.name, msg },
              }),
            parent: {
              reading: model.reading,
              focused: isFocused(model.layout),
              dispatch: (msg) => dispatch({ _tag: 'Reading', msg }),
            },
            parentEq: ReadingSettingsPropsEq,
            render: (shown) => (
              <div className='flex min-h-0 flex-col gap-4 px-5 pb-2'>
                {/* Names the sheet (`aria-labelledby` of its overlay), as
                    tall as a button there, as the title of a sheet is */}
                <h2
                  id={pageTitleId(page.name)}
                  className='text-center font-semibold max-md:leading-[44px]'
                >
                  {READING_TITLE}
                </h2>
                {/* Past about half the screen it scrolls inside itself,
                    so the chapter stays in sight above it */}
                <div
                  className={clsx(
                    'flex max-h-[50dvh] min-h-0 flex-col gap-3 overflow-y-auto',
                    SCROLLBAR_SMALL,
                  )}
                >
                  <ReadingSettingsMemo {...shown} />
                </div>
              </div>
            ),
          })}
        </Fragment>
      ))}
    </>
  )
}

export const appView = ({ model, dispatch }: Props) => {
  const layoutDispatch = (msg: LayoutMsg<Panel>) =>
    dispatch({ _tag: 'Layout', msg })
  const topBarDispatch = (msg: TopBarMsg<Panel>) => {
    switch (msg._tag) {
      case 'Layout':
      case 'MoveInHistory':
        return dispatch(msg)
      case 'OpenSearch':
        return dispatch({ _tag: 'OpenSearch' })
      case 'OpenSettings':
        return dispatch({
          _tag: 'OpenDialog',
          dialog: { _tag: 'Settings', tab: 'profile' },
        })
    }
  }
  const settings: SettingsButton = {
    profile: model.profile,
    appName: APP_NAME,
    title: SETTINGS_TITLE,
    open: dialogOf(model)?._tag === 'Settings',
  }
  // On a phone the library is the first page, which draws its own bar
  const phone = screenOf(model.layout).phone
  return (
    <div className='flex h-full flex-col'>
      {!phone && (
        <TopBarMemo
          bar={topBarStateOf(model.layout, LAYOUT)}
          config={LAYOUT}
          labels={PANEL_LABELS}
          logo={LOGO}
          searchOpen={dialogOf(model)?._tag === 'Search'}
          settings={settings}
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
      )}
      {model.notice !== null && (
        <div
          role='status'
          // On a phone it stays at the bottom of the screen, above the
          // pages that slide over the library, and under a sheet, whose
          // buttons are there
          className={clsx(
            'bg-theme-panel border-theme-line flex items-center gap-2 border-b px-4 py-2 text-xs max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:border-t max-md:border-b-0 max-md:pb-[max(env(safe-area-inset-bottom),0.5rem)]',
            isOverlayClosed(model.dialog) &&
              !Drawer.isOpen(model.actions.animate)
              ? 'max-md:z-[60]'
              : 'max-md:z-40',
          )}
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
      <ToastMemo {...model.toast} />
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
                // On a phone the library draws its bar itself, with its
                // header, as bars that hide while it scrolls
                return (
                  <BooksPanelMemo
                    {...booksPanelProps(
                      model,
                      handle,
                      dispatch,
                      phone
                        ? phoneBarOf(
                            model,
                            dispatch,
                            settings,
                            'books',
                            PANEL_LABELS.books.label,
                            false,
                          )
                        : null,
                    )}
                  />
                )
              case 'toc':
                return (
                  <TocPanelMemo {...tocPanelProps(model, handle, dispatch)} />
                )
              case 'content': {
                const progress = chapterProgressProps(model, false)
                return (
                  <>
                    <ReaderPanelMemo
                      {...readerPanelProps(model, handle, dispatch)}
                    />
                    {progress !== null && <ChapterProgressMemo {...progress} />}
                  </>
                )
              }
            }
          },
        })}
      </div>
      {phonePagesView(model, dispatch, settings)}
      {/* A dialog on a desktop, a sheet from the bottom on a phone */}
      {overlayView<Dialog, never, DialogShown | null>({
        model: model.dialog,
        dispatch: (msg) => dispatch({ _tag: 'DialogOverlay', msg }),
        itemEq: DialogEq,
        parent: dialogShown(model),
        parentEq: NullableEq(DialogShownEq),
        render: (_dialog, surface, _send, shown) =>
          shown === null ? null : (
            <DialogMemo dialog={shown} surface={surface} dispatch={dispatch} />
          ),
      })}
      {/* The actions of a row on a device with no hover, from a long press */}
      <ActionsDrawerMemo
        model={model.actions}
        dispatch={(msg) => dispatch({ _tag: 'Actions', msg })}
      />
    </div>
  )
}
