/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways, NullableEq, UndefinableEq } from '@rinn7e/tea-cup-prelude'
import {
  IconChevronLeft,
  IconChevronRight,
  IconFocusCentered,
  IconLock,
  IconLockOpen,
  IconX,
} from '@tabler/icons-react'
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import * as R from 'fp-ts/Record'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { memo } from 'react'
import { type Dispatcher } from 'tea-cup-fp'

import { type OverlayMsg, type Surface } from '../overlay/overlay'
import { overlayView } from '../overlay/view'
import {
  type SettingsButton,
  SettingsButtonEq,
  profileSettingsButtonView,
} from '../profile/view'
import { searchButtonView } from '../search/view'
import { SCROLLBAR_SMALL } from '../style'
import { TooltipTrigger, tip } from '../tooltip/view'
import {
  type LayoutConfig,
  LayoutConfigEq,
  type LayoutModel,
  type LayoutMsg,
  type Page,
  type TopBarState,
  TopBarStateEq,
  floatingSidesOf,
  growingPanel,
  isFocused,
  pageTitleId,
  phoneInPlaceOf,
  shownPanels,
  sideOf,
  slidingPagesOf,
  topBarStateOf,
} from './layout'

// The same object: for a React element made once, at the top of a module
// of the app (the icons of the panels, the logo), which no `Eq` can look
// into
export const EqSame: EqClass.Eq<unknown> = EqClass.eqStrict

// What a panel shows in the top bar: its name and icon
export interface PanelLabel {
  label: string
  // Made once, at the top of the module of the app (`EqSame`)
  icon: React.ReactNode
}

export const PanelLabelEq: EqClass.Eq<PanelLabel> = EqClass.struct<PanelLabel>({
  label: S.Eq,
  icon: EqSame,
})

interface LayoutProps<P extends string> {
  model: LayoutModel<P>
  dispatch: Dispatcher<LayoutMsg<P>>
  config: LayoutConfig<P>
}

// The buttons of the top bar read only what it shows of the layout
interface BarProps<P extends string> {
  bar: TopBarState<P>
  dispatch: Dispatcher<LayoutMsg<P>>
  config: LayoutConfig<P>
}

// Every icon of the top bar has the same two looks: a solid dark square
// while its panel shows (normal or floating), a plain icon while it is
// hidden
const ICON =
  'flex h-8 w-8 items-center justify-center rounded-md border border-transparent'

const iconState = (shown: boolean) =>
  shown
    ? 'bg-theme-accent text-theme-bg'
    : 'text-theme-text-main hover:bg-theme-hover'

// The icon of a normal panel: a click shows or hides it, a drag onto
// another icon moves the panel to its place, and Alt with an arrow key moves
// it one place, unless the layout is locked
const normalIconView = <P extends string>({
  bar: model,
  dispatch,
  config,
  panel,
  label,
}: BarProps<P> & { panel: P; label: PanelLabel }) => {
  // In focus the reader always shows, and the others while they float
  const shown = isFocused(model)
    ? panel === config.content || floatingSidesOf(model).includes(panel)
    : !model.hidden.includes(panel)
  return (
    <TooltipTrigger
      key={panel}
      id={`top-bar:${panel}`}
      content={tip(
        `${shown ? 'Hide' : 'Show'} ${label.label}`,
        model.locked ? null : 'Drag it to move the panel',
      )}
    >
      <button
        type='button'
        draggable={!model.locked && !isFocused(model)}
        aria-pressed={shown}
        // In focus it toggles a floating panel, so it is not a press outside
        data-floating={isFocused(model) ? '' : undefined}
        aria-label={label.label}
        onClick={() => dispatch({ _tag: 'TogglePanel', panel })}
        onKeyDown={(event) => {
          if (
            event.altKey &&
            (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
          ) {
            event.preventDefault()
            dispatch({
              _tag: 'MoveBy',
              panel,
              step: event.key === 'ArrowLeft' ? -1 : 1,
            })
          }
        }}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = 'move'
          // Firefox starts a drag only with some data
          event.dataTransfer.setData('text/plain', panel)
          dispatch({ _tag: 'DragStart', panel })
        }}
        onDragOver={(event) => {
          if (model.dragging !== null && model.dragging !== panel) {
            event.preventDefault()
          }
        }}
        onDrop={(event) => {
          event.preventDefault()
          dispatch({ _tag: 'DropOn', panel })
        }}
        onDragEnd={() => dispatch({ _tag: 'DragEnd' })}
        className={clsx(
          ICON,
          iconState(shown),
          model.dragging === panel && 'opacity-60',
        )}
      >
        {label.icon}
      </button>
    </TooltipTrigger>
  )
}

