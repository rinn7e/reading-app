/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { type LayoutConfig, layoutWith } from '../src/layout/layout'
import { type TitleBar, topBarView } from '../src/layout/view'

type Panel = 'feeds' | 'content'
const CONFIG: LayoutConfig<Panel> = {
  panels: ['feeds', 'content'],
  content: 'content',
  defaultOrder: ['feeds', 'content'],
  defaultWidths: { feeds: 16, content: 40 },
  growing: ['content', 'feeds'],
  storageKey: 'layout:v1',
  phonePage: 'InPlace',
  phoneFloating: 'InPlace',
  phoneDragEdge: {},
}

const topBar = (titleBar?: TitleBar, navigation?: string) => {
  const html = renderToStaticMarkup(
    topBarView({
      model: layoutWith(null, CONFIG),
      dispatch: () => undefined,
      config: CONFIG,
      labels: {
        feeds: { label: 'Feeds', icon: 'F' },
        content: { label: 'Reader', icon: 'R' },
      },
      logo: 'LOGO',
      navigation,
      titleBar,
    }),
  )
  const header = new DOMParser()
    .parseFromString(html, 'text/html')
    .querySelector('header')
  if (header === null) {
    throw new Error('no header')
  }
  return header
}

const leftColumn = (header: HTMLElement) => {
  const column = header.querySelector('nav > div')
  if (!(column instanceof HTMLElement)) {
    throw new Error('no left column')
  }
  return column
}

describe('the top bar', () => {
  it('is a plain bar of the page without a title bar (the RSS reader)', () => {
    const header = topBar()
    expect(header.getAttribute('style')).toBeNull()
    expect(header.hasAttribute('data-tauri-drag-region')).toBe(false)
    expect(header.querySelector('[data-tauri-drag-region]')).toBeNull()
    expect(header.className).toContain('py-1')
  })

  it('as the title bar, has its height, room for the window buttons, and moves the window', () => {
    const header = topBar({ height: 41, inset: 88 })
    expect(header.style.height).toBe('41px')
    // In the left column, so the logo stays on the middle of the window
    expect(header.style.paddingLeft).toBe('')
    expect(leftColumn(header).getAttribute('style')).toBe(
      'padding-left:max(0px, 88px - 0.5rem)',
    )
    expect(header.getAttribute('data-tauri-drag-region')).toBe('deep')
    // The logo is not a place to move the window from
    const logo = header.querySelector('nav > [data-tauri-drag-region="false"]')
    expect(logo?.textContent).toBe('LOGO')
  })

  it('shows back and forward first in the left column, never moving the window', () => {
    const header = topBar({ height: 41, inset: 88 }, 'NAV')
    const first = leftColumn(header).firstElementChild
    expect(first?.textContent).toBe('NAV')
    expect(first?.getAttribute('data-tauri-drag-region')).toBe('false')
    // Before the icons of the panels, and the logo still in the middle
    expect(leftColumn(header).textContent).toMatch(/^NAV/)
    expect(
      header.querySelector('nav > [data-tauri-drag-region="false"]')
        ?.textContent,
    ).toBe('LOGO')
  })

  it('leaves them out of a bar of an app without them, and out of the drag region without a title bar', () => {
    expect(leftColumn(topBar()).textContent).not.toContain('NAV')
    const plain = topBar(undefined, 'NAV')
    expect(
      leftColumn(plain).firstElementChild?.hasAttribute(
        'data-tauri-drag-region',
      ),
    ).toBe(false)
  })
})
