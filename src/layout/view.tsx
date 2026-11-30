/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import {
  IconChevronLeft,
  IconFocusCentered,
  IconLock,
  IconLockOpen,
} from '@tabler/icons-react'
import clsx from 'clsx'
import { type Dispatcher } from 'tea-cup-fp'

import {
  type FloatingPanel,
  type LayoutModel,
  type LayoutMsg,
  type NormalPanel,
  TOP_BAR_FLOATING,
  floatingSidesOf,
  growingPanel,
  isFocused,
  shownPanels,
  sideOf,
} from './layout'

// What a panel shows in the top bar: its name and icon
export interface PanelLabel {
  label: string
  icon: React.ReactNode
}

interface LayoutProps {
  model: LayoutModel
  dispatch: Dispatcher<LayoutMsg>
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
const normalIconView = ({
  model,
  dispatch,
  panel,
  label,
}: LayoutProps & { panel: NormalPanel; label: PanelLabel }) => {
  // In focus the reader always shows, and the others while they float
  const shown = isFocused(model)
    ? panel === 'content' || floatingSidesOf(model).includes(panel)
    : !model.hidden.includes(panel)
  return (
    <button
      key={panel}
      type='button'
      draggable={!model.locked && !isFocused(model)}
      aria-pressed={shown}
      // In focus it toggles a floating panel, so it is not a press outside
      data-floating={isFocused(model) ? '' : undefined}
      aria-label={label.label}
      title={`${shown ? 'Hide' : 'Show'} ${label.label}${model.locked ? '' : ' (drag to move it)'}`}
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
        if (model.dragging !== null && model.dragging.panel !== panel) {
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
        model.dragging?.panel === panel && 'opacity-60',
      )}
    >
      {label.icon}
    </button>
  )
}

// The lock of the layout: while it is locked (a solid square, like a panel
// shown) no panel is dragged to another place or resized
const lockView = ({ model, dispatch }: LayoutProps) => (
  <button
    type='button'
    aria-pressed={model.locked}
    aria-label='Lock the layout'
    title={
      model.locked
        ? 'The layout is locked: unlock it to move or resize the panels'
        : 'Lock the layout, so no panel is moved or resized'
    }
    onClick={() => dispatch({ _tag: 'ToggleLock' })}
    className={clsx(ICON, iconState(model.locked))}
  >
    {model.locked ? <IconLock size='1rem' /> : <IconLockOpen size='1rem' />}
  </button>
)

// Focus: the reader takes the page, and the other panels float over it
// from their icons
const focusView = ({ model, dispatch }: LayoutProps) => (
  <button
    type='button'
    aria-pressed={isFocused(model)}
    aria-label='Focus on the reader'
    title={
      isFocused(model)
        ? 'Leave focus: the panels go back to their places'
        : 'Focus on the reader: the other panels float from their icons'
    }
    onClick={() => dispatch({ _tag: 'ToggleFocus' })}
    className={clsx(ICON, iconState(isFocused(model)))}
  >
    <IconFocusCentered size='1rem' />
  </button>
)

// The icon of a floating panel of the top bar, and the panel itself, which
// drops from it, its edge under the edge of the icon. It has no close
// button: its icon, a press outside it or Escape closes it
const floatingIconView = ({
  model,
  dispatch,
  panel,
  label,
  render,
}: LayoutProps & {
  panel: FloatingPanel
  label: PanelLabel
  render: (panel: FloatingPanel) => React.ReactNode
}) => (
  <div key={panel} className='relative'>
    <button
      type='button'
      aria-pressed={model.floating.includes(panel)}
      aria-label={label.label}
      aria-haspopup='dialog'
      // Its own click toggles it, so it is not a click outside
      data-floating=''
      title={label.label}
      onClick={() => dispatch({ _tag: 'ToggleFloating', panel })}
      className={clsx(ICON, iconState(model.floating.includes(panel)))}
    >
      {label.icon}
    </button>
    {model.floating.includes(panel) && (
      <section
        aria-label={label.label}
        data-floating=''
        className='bg-theme-bg border-theme-line absolute top-[calc(100%+0.375rem)] right-0 z-30 flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-3 rounded-xl border p-4 shadow-sm'
      >
        <h2 className='text-sm font-semibold'>{label.label}</h2>
        {render(panel)}
      </section>
    )}
  </div>
)