// The lock of the layout: while it is locked (a solid square, like a panel
// shown) no panel is dragged to another place or resized
const lockView = <P extends string>({ bar: model, dispatch }: BarProps<P>) => (
  <TooltipTrigger
    id='top-bar:lock'
    content={
      model.locked
        ? tip('Unlock the layout', 'It is locked: no panel is moved or resized')
        : tip('Lock the layout', 'So no panel is moved or resized')
    }
  >
    <button
      type='button'
      aria-pressed={model.locked}
      aria-label='Lock the layout'
      onClick={() => dispatch({ _tag: 'ToggleLock' })}
      className={clsx(ICON, iconState(model.locked))}
    >
      {model.locked ? <IconLock size='1rem' /> : <IconLockOpen size='1rem' />}
    </button>
  </TooltipTrigger>
)

// Focus: the reader takes the page, and the other panels float over it
// from their icons
const focusView = <P extends string>({ bar: model, dispatch }: BarProps<P>) => (
  <TooltipTrigger
    id='top-bar:focus'
    content={
      isFocused(model)
        ? tip('Leave focus', 'The panels go back to their places')
        : tip('Focus on the reader', 'The other panels float from their icons')
    }
  >
    <button
      type='button'
      aria-pressed={isFocused(model)}
      aria-label='Focus on the reader'
      onClick={() => dispatch({ _tag: 'ToggleFocus' })}
      className={clsx(ICON, iconState(isFocused(model)))}
    >
      <IconFocusCentered size='1rem' />
    </button>
  </TooltipTrigger>
)

// The top bar. On a desktop its icons follow the order of the panels,
// after the back and forward buttons of `navigation` when an app gives
// them: the icons of the first panels on its left, the icon of the last
// panel first on its right, then the buttons of the layout (focus, lock),
// and the buttons that open a dialog (the settings) always at its right
// end. On a phone it has a back button, the name of the panel shown, and
// those buttons
//
// In a desktop app whose window has no title bar of its own (the ebook
// reader on macOS), the top bar is the title bar: `titleBar` gives it the
// height the window buttons of the system are centred in, and room for
// them on its left; its empty parts then move the window, and a double
// click on them zooms it (`data-tauri-drag-region`), while its buttons and
// the logo stay clickable
export interface TitleBar {
  // The height of the bar in pixels, its border included, so the window
  // buttons stay centred in it whatever the font size of the app
  height: number
  // The room the window buttons take on the left, in pixels
  inset: number
}

interface TopBarSlots<P extends string> {
  labels: Record<P, PanelLabel>
  // The logo of the app, in the middle
  logo: React.ReactNode
  // Buttons of the top bar that open a dialog (the search, the settings),
  // at its right end
  actions?: React.ReactNode
  // Back and forward, for a desktop app whose window has no browser
  // buttons: at the start of the bar, after the window buttons and before
  // the icons of the panels, and never moving the window
  navigation?: React.ReactNode
  titleBar?: TitleBar
}

// The top bar as a view helper, with the slots it holds as React nodes
export const topBarView = <P extends string>({
  model,
  ...rest
}: LayoutProps<P> & TopBarSlots<P>) =>
  topBarFrameView({ bar: topBarStateOf(model, rest.config), ...rest })

