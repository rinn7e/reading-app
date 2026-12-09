/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// The on-screen keyboard of iOS (Safari, and the web view of the iPhone
// app). iOS keeps the page as tall as the screen when the keyboard opens:
// the keyboard covers the bottom of the page, and WebKit scrolls the whole
// page up to show the field focused, so a sheet with a field at its top
// (the search) slides its field out of sight under the clock. So on iOS:
// - a text field takes the focus with no scroll of the page, from a tap or
//   from code (`focus()`, `autoFocus`), and is shown in its own scroll
//   boxes instead (`reveal`);
// - while the keyboard is open the page is as tall as the area above it
//   (`data-keyboard-open` of `reader.css`, `--visible-height`), so a sheet
//   sits on the keyboard, and a scroll of the page is undone;
// - the page takes its whole height back once no text field has the focus.
// Elsewhere (Android, a computer) nothing changes.

// The area shown this much shorter than the page, or more: the keyboard is
// open (the bars of Safari change it by less)
const KEYBOARD_MIN_PX = 60

// A touch that moved this far is a drag, not a tap
const TAP_SLOP_PX = 10

// Room kept between a field shown and the edge of the box that shows it
const REVEAL_MARGIN_PX = 8

export const isIos = (): boolean =>
  /\b(iPhone|iPad|iPod)\b/.test(navigator.userAgent) ||
  // An iPad asks for the pages of a computer
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)

const TYPED_INPUTS = new Set([
  'text',
  'search',
  'url',
  'email',
  'password',
  'tel',
  'number',
])

type TextField = HTMLInputElement | HTMLTextAreaElement

// The text field an element is, one the keyboard types in, or none
const textFieldOf = (target: EventTarget | null): TextField | null => {
  const field =
    target instanceof Element ? target.closest('input, textarea') : null
  if (field instanceof HTMLTextAreaElement) {
    return field.disabled || field.readOnly ? null : field
  }
  if (field instanceof HTMLInputElement) {
    return TYPED_INPUTS.has(field.type) && !field.disabled && !field.readOnly
      ? field
      : null
  }
  return null
}

const isOpen = (): boolean =>
  document.documentElement.dataset.keyboardOpen !== undefined

const scrolls = (element: HTMLElement): boolean => {
  const overflow = window.getComputedStyle(element).overflowY
  return (
    (overflow === 'auto' || overflow === 'scroll') &&
    element.scrollHeight > element.clientHeight + 1
  )
}

// The field to show once the page has its height for the keyboard
let toReveal: HTMLElement | null = null

// The field focused in view in each box that scrolls around it, above the
// keyboard, each box scrolled the least it can; the page itself never
// scrolls
const reveal = (): void => {
  const field = toReveal
  if (field === null || field !== document.activeElement) {
    toReveal = null
    return
  }
  const viewport = window.visualViewport
  const shownBottom =
    viewport === null
      ? window.innerHeight
      : viewport.offsetTop + viewport.height
  for (
    let box = field.parentElement;
    box !== null && box !== document.body;
    box = box.parentElement
  ) {
    if (!scrolls(box)) {
      continue
    }
    const frame = box.getBoundingClientRect()
    const top = frame.top + REVEAL_MARGIN_PX
    const bottom = Math.min(frame.bottom, shownBottom) - REVEAL_MARGIN_PX
    const rect = field.getBoundingClientRect()
    if (rect.bottom > bottom) {
      box.scrollTop += Math.min(rect.bottom - bottom, rect.top - top)
    } else if (rect.top < top) {
      box.scrollTop -= top - rect.top
    }
  }
}

const revealSoon = (field: HTMLElement): void => {
  toReveal = field
  window.requestAnimationFrame(reveal)
}

// A field focused from code takes no scroll of the page unless the caller
// asks for one
const focusFromCodeInPlace = (): void => {
  const focus = HTMLElement.prototype.focus
  HTMLElement.prototype.focus = function (
    this: HTMLElement,
    options?: FocusOptions,
  ) {
    if (textFieldOf(this) === this && options?.preventScroll === undefined) {
      focus.call(this, { ...options, preventScroll: true })
      revealSoon(this)
    } else {
      focus.call(this, options)
    }
  }
}

// Some kinds of input (`number`, `email`) have no selection to set
const trySelect = (
  field: TextField,
  start: number | null,
  end: number | null,
): void => {
  try {
    field.setSelectionRange(start, end)
  } catch {
    // Left where the focus put it
  }
}

