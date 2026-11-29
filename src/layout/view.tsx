/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { IconChevronLeft } from '@tabler/icons-react'
import clsx from 'clsx'
import { type Dispatcher } from 'tea-cup-fp'

import {
  FLOATING_ANCHOR,
  type FloatingPanel,
  type LayoutModel,
  type LayoutMsg,
  type NormalPanel,
  TOP_BAR_FLOATING,
  growingPanel,
  shownPanels,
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
// it one place
const normalIconView = ({
  model,
  dispatch,
  panel,
  label,
}: LayoutProps & { panel: NormalPanel; label: PanelLabel }) => {
  const shown = !model.hidden.includes(panel)
  return (
    <button
      key={panel}
      type='button'
      draggable
      aria-pressed={shown}
      aria-label={label.label}
      title={`${shown ? 'Hide' : 'Show'} ${label.label} (drag to move it)`}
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
  )
}

const floatingIconView = ({
  model,
  dispatch,
  panel,
  label,
}: LayoutProps & { panel: FloatingPanel; label: PanelLabel }) => (
  <button
    key={panel}
    type='button'
    aria-pressed={model.floating.includes(panel)}
    aria-label={label.label}
    // Its own click toggles it, so it is not a click outside
    data-floating=''
    title={label.label}
    onClick={() => dispatch({ _tag: 'ToggleFloating', panel })}
    className={clsx(ICON, iconState(model.floating.includes(panel)))}
  >
    {label.icon}
  </button>
)

// The top bar. On a desktop its icons follow the panels, with the buttons
// that open a dialog before the floating panels: the icons of the
// panels left of the content on the left, the content in the middle, those
// right of it on the right, after the floating panels. On a phone it has a
// back button, the name of the panel shown, and the floating panels
export const topBarView = ({
  model,
  dispatch,
  labels,
  floatingLabels,
  actions,
}: LayoutProps & {
  labels: Record<NormalPanel, PanelLabel>
  floatingLabels: Record<FloatingPanel, PanelLabel>
  // Buttons of the top bar that open a dialog (syncing), at its right end
  actions?: React.ReactNode
}) => {
  const middle = model.order.indexOf('content')
  const icon = (panel: NormalPanel) =>
    normalIconView({ model, dispatch, panel, label: labels[panel] })
  const floating = TOP_BAR_FLOATING.map((panel) =>
    floatingIconView({ model, dispatch, panel, label: floatingLabels[panel] }),
  )
  return (
    <header className='bg-theme-panel border-theme-line border-b px-2 py-1'>
      <nav
        aria-label='Panels'
        className='grid grid-cols-[1fr_auto_1fr] items-center max-md:hidden'
      >
        <div className='flex items-center gap-1'>
          {model.order.slice(0, middle).map(icon)}
        </div>
        <div className='flex items-center'>{icon('content')}</div>
        <div className='flex items-center justify-end gap-1'>
          {actions}
          {floating}
          {model.order.slice(middle + 1).map(icon)}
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
}: {
  dispatch: Dispatcher<LayoutMsg>
  left: NormalPanel
  right: NormalPanel
  growing: NormalPanel | undefined
  // Being dragged
  active: boolean
}) => (
  <div
    role='separator'
    aria-orientation='vertical'
    aria-label='Resize the panels'
    onPointerDown={(event) => {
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
      'group relative w-px shrink-0 cursor-col-resize max-md:hidden',
      active
        ? 'bg-theme-text-muted'
        : 'bg-theme-line hover:bg-theme-text-muted',
    )}
  >
    {/* The line is thin; the place to grab it is about 7 px wide, all on
        the side of the panel on its right: the panel on its left has its
        scrollbar along this edge, which must stay free to drag */}
    <span className='absolute inset-y-0 -right-[0.375rem] left-0 z-10' />
  </div>
)

// The normal panels side by side, in their order, with a divider between
// two shown ones. On a phone only the panel of `phoneView` shows, full width
// What makes the header of a panel the handle that drags it to another place
export interface DragHandle {
  draggable: true
  title: string
  onDragStart: (event: React.DragEvent) => void
  onDragEnd: () => void
}

const dragHandleOf = (
  dispatch: Dispatcher<LayoutMsg>,
  panel: NormalPanel,
): DragHandle => ({
  draggable: true,
  title: 'Drag to move this panel',
  onDragStart: (event) => {
    // A drag that starts on a button of the header is no move
    if (event.target instanceof Element && event.target.closest('button')) {
      event.preventDefault()
      return
    }
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', panel)
    dispatch({ _tag: 'DragStart', panel })
  },
  onDragEnd: () => dispatch({ _tag: 'DragEnd' }),
})

export const panelsView = ({
  model,
  dispatch,
  render,
}: LayoutProps & {
  // A panel, given the handle its header spreads to be dragged
  render: (panel: NormalPanel, handle: DragHandle) => React.ReactNode
}) => {
  const shown = shownPanels(model)
  const growing = growingPanel(model)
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
              style={
                {
                  '--panel-width': `${model.widths[panel]}rem`,
                } as React.CSSProperties
              }
              // Another panel dropped here takes this place
              onDragOver={(event) => {
                if (model.dragging !== null && model.dragging !== panel) {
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
                model.hidden.includes(panel) && 'md:hidden',
                // The growing panel keeps room to read; the others give
                // way in a narrow window, down to a minimum
                panel === growing
                  ? 'md:min-w-[18rem] md:flex-1'
                  : 'md:w-[var(--panel-width)] md:min-w-[10rem] md:shrink',
                model.phoneView === panel ? 'max-md:flex-1' : 'max-md:hidden',
              )}
            >
              {render(panel, dragHandleOf(dispatch, panel))}
              {model.dragOver === panel && (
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

const ANCHOR_CLASS: Record<string, string> = {
  left: 'md:left-3',
  middle: 'md:left-1/2 md:-translate-x-1/2',
  right: 'md:right-3',
}

// The floating panels shown, over the panels, each on its side. They have
// no close button: their icon in the top bar, a press outside them or
// Escape closes them
export const floatingView = ({
  model,
  labels,
  render,
}: {
  model: LayoutModel
  labels: Record<FloatingPanel, { label: string }>
  render: (panel: FloatingPanel) => React.ReactNode
}) =>
  model.floating
    .filter((panel) => TOP_BAR_FLOATING.includes(panel))
    .map((panel) => (
      <section
        key={panel}
        aria-label={labels[panel].label}
        data-floating=''
        className={clsx(
          'bg-theme-bg border-theme-line absolute top-3 z-20 flex flex-col gap-3 rounded-xl border p-4 shadow-sm max-md:right-3 max-md:left-3 md:w-80',
          ANCHOR_CLASS[FLOATING_ANCHOR[panel]],
        )}
      >
        <h2 className='text-sm font-semibold'>{labels[panel].label}</h2>
        {render(panel)}
      </section>
    ))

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
      className='bg-theme-bg/70 absolute inset-0'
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
