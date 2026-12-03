/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import { themeView } from '../src/settings/view'
import {
  DEFAULT_THEME,
  type ThemeModel,
  type ThemeMsg,
} from '../src/theme/theme'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const containers: HTMLElement[] = []
afterEach(() => {
  containers.splice(0).forEach((container) => container.remove())
})

const render = (theme: ThemeModel, sent: ThemeMsg[], contents = false) => {
  const container = document.createElement('div')
  document.body.append(container)
  containers.push(container)
  act(() => {
    createRoot(container).render(
      themeView({
        theme,
        systemDark: false,
        contents,
        send: (msg) => sent.push(msg),
      }),
    )
  })
  return container
}

const switchOf = (container: HTMLElement) =>
  container.querySelector<HTMLButtonElement>(
    '[role="switch"][aria-label="Darker text"]',
  )

// The color of the Aa of each tile, as the browser reads it back
const tileColors = (container: HTMLElement) =>
  [
    ...container.querySelectorAll<HTMLButtonElement>(
      '[role="radiogroup"][aria-label="Theme"] button',
    ),
  ].map((tile) => tile.style.color)

const resetOf = (container: HTMLElement) =>
  [...container.querySelectorAll('button')].find(
    (button) => button.textContent === 'Reset',
  )

describe('the Darker text switch of the Customize tab', () => {
  it('is off by default, the tiles in the text of before', () => {
    const sent: ThemeMsg[] = []
    const container = render({ ...DEFAULT_THEME, scheme: 'light' }, sent)
    const toggle = switchOf(container)
    expect(toggle?.getAttribute('aria-checked')).toBe('false')
    expect(tileColors(container)).toEqual([
      'rgb(31, 35, 40)',
      'rgb(7, 54, 66)',
      'rgb(56, 58, 66)',
    ])
    act(() => toggle?.click())
    expect(sent).toEqual([{ _tag: 'SetDarkerText', on: true }])
  })

  it('shows the darker shade on the tiles while on', () => {
    const sent: ThemeMsg[] = []
    const container = render(
      { ...DEFAULT_THEME, scheme: 'light', darkerText: true },
      sent,
    )
    const toggle = switchOf(container)
    expect(toggle?.getAttribute('aria-checked')).toBe('true')
    expect(tileColors(container)).toEqual([
      'rgb(0, 0, 0)',
      'rgb(10, 10, 10)',
      'rgb(30, 31, 36)',
    ])
    act(() => toggle?.click())
    expect(sent).toEqual([{ _tag: 'SetDarkerText', on: false }])
  })

  it('lets Reset turn it off when it is the only change', () => {
    expect(resetOf(render(DEFAULT_THEME, []))?.disabled).toBe(true)
    const sent: ThemeMsg[] = []
    const reset = resetOf(render({ ...DEFAULT_THEME, darkerText: true }, sent))
    expect(reset?.disabled).toBe(false)
    act(() => reset?.click())
    expect(sent).toEqual([{ _tag: 'Reset' }])
  })
})

describe('the switch of the chapters missing from the contents', () => {
  const missingOf = (container: HTMLElement) =>
    container.querySelector<HTMLButtonElement>(
      '[role="switch"][aria-label="Add chapters missing from the contents"]',
    )

  it('shows only in an app with contents, on by default', () => {
    expect(missingOf(render(DEFAULT_THEME, []))).toBeNull()
    const sent: ThemeMsg[] = []
    const toggle = missingOf(render(DEFAULT_THEME, sent, true))
    expect(toggle?.getAttribute('aria-checked')).toBe('true')
    act(() => toggle?.click())
    expect(sent).toEqual([{ _tag: 'SetAddMissingChapters', on: false }])
  })

  it('turns on again, and lets Reset bring it back', () => {
    const sent: ThemeMsg[] = []
    const off = { ...DEFAULT_THEME, addMissingChapters: false }
    const container = render(off, sent, true)
    const toggle = missingOf(container)
    expect(toggle?.getAttribute('aria-checked')).toBe('false')
    act(() => toggle?.click())
    const reset = resetOf(container)
    expect(reset?.disabled).toBe(false)
    act(() => reset?.click())
    expect(sent).toEqual([
      { _tag: 'SetAddMissingChapters', on: true },
      { _tag: 'Reset' },
    ])
  })
})