// A tap on a field focuses it with no scroll of the page, the caret at the
// end of its text, as Safari puts it
const focusTapsInPlace = (): void => {
  let start: { x: number; y: number } | null = null
  document.addEventListener(
    'touchstart',
    (event) => {
      const touch = event.touches.item(0)
      start =
        event.touches.length === 1 && touch !== null
          ? { x: touch.clientX, y: touch.clientY }
          : null
    },
    { capture: true, passive: true },
  )
  document.addEventListener(
    'touchend',
    (event) => {
      const touch = event.changedTouches.item(0)
      const field = textFieldOf(event.target)
      const tapped =
        start !== null &&
        touch !== null &&
        event.touches.length === 0 &&
        Math.hypot(touch.clientX - start.x, touch.clientY - start.y) <=
          TAP_SLOP_PX
      // A field focused already with the keyboard open is left to Safari,
      // which moves the caret; one focused from code with no keyboard yet
      // takes a new focus, the one that brings the keyboard
      if (
        !tapped ||
        field === null ||
        !event.cancelable ||
        (field === document.activeElement && isOpen())
      ) {
        return
      }
      event.preventDefault()
      if (field === document.activeElement) {
        // Focused again, its selection kept (the words of the search, which
        // typing replaces)
        const { selectionStart, selectionEnd } = field
        field.blur()
        field.focus({ preventScroll: true })
        trySelect(field, selectionStart, selectionEnd)
      } else {
        field.focus({ preventScroll: true })
        const end = field.value.length
        trySelect(field, end, end)
      }
      revealSoon(field)
    },
    { capture: true, passive: false },
  )
}

// Set while the keyboard closes: the page has its whole height back before
// iOS says the area shown grew
let closing = false
let followArea: () => void = () => undefined

// The page as tall as the area above the keyboard while it is open, never
// scrolled
const followShownArea = (): void => {
  const viewport = window.visualViewport
  if (viewport === null) {
    return
  }
  const root = document.documentElement
  let wasOpen = false
  followArea = () => {
    // Not zoomed in: a pinch also makes the area shown smaller
    const keyboardUp =
      Math.abs(viewport.scale - 1) < 0.01 &&
      root.clientHeight - viewport.height >= KEYBOARD_MIN_PX
    if (!keyboardUp) {
      closing = false
    }
    const open = keyboardUp && !closing
    if (open) {
      root.style.setProperty('--visible-height', `${viewport.height}px`)
      root.dataset.keyboardOpen = ''
      // Laid out at its new height in the next frame
      window.requestAnimationFrame(reveal)
    } else {
      root.style.removeProperty('--visible-height')
      delete root.dataset.keyboardOpen
    }
    // Undone while it is open, and once as it closes: Safari may leave the
    // page scrolled
    if ((open || wasOpen) && window.scrollY !== 0) {
      window.scrollTo(0, 0)
    }
    wasOpen = open
  }
  viewport.addEventListener('resize', followArea)
  viewport.addEventListener('scroll', followArea)
  window.addEventListener('scroll', followArea)
}

// No text field keeps the focus: the page takes its whole height back once
// the touch that took the focus away is over, so the button it pressed does
// not move under the finger before its click
const releaseOnBlur = (): void => {
  let touching = false
  let pending = false
  const releaseLater = () => {
    window.setTimeout(() => {
      if (pending && !touching) {
        pending = false
        closing = true
        followArea()
      }
    })
  }
  document.addEventListener(
    'touchstart',
    () => {
      touching = true
    },
    { capture: true, passive: true },
  )
  const touchEnd = (event: TouchEvent) => {
    touching = event.touches.length > 0
    if (pending && !touching) {
      releaseLater()
    }
  }
  document.addEventListener('touchend', touchEnd, { capture: true })
  document.addEventListener('touchcancel', touchEnd, { capture: true })
  document.addEventListener('focusout', (event) => {
    const next = event.relatedTarget
    if (!(next instanceof HTMLElement) || textFieldOf(next) !== next) {
      pending = true
      releaseLater()
    }
  })
  document.addEventListener('focusin', (event) => {
    if (
      event.target instanceof HTMLElement &&
      textFieldOf(event.target) === event.target
    ) {
      pending = false
      closing = false
      followArea()
    }
  })
}

// Once, on start, by each app
export const followKeyboard = (): void => {
  if (typeof window === 'undefined' || !isIos()) {
    return
  }
  focusFromCodeInPlace()
  focusTapsInPlace()
  followShownArea()
  releaseOnBlur()
}