const topBarFrameView = <P extends string>({
  bar: model,
  dispatch,
  config,
  labels,
  logo,
  actions,
  navigation,
  titleBar,
}: BarProps<P> & TopBarSlots<P>) => {
  // The icons of every panel but the last on the left, the last on the right
  const last = model.order.length - 1
  const icon = (panel: P) =>
    normalIconView({
      bar: model,
      dispatch,
      config,
      panel,
      label: labels[panel],
    })
  return (
    <header
      className={clsx(
        'bg-theme-panel border-theme-line border-b px-2',
        // On a phone the bar is as tall as its buttons, 44pt
        // (a title bar too, in a window as narrow as a phone)
        titleBar === undefined
          ? 'py-1 max-md:py-0'
          : 'flex flex-col justify-center max-md:h-auto!',
      )}
      style={titleBar === undefined ? undefined : { height: titleBar.height }}
      // Anywhere in the bar but on a button or the logo
      data-tauri-drag-region={titleBar === undefined ? undefined : 'deep'}
    >
      <nav
        aria-label='Panels'
        // Three columns, so the logo stays on the middle of the page however
        // many icons each side holds
        className='grid grid-cols-[1fr_auto_1fr] items-center max-md:hidden'
      >
        <div
          className='flex items-center gap-1'
          // The room of the window buttons is taken in the left column, not
          // the bar, so both side columns keep one width and the logo stays
          // on the middle of the window
          style={
            titleBar === undefined
              ? undefined
              : { paddingLeft: `max(0px, ${titleBar.inset}px - 0.5rem)` }
          }
        >
          {navigation !== undefined && (
            <div
              className='flex items-center gap-0.5 pr-1'
              data-tauri-drag-region={
                titleBar === undefined ? undefined : 'false'
              }
            >
              {navigation}
            </div>
          )}
          {model.order.slice(0, last).map(icon)}
        </div>
        {titleBar === undefined ? (
          logo
        ) : (
          <div data-tauri-drag-region='false'>{logo}</div>
        )}
        <div className='flex items-center justify-end gap-1'>
          {model.order.slice(last).map(icon)}
          {focusView({ bar: model, dispatch, config })}
          {lockView({ bar: model, dispatch, config })}
          {actions}
        </div>
      </nav>
      <div className='md:hidden'>
        {phoneBarView({
          title: labels[model.phoneView].label,
          titleId: undefined,
          onBack:
            model.phoneView === config.panels[0]
              ? undefined
              : () => dispatch({ _tag: 'PhoneBack' }),
          actions,
        })}
      </div>
    </header>
  )
}

// The bar of a phone: back, when there is a page to go back to, the name
// of the page, and the buttons that open a dialog
export const phoneBarView = ({
  title,
  titleId,
  onBack,
  actions,
}: {
  title: string
  // The id of the title, which names the page it heads
  titleId: string | undefined
  onBack: (() => void) | undefined
  actions: React.ReactNode
}) => (
  <div className='grid grid-cols-[1fr_auto_1fr] items-center'>
    <div className='flex'>
      {onBack !== undefined && (
        <button
          type='button'
          onClick={onBack}
          className='hover:bg-theme-hover flex items-center gap-1 rounded-md py-1.5 pr-2 pl-1 text-sm'
        >
          <IconChevronLeft size='1rem' />
          Back
        </button>
      )}
    </div>
    <span id={titleId} className='truncate text-sm font-semibold'>
      {title}
    </span>
    <div className='flex justify-end gap-1'>{actions}</div>
  </div>
)

// What the bar at the top of a page of a phone sends: back, or the press on
// the search or the settings button
export type PhoneBarMsg =
  { _tag: 'Back' } | { _tag: 'OpenSearch' } | { _tag: 'OpenSettings' }

// The bar at the top of a page that slides in on a phone, as the top bar
// heads the page under it: back, which a page that slides in always has,
// the name of the page, which names it, and the settings
export interface PhoneBarProps {
  // The page: a panel or a floating panel
  page: string
  title: string
  // Back, to the page under it: none on the first page, which an app may
  // draw with this bar too (the library of the ebook reader, whose bars
  // hide while it scrolls)
  back: boolean
  // Whether the search dialog is open
  searchOpen: boolean
  settings: SettingsButton
  // Drawn in the color of the page with no line of its own, as bars that
  // float over a text with a header under them (the reader of the ebook
  // reader); else in the color of the panels, with its line
  onPage: boolean
  dispatch: Dispatcher<PhoneBarMsg>
}

export const PhoneBarPropsEq: EqClass.Eq<PhoneBarProps> =
  EqClass.struct<PhoneBarProps>({
    page: S.Eq,
    title: S.Eq,
    back: B.Eq,
    searchOpen: B.Eq,
    settings: SettingsButtonEq,
    onPage: B.Eq,
    dispatch: EqAlways,
  })

const PhoneBarView = ({
  page,
  title,
  back,
  searchOpen,
  settings,
  onPage,
  dispatch,
}: PhoneBarProps) => (
  <header
    className={clsx(
      'px-2 py-1 max-md:py-0',
      onPage ? 'bg-theme-bg' : 'bg-theme-panel border-theme-line border-b',
    )}
  >
    {phoneBarView({
      title,
      titleId: pageTitleId(page),
      onBack: back ? () => dispatch({ _tag: 'Back' }) : undefined,
      actions: barActionsView({
        searchOpen,
        settings,
        onSearch: () => dispatch({ _tag: 'OpenSearch' }),
        onSettings: () => dispatch({ _tag: 'OpenSettings' }),
      }),
    })}
  </header>
)

