/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  createContext,
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { type Dispatcher } from 'tea-cup-fp'

import {
  TOOLTIP_MAX_WIDTH,
  type Tooltip,
  type TooltipAnchor,
  type TooltipContent,
  TooltipContentEq,
  TooltipEq,
  type TooltipMsg,
  type TooltipRootMsg,
  placementOf,
} from './tooltip'

// --- The dispatch of the triggers

// What a trigger reaches: the root `dispatch`, so a trigger deep in a memo
// view sends its messages with no `dispatch` passed down to it, and the
// `Eq` of the props of that view stays as it is; and which trigger holds
// the open tooltip, so only that one tells it it went away or changed.
// With no provider (a view drawn alone in a test) a trigger sends nothing
interface TooltipLink {
  send: Dispatcher<TooltipRootMsg>
  openId: () => string | null
}

const TooltipLinkContext = createContext<TooltipLink>({
  send: () => undefined,
  openId: () => null,
})
TooltipLinkContext.displayName = 'TooltipLinkContext'

// Gives the triggers under it the root `dispatch` and the id of the
// trigger of the open tooltip (`tooltipIdOf`). tea-cup makes a new
// `dispatch` on each render, each one sending to the same program; the
// triggers get functions that never change and read the latest, so a
// message never draws them again
export const TooltipProvider = ({
  dispatch,
  openId,
  children,
}: {
  dispatch: Dispatcher<TooltipRootMsg>
  openId: string | null
  children: ReactNode
}) => {
  const latest = useRef({ dispatch, openId })
  useLayoutEffect(() => {
    latest.current = { dispatch, openId }
  })
  const [link] = useState((): TooltipLink => ({
    send: (msg) => latest.current.dispatch(msg),
    openId: () => latest.current.openId,
  }))
  return <TooltipLinkContext value={link}>{children}</TooltipLinkContext>
}

// --- The trigger

// The box of the button, the wrapper having none of its own (`contents`)
// or the same one
const anchorOf = (wrapper: Element): TooltipAnchor => {
  const rect = (wrapper.firstElementChild ?? wrapper).getBoundingClientRect()
  return {
    top: rect.top,
    bottom: rect.bottom,
    left: rect.left,
    right: rect.right,
    viewportWidth: document.documentElement.clientWidth,
  }
}

// What a trigger shows: the content, a title alone or a title and a text
export const tip = (
  title: string,
  text: string | null = null,
): TooltipContent => ({
  title,
  text,
})

// From an effect, once React is done committing: tea-cup draws a message
// at once, which React refuses in the middle of a commit
const sendLater = (link: TooltipLink, msg: TooltipMsg) =>
  queueMicrotask(() => link.send({ _tag: 'Tooltip', msg }))

// A button with a tooltip, in place of its native `title`. A mouse opens it
// by resting on the button; a touch screen never does, as a tap there is
// for the button and a long press opens the actions of a row. The button
// keeps its `aria-label`: the tooltip is for the eye.
//
// The wrapper leaves the layout as it was: it has no box of its own
// (`contents`) by default. A button that may be disabled takes no pointer
// event, so its wrapper takes them for it (`reader.css`), and needs a box:
// `className` then gives it one that takes the place of the button in its
// parent (`flex`, with what the button had for its place)
export const TooltipTrigger = ({
  id,
  content,
  className = 'contents',
  children,
}: {
  // Unique in the page, so leaving another trigger leaves it alone
  id: string
  content: TooltipContent
  className?: string
  children: ReactNode
}) => {
  const link = useContext(TooltipLinkContext)
  const send = (msg: TooltipMsg) => link.send({ _tag: 'Tooltip', msg })
  // A button that goes away under the mouse (a download over, a bookmark
  // button no longer offered) hears no pointer leave: its open tooltip
  // goes with it
  useEffect(
    () => () => {
      if (link.openId() === id) {
        sendLater(link, { _tag: 'Leave', id })
      }
    },
    [link, id],
  )
  // A content that changed while the mouse rests (why a button is
  // disabled, once it is no longer) reaches its open tooltip
  const told = useRef(content)
  useEffect(() => {
    if (!TooltipContentEq.equals(told.current, content)) {
      told.current = content
      if (link.openId() === id) {
        sendLater(link, { _tag: 'Changed', id, content })
      }
    }
  })
  return (
    <span
      data-tooltip-trigger=''
      className={className}
      onPointerEnter={(event: PointerEvent<HTMLSpanElement>) => {
        if (event.pointerType === 'mouse') {
          send({
            _tag: 'Hover',
            id,
            anchor: anchorOf(event.currentTarget),
            content,
          })
        }
      }}
      onPointerLeave={(event: PointerEvent<HTMLSpanElement>) => {
        if (event.pointerType === 'mouse') {
          send({ _tag: 'Leave', id })
        }
      }}
    >
      {children}
    </span>
  )
}

// --- The tooltip

// Fixed to the window, so it sits over everything with no portal, and
// takes no press. Its place comes from the model, so it is set with
// `style`. Three boxes: the outer one sits on the middle of the trigger,
// above or below it; the one inside it fades and moves (`tooltip-shown`,
// `tooltip-leaving` of `reader.css`) with the arrow, which points at that
// middle; the card is centred on the middle, moved in by CSS alone where
// the window ends (`clamp` over its own width, which only CSS knows)
const tooltipBoxView = ({ tooltip }: { tooltip: Tooltip }) => {
  const placement = placementOf(tooltip.anchor)
  const above = placement.side === 'Above'
  return (
    <div
      key={tooltip.id}
      role='tooltip'
      className={clsx(
        'pointer-events-none fixed z-[80]',
        above && '-translate-y-full',
      )}
      style={{ left: placement.middle, top: placement.top }}
    >
      <div
        className={clsx(
          'relative',
          tooltip.phase === 'Leaving' ? 'tooltip-leaving' : 'tooltip-shown',
        )}
        style={
          {
            '--tooltip-shift': above ? '3px' : '-3px',
          } as CSSProperties
        }
      >
        <div
          className='bg-theme-panel border-theme-line text-theme-text-main flex w-max flex-col gap-0.5 rounded-md border px-2.5 py-1.5 text-xs leading-snug shadow-sm'
          style={{
            maxWidth: TOOLTIP_MAX_WIDTH,
            transform: `translateX(clamp(${-placement.roomLeft}px, -50%, calc(${placement.roomRight}px - 100%)))`,
          }}
        >
          <span className='font-medium'>{tooltip.content.title}</span>
          {tooltip.content.text !== null && (
            <span className='text-theme-text-muted'>
              {tooltip.content.text}
            </span>
          )}
        </div>
        <span
          aria-hidden='true'
          className={clsx(
            'bg-theme-panel border-theme-line absolute left-0 size-2 -translate-x-1/2 rotate-45',
            above
              ? 'bottom-[-4px] border-r border-b'
              : 'top-[-4px] border-t border-l',
          )}
        />
      </div>
    </div>
  )
}

// Only the tooltip on screen (`shownTooltipOf`): the count and the warmth
// of the model draw nothing, nor does a tooltip still waiting
export interface TooltipProps {
  tooltip: Tooltip | null
}

export const TooltipPropsEq: EqClass.Eq<TooltipProps> =
  EqClass.struct<TooltipProps>({ tooltip: NullableEq(TooltipEq) })

const TooltipView = ({ tooltip }: TooltipProps) =>
  tooltip === null ? null : tooltipBoxView({ tooltip })

export const TooltipMemo = memo(TooltipView, TooltipPropsEq.equals)