// The top bar. On a desktop its icons follow the order of the panels: the
// icons of the first panels on its left, the icon of the last panel at its
// right end, after the buttons that open a dialog and the floating panels.
// On a phone it has a back button, the name of the panel shown, and those
// buttons
export const topBarView = ({
  model,
  dispatch,
  labels,
  floatingLabels,
  renderFloating,
  actions,
}: LayoutProps & {
  labels: Record<NormalPanel, PanelLabel>
  floatingLabels: Record<FloatingPanel, PanelLabel>
  // What a floating panel of the top bar holds
  renderFloating: (panel: FloatingPanel) => React.ReactNode
  // Buttons of the top bar that open a dialog (syncing), at its right end
  actions?: React.ReactNode
}) => {
  // The icons of every panel but the last on the left, the last on the right
  const last = model.order.length - 1
  const icon = (panel: NormalPanel) =>
    normalIconView({ model, dispatch, panel, label: labels[panel] })
  const floating = TOP_BAR_FLOATING.map((panel) =>
    floatingIconView({
      model,
      dispatch,
      panel,
      label: floatingLabels[panel],
      render: renderFloating,
    }),
  )
  return (
    <header className='bg-theme-panel border-theme-line border-b px-2 py-1'>
      <nav
        aria-label='Panels'
        className='flex items-center justify-between max-md:hidden'
      >
        <div className='flex items-center gap-1'>
          {model.order.slice(0, last).map(icon)}
        </div>
        <div className='flex items-center justify-end gap-1'>
          {focusView({ model, dispatch })}
          {lockView({ model, dispatch })}
          {actions}
          {floating}
          {model.order.slice(last).map(icon)}
        </div>
      </nav>
      <div className='grid grid-cols-[1fr_auto_1fr] items-center md:hidden'>
        <div className='flex'>
          {model.phoneView !== 'feeds' && (
            <button
              type='button'
              onClick={() => dispatch({ _tag: 'PhoneBack' })}
              className='hover:bg-theme-hover flex items-center gap-1 rounded-md py-1.5 pr-2 pl-1 text-sm'
            >
              <IconChevronLeft size='1rem' />
              Back
            </button>
          )}
        </div>
        <span className='text-sm font-semibold'>
          {labels[model.phoneView].label}
        </span>
        <div className='flex justify-end gap-1'>
          {actions}
          {floating}
        </div>
      </div>
    </header>
  )
}

const remOf = (element: Element) =>
  parseFloat(
    getComputedStyle(element.ownerDocument.documentElement).fontSize,
  ) || 16

// The divider between two panels shown side by side, a thin line with a
// wider place to grab: dragging it resizes the one of the two panels that
// does not take the room left
const dividerView = ({
  dispatch,
  left,
  right,
  growing,
  active,
  locked,
}: {
  dispatch: Dispatcher<LayoutMsg>
  left: NormalPanel
  right: NormalPanel
  growing: NormalPanel | undefined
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

const dragHandleOf = (
  dispatch: Dispatcher<LayoutMsg>,
  panel: NormalPanel,
  locked: boolean,
): DragHandle =>
  locked
    ? { draggable: false }
    : {
        draggable: true,
        title: 'Drag to move this panel',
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
const focusedClassOf = (model: LayoutModel, panel: NormalPanel) =>
  panel === 'content'
    ? 'md:min-w-0 md:flex-1'
    : floatingSidesOf(model).includes(panel)
      ? clsx(
          // The card of the other floating panels: it drops from its
          // icon, its edge under the edge of the icon
          'bg-theme-bg border-theme-line md:absolute md:top-1.5 md:bottom-2 md:z-30 md:w-[var(--panel-width)] md:max-w-[calc(100%-1rem)] md:overflow-hidden md:rounded-xl md:border md:shadow-sm',
          sideOf(model, panel) === 'left' ? 'md:left-2' : 'md:right-2',
        )
      : 'md:hidden'

export const panelsView = ({
  model,
  dispatch,
  render,
}: LayoutProps & {
  // A panel, given the handle its header spreads to be dragged
  render: (panel: NormalPanel, handle: DragHandle) => React.ReactNode
}) => {
  // In focus the reader alone has a place, with no divider
  const shown: NormalPanel[] = isFocused(model)
    ? ['content']
    : shownPanels(model)
  const growing = isFocused(model) ? 'content' : growingPanel(model)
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
                  ? focusedClassOf(model, panel)
                  : clsx(
                      model.hidden.includes(panel) && 'md:hidden',
                      // The growing panel keeps room to read; the others
                      // give way in a narrow window, down to a minimum
                      panel === growing
                        ? 'md:min-w-[18rem] md:flex-1'
                        : 'md:w-[var(--panel-width)] md:min-w-[10rem] md:shrink',
                    ),
                model.phoneView === panel ? 'max-md:flex-1' : 'max-md:hidden',
              )}
            >
              {render(
                panel,
                dragHandleOf(dispatch, panel, model.locked || isFocused(model)),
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

// A dialog, over everything: a title, a line that says what it is for, what
// it holds (a form) and its buttons. The backdrop and Escape close it
export const dialogView = ({
  title,
  description,
  children,
  actions,
  onClose,
}: {
  title: string
  description?: React.ReactNode
  children?: React.ReactNode
  actions?: React.ReactNode
  onClose: () => void
}) => (
  <div className='fixed inset-0 z-50 flex items-center justify-center p-6'>
    <button
      type='button'
      aria-label='Close the dialog'
      className='absolute inset-0 bg-black/50'
      onClick={onClose}
    />
    <section
      role='dialog'
      aria-modal='true'
      aria-labelledby='dialog-title'
      className='bg-theme-bg border-theme-line relative flex w-[min(26rem,100%)] flex-col gap-4 rounded-xl border p-5 shadow-sm'
    >
      <h2 id='dialog-title' className='text-center font-semibold'>
        {title}
      </h2>
      {description !== undefined && (
        <p className='text-theme-text-muted text-center text-sm'>
          {description}
        </p>
      )}
      {children}
      {actions !== undefined && (
        <div className='flex justify-center gap-2'>{actions}</div>
      )}
    </section>
  </div>
)
