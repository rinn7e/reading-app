/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  NO_TOAST,
  type ToastModel,
  type ToastMsg,
  showToast,
  toastUpdate,
} from '../src/toast/toast'
import { ToastMemo } from '../src/toast/view'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const show = (model: ToastModel) =>
  act(() => root.render(<ToastMemo {...model} />))

const after = (msgs: ToastMsg[], from: ToastModel = NO_TOAST): ToastModel =>
  msgs.reduce(
    (model, msg) => toastUpdate(msg, model, { reducedMotion: false })[0],
    from,
  )

const region = () => container.querySelector('[role="status"]')
const card = () => region()?.firstElementChild ?? null

describe('the view of the toast', () => {
  it('keeps its live region on the page with no toast, so the next one is heard', () => {
    show(NO_TOAST)
    expect(region()?.getAttribute('aria-live')).toBe('polite')
    expect(region()?.textContent).toBe('')
  })

  it('puts the text in the region, fading in, then still, then fading out', () => {
    const entering = after([showToast('Share link copied', 'Done')])
    show(entering)
    expect(region()?.textContent).toBe('Share link copied')
    expect(card()?.className).toContain('toast-entering')
    const shown = after([{ _tag: 'Next', seq: entering.seq }], entering)
    show(shown)
    expect(card()?.className).not.toContain('toast-entering')
    expect(card()?.className).not.toContain('toast-leaving')
    show(after([{ _tag: 'Next', seq: shown.seq }], shown))
    expect(card()?.className).toContain('toast-leaving')
  })

  it('draws a new card for a toast that replaces another, so it fades in again', () => {
    const first = after([showToast('Link copied', 'Done')])
    show(first)
    const firstCard = card()
    show(after([showToast('Could not copy the link', 'Failed')], first))
    expect(card()).not.toBe(firstCard)
    expect(region()?.textContent).toBe('Could not copy the link')
  })

  it('draws an icon for each tone', () => {
    const iconOf = (msg: ToastMsg) => {
      show(after([msg]))
      return card()?.querySelector('svg')?.getAttribute('class') ?? ''
    }
    expect(iconOf(showToast('Link copied', 'Done'))).toContain(
      'tabler-icon-check',
    )
    expect(iconOf(showToast('Could not copy', 'Failed'))).toContain(
      'tabler-icon-alert-circle',
    )
    expect(iconOf(showToast('No new books found', 'Info'))).toContain(
      'tabler-icon-info-circle',
    )
  })
})