export const PhoneBarMemo = memo(PhoneBarView, PhoneBarPropsEq.equals)

// A page that slides in on a phone, over the layout: its content is drawn
// by `render` from `parent` only, the props of its memo components,
// compared with `parentEq` (the drawer of the page is the memo, see
// `overlayView`)
export const pageView = <N extends string, Parent>({
  page,
  dispatch,
  parent,
  parentEq,
  render,
}: {
  page: Page<N>
  dispatch: Dispatcher<OverlayMsg<N>>
  parent: Parent
  parentEq: EqClass.Eq<Parent>
  render: (parent: Parent) => React.ReactNode
}) =>
  overlayView<N, never, Parent>({
    model: page.overlay,
    dispatch,
    itemEq: S.Eq,
    parent,
    parentEq,
    render: (_name: N, _surface: Surface, _dispatch, drawn: Parent) => (
      // The panel of the page fills it under its bar, as a panel fills its
      // place in the layout
      <div className='relative flex min-h-0 flex-1 flex-col'>
        {render(drawn)}
      </div>
    ),
  })

// Back and forward, for an app whose window has no browser buttons (the
// ebook reader): whether each can move, and their titles, which name the
// keys of the app
export interface Navigation {
  canBack: boolean
  canForward: boolean
  backTitle: string
  forwardTitle: string
}

export const NavigationEq: EqClass.Eq<Navigation> = EqClass.struct<Navigation>({
  canBack: B.Eq,
  canForward: B.Eq,
  backTitle: S.Eq,
  forwardTitle: S.Eq,
})

const HISTORY_BUTTON =
  'enabled:hover:bg-theme-hover flex h-8 items-center rounded-md px-1.5 disabled:opacity-40'

// The back and forward buttons, each disabled with no entry that way
export const navigationView = ({
  navigation,
  onMove,
}: {
  navigation: Navigation
  onMove: (by: -1 | 1) => void
}) => (
  <>
    <TooltipTrigger
      id='top-bar:back'
      className='flex'
      content={tip(
        navigation.backTitle,
        navigation.canBack ? null : 'No place before this one',
      )}
    >
      <button
        type='button'
        aria-label='Back'
        disabled={!navigation.canBack}
        onClick={() => onMove(-1)}
        className={HISTORY_BUTTON}
      >
        <IconChevronLeft size='1rem' />
      </button>
    </TooltipTrigger>
    <TooltipTrigger
      id='top-bar:forward'
      className='flex'
      content={tip(
        navigation.forwardTitle,
        navigation.canForward ? null : 'No place after this one',
      )}
    >
      <button
        type='button'
        aria-label='Forward'
        disabled={!navigation.canForward}
        onClick={() => onMove(1)}
        className={HISTORY_BUTTON}
      >
        <IconChevronRight size='1rem' />
      </button>
    </TooltipTrigger>
  </>
)

// The buttons at the right end of a bar, which open a dialog: the search,
// then the settings
const barActionsView = ({
  searchOpen,
  settings,
  onSearch,
  onSettings,
}: {
  searchOpen: boolean
  settings: SettingsButton
  onSearch: () => void
  onSettings: () => void
}) => (
  <>
    {searchButtonView({ open: searchOpen, onClick: onSearch })}
    {profileSettingsButtonView({
      model: settings.profile,
      appName: settings.appName,
      title: settings.title,
      open: settings.open,
      onClick: onSettings,
    })}
  </>
)

// What the top bar sends: a message of the layout, the press on the search
// or the settings button, or a move back or forward
export type TopBarMsg<P extends string> =
  | { _tag: 'Layout'; msg: LayoutMsg<P> }
  | { _tag: 'OpenSearch' }
  | { _tag: 'OpenSettings' }
  | { _tag: 'MoveInHistory'; by: -1 | 1 }

