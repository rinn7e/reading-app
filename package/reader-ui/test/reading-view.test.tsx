/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import { READING_DEFAULTS, type ReadingMsg } from '../src/reading/reading'
import { readingView } from '../src/settings/view'

const COMPUTER_READING = READING_DEFAULTS.computer

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const containers: HTMLElement[] = []
afterEach(() => {
  containers.splice(0).forEach((container) => container.remove())
})

const render = (sent: ReadingMsg[]) => {
  const container = document.createElement('div')
  document.body.append(container)
  containers.push(container)
  act(() => {
    createRoot(container).render(
      readingView({
        reading: COMPUTER_READING,
        focused: false,
        send: (msg) => sent.push(msg),
      }),
    )
  })
  return container
}

describe('the Font row of the reading settings', () => {
  it('names each font and draws its button in it', () => {
    const sent: ReadingMsg[] = []
    const container = render(sent)
    const row = container.querySelector(
      '[role="radiogroup"][aria-label="Font"]',
    )
    const buttons = [...(row?.querySelectorAll('button') ?? [])]
    expect(
      buttons.map((button) => [
        button.textContent,
        button.style.fontFamily,
        button.getAttribute('aria-checked'),
      ]),
    ).toEqual([
      ['San Francisco', 'var(--reading-font-sans)', 'false'],
      ['Iowan', 'var(--reading-font-iowan)', 'true'],
      ['Palatino', 'var(--reading-font-palatino)', 'false'],
      ['New York', 'var(--reading-font-newyork)', 'false'],
    ])
    act(() => buttons[2]?.click())
    expect(sent).toEqual([{ _tag: 'SetFont', font: 'palatino' }])
  })
})
