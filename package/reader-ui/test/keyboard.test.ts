/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import { followKeyboard, isIos } from '../src/keyboard'

// The area shown of an iPhone, as `visualViewport` tells it
class FakeViewport extends EventTarget {
  height = 800
  offsetTop = 0
  scale = 1
}

const viewport = new FakeViewport()
const root = document.documentElement
const realFocus = HTMLElement.prototype.focus
const realRaf = window.requestAnimationFrame

// What the focus of the browser was asked, under the one `followKeyboard`
// puts in its place, which then focuses as the browser does
const focused: [Element, FocusOptions | undefined][] = []

const showArea = (height: number, scale = 1) => {
  viewport.height = height
  viewport.scale = scale
  viewport.dispatchEvent(new Event('resize'))
}

const isOpen = () => root.dataset.keyboardOpen !== undefined

// A touch of one finger at a point, as iOS sends it
const touch = (
  target: Element,
  type: 'touchstart' | 'touchend',
  x: number,
  y: number,
): Event => {
  const event = new Event(type, { bubbles: true, cancelable: true })
  const points = { length: 1, item: () => ({ clientX: x, clientY: y }) }
  const none = { length: 0, item: () => null }
  Object.defineProperties(event, {
    touches: { value: type === 'touchstart' ? points : none },
    changedTouches: { value: points },
  })
  target.dispatchEvent(event)
  return event
}

const tap = (target: Element, x = 10, y = 10) => {
  touch(target, 'touchstart', x, y)
  return touch(target, 'touchend', x, y)
}

// The next turn of the event loop, where the page takes its height back
const nextTask = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0)
  })

let field: HTMLInputElement
let button: HTMLButtonElement

describe('the on-screen keyboard of iOS', () => {
  beforeAll(() => {
    vi.stubGlobal('navigator', {
      ...navigator,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X)',
      maxTouchPoints: 5,
    })
    vi.stubGlobal('visualViewport', viewport)
    Object.defineProperty(root, 'clientHeight', {
      configurable: true,
      value: 800,
    })
    HTMLElement.prototype.focus = function (
      this: HTMLElement,
      options?: FocusOptions,
    ) {
      focused.push([this, options])
      realFocus.call(this, options)
    }
    // A frame at once, so what waits for one is seen
    window.requestAnimationFrame = (step) => {
      step(0)
      return 0
    }
    followKeyboard()
  })

  afterAll(() => {
    vi.unstubAllGlobals()
    HTMLElement.prototype.focus = realFocus
    window.requestAnimationFrame = realRaf
    Reflect.deleteProperty(root, 'clientHeight')
  })

  beforeEach(() => {
    field = document.createElement('input')
    field.type = 'search'
    field.value = 'lantern'
    button = document.createElement('button')
    document.body.append(field, button)
  })

  afterEach(async () => {
    field.remove()
    button.remove()
    // The keyboard closed, and the page back to its whole height
    await nextTask()
    showArea(800)
    focused.length = 0
  })

  it('is told by the browser', () => {
    expect(isIos()).toBe(true)
  })

  it('makes the page as tall as the area above it while it is open', () => {
    showArea(450)
    expect(isOpen()).toBe(true)
    expect(root.style.getPropertyValue('--visible-height')).toBe('450px')
    // A bar of Safari that hides is no keyboard
    showArea(760)
    expect(isOpen()).toBe(false)
    expect(root.style.getPropertyValue('--visible-height')).toBe('')
  })

  it('takes a pinch for no keyboard', () => {
    showArea(400, 2)
    expect(isOpen()).toBe(false)
  })

  it('focuses a text field from code with no scroll of the page', () => {
    field.focus()
    // A button, or a caller that says whether to scroll, is left alone
    button.focus()
    field.focus({ preventScroll: false })
    expect(focused).toEqual([
      [field, { preventScroll: true }],
      [button, undefined],
      [field, { preventScroll: false }],
    ])
  })

  it('focuses a field tapped with no scroll of the page, the caret at its end', () => {
    const event = tap(field)
    expect(event.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(field)
    expect(focused).toEqual([[field, { preventScroll: true }]])
    expect([field.selectionStart, field.selectionEnd]).toEqual([7, 7])
  })

  it('keeps the words selected of a field focused before the keyboard came', () => {
    field.focus()
    field.setSelectionRange(0, 7)
    focused.length = 0
    expect(tap(field).defaultPrevented).toBe(true)
    // Focused again, so the keyboard comes, with its words still selected
    expect(focused).toEqual([[field, { preventScroll: true }]])
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 7])
    // Once the keyboard is up, a tap is left to Safari, which moves the caret
    showArea(450)
    expect(tap(field).defaultPrevented).toBe(false)
  })

  it('leaves a drag and a tap on anything else to Safari', () => {
    touch(field, 'touchstart', 10, 10)
    expect(touch(field, 'touchend', 10, 40).defaultPrevented).toBe(false)
    expect(tap(button).defaultPrevented).toBe(false)
    expect(focused).toEqual([])
  })

  it('gives the page its height back once the touch that took the focus away is over', async () => {
    field.focus()
    showArea(450)
    touch(button, 'touchstart', 10, 10)
    field.blur()
    await nextTask()
    // The button pressed stays under the finger until its touch ends
    expect(isOpen()).toBe(true)
    touch(button, 'touchend', 10, 10)
    await nextTask()
    // Before iOS says the area grew
    expect(isOpen()).toBe(false)
    showArea(450)
    expect(isOpen()).toBe(false)
    // The keyboard gone, then open again
    showArea(800)
    showArea(450)
    expect(isOpen()).toBe(true)
  })

  it('keeps the page sized while the focus goes to another field', async () => {
    const other = document.createElement('textarea')
    document.body.append(other)
    field.focus()
    showArea(450)
    other.focus()
    await nextTask()
    expect(isOpen()).toBe(true)
    other.remove()
  })

  it('shows a field focused in the box that scrolls around it, above the keyboard', () => {
    const box = document.createElement('div')
    box.style.overflowY = 'auto'
    Object.defineProperties(box, {
      scrollHeight: { value: 1000 },
      clientHeight: { value: 600 },
    })
    box.getBoundingClientRect = () => new DOMRect(0, 0, 400, 600)
    // Below the area the keyboard leaves
    field.getBoundingClientRect = () => new DOMRect(0, 500, 400, 40)
    box.append(field)
    document.body.append(box)
    showArea(450)
    tap(field)
    // Its bottom (540) brought 8 px above the keyboard (450)
    expect(box.scrollTop).toBe(98)
    box.remove()
  })
})