// The top bar as a memo component: its props are what it shows, so a
// message for the rest of the page leaves it alone
export interface TopBarProps<P extends string> {
  bar: TopBarState<P>
  config: LayoutConfig<P>
  labels: Record<P, PanelLabel>
  // Made once, at the top of the module of the app (`EqSame`)
  logo: React.ReactNode
  // Whether the search dialog is open
  searchOpen: boolean
  settings: SettingsButton
  // Back and forward, none in a browser tab, which has its own
  navigation: Navigation | null
  titleBar: TitleBar | null
  dispatch: Dispatcher<TopBarMsg<P>>
}

export const TitleBarEq: EqClass.Eq<TitleBar> = EqClass.struct<TitleBar>({
  height: N.Eq,
  inset: N.Eq,
})

// The names of the panels never matter to the comparison, so one `Eq`
// serves every app
export const TopBarPropsEq: EqClass.Eq<TopBarProps<string>> = EqClass.struct<
  TopBarProps<string>
>({
  bar: TopBarStateEq,
  config: LayoutConfigEq,
  labels: R.getEq(PanelLabelEq),
  logo: EqSame,
  searchOpen: B.Eq,
  settings: SettingsButtonEq,
  navigation: NullableEq(NavigationEq),
  titleBar: NullableEq(TitleBarEq),
  dispatch: EqAlways,
})

const TopBarView = <P extends string>({
  bar,
  config,
  labels,
  logo,
  searchOpen,
  settings,
  navigation,
  titleBar,
  dispatch,
}: TopBarProps<P>) =>
  topBarFrameView({
    bar,
    dispatch: (msg) => dispatch({ _tag: 'Layout', msg }),
    config,
    labels,
    logo,
    titleBar: titleBar ?? undefined,
    navigation:
      navigation === null
        ? undefined
        : navigationView({
            navigation,
            onMove: (by) => dispatch({ _tag: 'MoveInHistory', by }),
          }),
    actions: barActionsView({
      searchOpen,
      settings,
      onSearch: () => dispatch({ _tag: 'OpenSearch' }),
      onSettings: () => dispatch({ _tag: 'OpenSettings' }),
    }),
  })

// `memo` forgets the type of the panels, which the props keep: the one
// type assertion a generic memo component needs (`doc/code-convention.md`,
// section 5)
export const TopBarMemo = memo(
  TopBarView<string>,
  TopBarPropsEq.equals,
) as unknown as <P extends string>(props: TopBarProps<P>) => React.ReactNode

const remOf = (element: Element) =>
  parseFloat(
    getComputedStyle(element.ownerDocument.documentElement).fontSize,
  ) || 16

// The divider between two panels shown side by side, a thin line with a
// wider place to grab: dragging it resizes the one of the two panels that
// does not take the room left
const dividerView = <P extends string>({
  dispatch,
  left,
  right,
  growing,
  active,
  locked,
}: {
  dispatch: Dispatcher<LayoutMsg<P>>
  left: P
  right: P
  growing: P | undefined
  // Being dragged
  active: boolean
  // A locked layout has a plain line, with nothing to grab
  locked: boolean
}) => (
  <div
    role='separator'
    aria-orientation='vertical'
    aria-label={locked ? undefined : 'Resize the panels'}
    onPointerDown={(event) => {
      if (locked) {
        return
      }
      event.preventDefault()
      dispatch(
        left === growing
          ? {
              _tag: 'ResizeStart',
              panel: right,
              direction: -1,
              x: event.clientX,
              pxPerRem: remOf(event.currentTarget),
            }
          : {
              _tag: 'ResizeStart',
              panel: left,
              direction: 1,
              x: event.clientX,
              pxPerRem: remOf(event.currentTarget),
            },
      )
    }}
    className={clsx(
      'group relative w-px shrink-0 max-md:hidden',
      locked
        ? 'bg-theme-line'
        : active
          ? 'bg-theme-text-muted cursor-col-resize'
          : 'bg-theme-line hover:bg-theme-text-muted cursor-col-resize',
    )}
  >
    {/* The line is thin; the place to grab it is about 7 px wide, all on
        the side of the panel on its right: the panel on its left has its
        scrollbar along this edge, which must stay free to drag */}
    {!locked && (
      <span className='absolute inset-y-0 -right-[0.375rem] left-0 z-10' />
    )}
  </div>
)

// The normal panels side by side, in their order, with a divider between
// two shown ones. On a phone only the panel of `phoneView` shows, full width
// What makes the header of a panel the handle that drags it to another
// place; a locked layout leaves the header still
export interface DragHandle {
  draggable: boolean
  title?: string
  onDragStart?: (event: React.DragEvent) => void
  onDragEnd?: () => void
}

