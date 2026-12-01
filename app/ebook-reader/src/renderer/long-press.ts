/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import type * as React from 'react'
import { useEffect, useMemo, useRef } from 'react'

// A long press on a row of a device with no hover: how a finger reaches
// the actions a mouse finds on hover (`actions.tsx`)

// How long a finger rests on a row before its actions open, as the long
// press of iOS
export const LONG_PRESS_MS = 500
// How far a finger may move and still press: further, it scrolls the list
export const LONG_PRESS_SLOP_PX = 10

// Whether a touch moved too far from where it started to be a press
export const movedTooFar = (
  from: { x: number; y: number },
  to: { x: number; y: number },
): boolean =>
  Math.abs(to.x - from.x) > LONG_PRESS_SLOP_PX ||
  Math.abs(to.y - from.y) > LONG_PRESS_SLOP_PX

export interface LongPressHandlers {
  onTouchStart?: (event: React.TouchEvent) => void
  onTouchMove?: (event: React.TouchEvent) => void
  onTouchEnd?: (event: React.TouchEvent) => void
  onTouchCancel?: (event: React.TouchEvent) => void
  onContextMenu?: (event: React.MouseEvent) => void
}

// The handlers of a row: `onLongPress` runs once a finger has rested on it
// for `LONG_PRESS_MS` without moving, and the tap that ends that press does
// not click the row. The menu of the system a long press would open
// (Android) or a two finger tap opens (an iPad with a trackpad) opens the
// actions instead. None when `onLongPress` is none: a row of a device with
// a mouse keeps its hover buttons.
// The timer and the finger stay in the row, out of the model: they only
// tell a press from a tap or a scroll, as the drawer follows a drag in its
// view, and what the row draws never depends on them
export const useLongPress = (
  onLongPress: (() => void) | null,
): LongPressHandlers => {
  const latest = useRef(onLongPress)
  latest.current = onLongPress
  const timer = useRef<number | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  // A finger is on the row, and whether its press opened the actions: the
  // menu of the system that comes with that press is not a second one
  const touching = useRef(false)
  const fired = useRef(false)
  const enabled = onLongPress !== null

  useEffect(
    () => () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current)
      }
    },
    [],
  )

  return useMemo((): LongPressHandlers => {
    if (!enabled) {
      return {}
    }
    const stop = () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current)
        timer.current = null
      }
      start.current = null
    }
    const fire = () => {
      stop()
      fired.current = true
      // A press may have started selecting the text of the row
      window.getSelection()?.removeAllRanges()
      latest.current?.()
    }
    return {
      onTouchStart: (event) => {
        stop()
        touching.current = true
        fired.current = false
        const touch = event.touches[0]
        // A second finger is a pinch or a scroll, not a press
        if (event.touches.length === 1 && touch !== undefined) {
          start.current = { x: touch.clientX, y: touch.clientY }
          timer.current = window.setTimeout(fire, LONG_PRESS_MS)
        }
      },
      onTouchMove: (event) => {
        const touch = event.touches[0]
        if (
          start.current !== null &&
          touch !== undefined &&
          movedTooFar(start.current, { x: touch.clientX, y: touch.clientY })
        ) {
          stop()
        }
      },
      onTouchEnd: (event) => {
        stop()
        if (fired.current && event.cancelable) {
          // The press opened the actions: the browser must not click
          event.preventDefault()
        }
        touching.current = false
        fired.current = false
      },
      onTouchCancel: () => {
        stop()
        touching.current = false
        fired.current = false
      },
      onContextMenu: (event) => {
        event.preventDefault()
        if (!(touching.current && fired.current)) {
          fire()
        }
      },
    }
  }, [enabled])
}
