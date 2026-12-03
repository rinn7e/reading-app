/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  NO_TOOLTIP,
  type Tooltip,
  type TooltipRootMsg,
  shownTooltipOf,
} from '../src/tooltip/tooltip'
import {
  TooltipMemo,
  TooltipProvider,
  TooltipTrigger,
  tip,
} from '../src/tooltip/view'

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

const tooltip = (phase: Tooltip['phase']): Tooltip => ({
  id: 'search',
  anchor: { top: 8, bottom: 40, left: 960, right: 992, viewportWidth: 1000 },
  content: tip('Search', 'The titles and the text'),
  phase,
})

// The pointer moves onto the button, or off it, as React hears it: a
// pointerover or pointerout of the type of pointer jsdom does not set
const point = (
  target: Element,
  type: 'pointerover' | 'pointerout',
  pointerType: string,
) => {
  const event = new MouseEvent(type, { bubbles: true })
  Object.defineProperty(event, 'pointerType', { value: pointerType })
  act(() => target.dispatchEvent(event))
}

// The microtasks queued meanwhile have run
const settled = () => new Promise<void>((resolve) => setTimeout(resolve))

describe('the view of the tooltip', () => {
  it('draws nothing while the open delay runs', () => {
    const model = { ...NO_TOOLTIP, tooltip: tooltip('Waiting') }
    act(() => root.render(<TooltipMemo tooltip={shownTooltipOf(model)} />))
    expect(container.innerHTML).toBe('')
  })

  it('shows its title and text, below a trigger near the top', () => {
    act(() => root.render(<TooltipMemo tooltip={tooltip('Shown')} />))
    const box = container.querySelector('[role="tooltip"]')
    expect(box?.textContent).toBe('SearchThe titles and the text')
    // Below: not moved up by its own height
    expect(box?.className).not.toContain('-translate-y-full')
    expect(box?.firstElementChild?.className).toContain('tooltip-shown')
  })

  it('fades out while it leaves', () => {
    act(() => root.render(<TooltipMemo tooltip={tooltip('Leaving')} />))
    expect(
      container.querySelector('[role="tooltip"]')?.firstElementChild?.className,
    ).toContain('tooltip-leaving')
  })
})

describe('a trigger', () => {
  const sent: TooltipRootMsg[] = []
  // The trigger of the open tooltip
  let openId: string | null = null
  const draw = (disabled: boolean) =>
    act(() =>
      root.render(
        <TooltipProvider dispatch={(msg) => sent.push(msg)} openId={openId}>
          <TooltipTrigger id='add' content={tip('Add a feed')}>
            <button type='button' aria-label='Add a feed' disabled={disabled}>
              +
            </button>
          </TooltipTrigger>
        </TooltipProvider>,
      ),
    )

  beforeEach(() => {
    sent.length = 0
    openId = 'add'
  })

  it('opens and closes its tooltip under a mouse, through the provider', () => {
    draw(false)
    const button = container.querySelector('button')!
    point(button, 'pointerover', 'mouse')
    point(button, 'pointerout', 'mouse')
    expect(sent.map((msg) => msg.msg._tag)).toEqual(['Hover', 'Leave'])
    expect(sent[0]?.msg).toMatchObject({
      id: 'add',
      content: tip('Add a feed'),
    })
  })

  it('shows none to a finger or a pen', () => {
    draw(false)
    const button = container.querySelector('button')!
    point(button, 'pointerover', 'touch')
    point(button, 'pointerover', 'pen')
    expect(sent).toEqual([])
  })

  it('keeps its button with no native title, a disabled one included', () => {
    draw(true)
    const button = container.querySelector('button')!
    expect(button.hasAttribute('title')).toBe(false)
    expect(button.getAttribute('aria-label')).toBe('Add a feed')
    // The wrapper takes the pointer for a disabled button
    point(button.parentElement!, 'pointerover', 'mouse')
    expect(sent.map((msg) => msg.msg._tag)).toEqual(['Hover'])
  })

  it('closes its tooltip when its button goes away under the mouse', async () => {
    draw(false)
    act(() =>
      root.render(
        <TooltipProvider dispatch={(msg) => sent.push(msg)} openId={openId}>
          {null}
        </TooltipProvider>,
      ),
    )
    // Sent once React is done committing
    await settled()
    expect(sent.map((msg) => msg.msg)).toEqual([{ _tag: 'Leave', id: 'add' }])
  })

  it('tells the tooltip a new content, as why the button is disabled', async () => {
    draw(false)
    act(() =>
      root.render(
        <TooltipProvider dispatch={(msg) => sent.push(msg)} openId={openId}>
          <TooltipTrigger id='add' content={tip('Add a feed', 'Not now')}>
            <button type='button' aria-label='Add a feed' disabled>
              +
            </button>
          </TooltipTrigger>
        </TooltipProvider>,
      ),
    )
    await settled()
    expect(sent.map((msg) => msg.msg)).toEqual([
      { _tag: 'Changed', id: 'add', content: tip('Add a feed', 'Not now') },
    ])
  })

  it('sends nothing when it goes or changes with no tooltip of its own open', async () => {
    openId = 'other'
    draw(false)
    draw(true)
    act(() =>
      root.render(
        <TooltipProvider dispatch={(msg) => sent.push(msg)} openId={openId}>
          {null}
        </TooltipProvider>,
      ),
    )
    await settled()
    expect(sent).toEqual([])
  })
})