// The handlers of a handle only send the drag messages of its panel
// (`dragHandleOf`), the same for every handle of that panel, so two handles
// differ only in what they show
export const DragHandleEq: EqClass.Eq<DragHandle> = EqClass.struct<DragHandle>({
  draggable: B.Eq,
  title: UndefinableEq(S.Eq),
  onDragStart: EqAlways,
  onDragEnd: EqAlways,
})

const dragHandleOf = <P extends string>(
  dispatch: Dispatcher<LayoutMsg<P>>,
  panel: P,
  locked: boolean,
): DragHandle =>
  locked
    ? { draggable: false }
    : {
        // No native title: the header holds the buttons of the panel, whose
        // own tooltips (`reader-ui/tooltip`) would show with it; the grab
        // cursor says the header moves
        draggable: true,
        onDragStart: (event) => {
          // A drag that starts on a button or a link of the header is no
          // move
          if (
            event.target instanceof Element &&
            event.target.closest('button, a')
          ) {
            event.preventDefault()
            return
          }
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', panel)
          dispatch({ _tag: 'DragStart', panel })
        },
        onDragEnd: () => dispatch({ _tag: 'DragEnd' }),
      }

// A panel in focus: the reader fills the page; another floats over it from
// the side it is on, at its own width, while its icon shows it
const focusedClassOf = <P extends string>(
  model: LayoutModel<P>,
  config: LayoutConfig<P>,
  panel: P,
) =>
  panel === config.content
    ? 'md:min-w-0 md:flex-1'
    : floatingSidesOf(model).includes(panel)
      ? clsx(
          // The card of the other floating panels: it drops from its
          // icon, its edge under the edge of the icon
          'bg-theme-bg border-theme-line md:absolute md:top-1.5 md:bottom-2 md:z-30 md:w-[var(--panel-width)] md:max-w-[calc(100%-1rem)] md:overflow-hidden md:rounded-xl md:border md:shadow-sm',
          sideOf(model, config, panel) === 'left' ? 'md:left-2' : 'md:right-2',
        )
      : 'md:hidden'

// A view helper, not a memo component: what each panel shows comes from
// `render`, a function that reads the whole model of the app, which no `Eq`
// can compare. The panels it renders are the memo components of the app
export const panelsView = <P extends string>({
  model,
  dispatch,
  config,
  render,
}: LayoutProps<P> & {
  // A panel, given the handle its header spreads to be dragged
  render: (panel: P, handle: DragHandle) => React.ReactNode
}) => {
  // In focus the reader alone has a place, with no divider
  const shown: P[] = isFocused(model) ? [config.content] : shownPanels(model)
  // A panel that slides in as a page is drawn by its page, not here
  const sliding = slidingPagesOf(model).map((page) => page.name)
  const onPhone = phoneInPlaceOf(model, config)
  const growing = isFocused(model)
    ? config.content
    : growingPanel(model, config)
  return (
    <div
      className={clsx(
        'flex h-full min-h-0',
        model.resizing !== null && 'cursor-col-resize select-none',
      )}
    >
      {model.order.map((panel) => {
        const next = shown[shown.indexOf(panel) + 1]
        return (
          <div key={panel} className='contents'>
            <section
              aria-label={panel}
              style={{ '--panel-width': `${model.widths[panel]}rem` }}
              data-floating={
                isFocused(model) && floatingSidesOf(model).includes(panel)
                  ? ''
                  : undefined
              }
              // Another panel dropped here takes this place
              onDragOver={(event) => {
                if (model.dragging !== null && model.dragging.panel !== panel) {
                  event.preventDefault()
                  dispatch({ _tag: 'DragOver', panel })
                }
              }}
              onDrop={(event) => {
                event.preventDefault()
                dispatch({ _tag: 'DropOn', panel })
              }}
              className={clsx(
                'relative flex min-h-0 min-w-0 flex-col',
                isFocused(model)
                  ? focusedClassOf(model, config, panel)
                  : clsx(
                      model.hidden.includes(panel) && 'md:hidden',
                      // The growing panel keeps room to read; the others
                      // give way in a narrow window, down to a minimum
                      panel === growing
                        ? 'md:min-w-[18rem] md:flex-1'
                        : 'md:w-[var(--panel-width)] md:min-w-[10rem] md:shrink',
                    ),
                onPhone === panel ? 'max-md:flex-1' : 'max-md:hidden',
              )}
            >
              {!sliding.includes(panel) &&
                render(
                  panel,
                  dragHandleOf(
                    dispatch,
                    panel,
                    model.locked || isFocused(model),
                  ),
                )}
              {model.dragging?.over === panel && (
                <div
                  aria-hidden='true'
                  className='border-theme-text-muted bg-theme-hover/60 pointer-events-none absolute inset-1 z-10 rounded-lg border-2 border-dashed'
                />
              )}
            </section>
            {shown.includes(panel) &&
              next !== undefined &&
              dividerView({
                dispatch,
                left: panel,
                right: next,
                growing,
                locked: model.locked,
                active:
                  model.resizing !== null &&
                  (model.resizing.panel === panel ||
                    model.resizing.panel === next),
              })}
          </div>
        )
      })}
    </div>
  )
}

// What a dialog holds: a title, a line that says what it is for, what it
// holds (a form) and its buttons
export interface DialogParts {
  title: string
  description?: React.ReactNode
  children?: React.ReactNode
  actions?: React.ReactNode
  onClose: () => void
  // Wider, for a dialog that holds a lot (the settings)
  wide?: boolean
  // An X at its top right corner, for a dialog with no buttons of its own
  // (the settings)
  closeButton?: boolean
}

const closeButtonView = (onClose: () => void, className: string) => (
  <button
    type='button'
    aria-label='Close'
    title='Close'
    onClick={onClose}
    className={clsx(
      'hover:bg-theme-hover text-theme-text-muted rounded-md p-1',
      className,
    )}
  >
    <IconX size='1rem' />
  </button>
)

// The X, where it is placed, comes right after the title, so the keyboard
// reaches it first
const dialogBodyView = (
  { title, description, children, actions, onClose, closeButton }: DialogParts,
  closeAt: string,
) => (
  <>
    {/* On a phone the line of the title is as tall as the X beside it,
        which taps on 44pt there (`reader.css`) */}
    <h2
      id='dialog-title'
      className='text-center font-semibold max-md:leading-[44px]'
    >
      {title}
    </h2>
    {closeButton === true && closeButtonView(onClose, closeAt)}
    {description !== undefined && (
      <p className='text-theme-text-muted text-center text-sm'>{description}</p>
    )}
    {children}
    {actions !== undefined && (
      <div className='flex justify-center gap-2'>{actions}</div>
    )}
  </>
)

// A dialog, over everything. The backdrop and Escape close it
export const dialogView = (parts: DialogParts) => (
  // Kept out of the safe areas of a phone, as the page is (`reader.css`)
  <div className='fixed inset-0 z-50 flex items-center justify-center pt-[max(1.5rem,env(safe-area-inset-top))] pr-[max(1.5rem,env(safe-area-inset-right))] pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(1.5rem,env(safe-area-inset-left))]'>
    <button
      type='button'
      aria-label='Close the dialog'
      className='absolute inset-0 bg-black/50'
      onClick={parts.onClose}
    />
    <section
      role='dialog'
      aria-modal='true'
      aria-labelledby='dialog-title'
      // A dialog taller than the window scrolls inside itself
      className={clsx(
        'bg-theme-bg border-theme-line relative flex max-h-full flex-col gap-4 rounded-xl border p-5 shadow-sm',
        parts.wide === true ? 'w-[min(46rem,100%)]' : 'w-[min(26rem,100%)]',
        SCROLLBAR_SMALL,
      )}
    >
      {dialogBodyView(parts, 'absolute top-4 right-4')}
    </section>
  </div>
)

// The same dialog in a sheet from the bottom of a phone, which frames it
// (`overlayView`, `BottomSheet`): it scrolls inside itself, and a swipe down
// at its top or a tap above it closes it, as its X does
export const sheetDialogView = (parts: DialogParts) => (
  <div
    className={clsx(
      'relative flex min-h-0 flex-col gap-4 overflow-y-auto px-5 pb-2',
      SCROLLBAR_SMALL,
    )}
  >
    {dialogBodyView(parts, 'absolute top-0 right-4')}
  </div>
)

// A dialog drawn on the surface its overlay shows it on
export const dialogOnView = (surface: Surface, parts: DialogParts) =>
  surface === 'BottomSheet' ? sheetDialogView(parts) : dialogView(parts)
