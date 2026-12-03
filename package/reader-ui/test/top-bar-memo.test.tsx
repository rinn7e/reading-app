/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import {
  type LayoutConfig,
  layoutWith,
  topBarStateOf,
} from '../src/layout/layout'
import { TopBarMemo, type TopBarMsg } from '../src/layout/view'
import { DEFAULT_PROFILE, type ProfileState } from '../src/profile/profile'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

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
const LABELS = {
  feeds: { label: 'Feeds', icon: 'F' },
  content: { label: 'Reader', icon: 'R' },
}

let container: HTMLElement | null = null

afterEach(() => {
  container?.remove()
  container = null
})

// The top bar of an app with back and forward (the ebook reader), and the
// messages its buttons sent
const render = (profile: ProfileState = DEFAULT_PROFILE) => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const sent: TopBarMsg<Panel>[] = []
  const element = document.createElement('div')
  document.body.append(element)
  container = element
  const root = createRoot(element)
  act(() =>
    root.render(
      <TopBarMemo
        bar={topBarStateOf(layoutWith(null, CONFIG), CONFIG)}
        config={CONFIG}
        labels={LABELS}
        logo='LOGO'
        searchOpen={false}
        settings={{
          profile,
          appName: 'App',
          title: 'Settings',
          open: false,
        }}
        navigation={{
          canBack: true,
          canForward: false,
          backTitle: 'Back (Cmd [)',
          forwardTitle: 'Forward (Cmd ])',
        }}
        titleBar={null}
        dispatch={(msg) => {
          sent.push(msg)
        }}
      />,
    ),
  )
  const button = (label: string) => {
    const found = element.querySelector(`button[aria-label="${label}"]`)
    if (!(found instanceof HTMLButtonElement)) {
      throw new Error(`no ${label} button`)
    }
    return found
  }
  return { sent, button, root }
}

describe('the top bar as a memo component', () => {
  it('draws back and forward from its navigation, and sends a move', () => {
    const { sent, button, root } = render()
    // Its title, the shortcut, is in its tooltip, not a native one
    expect(button('Back').hasAttribute('title')).toBe(false)
    expect(button('Forward').disabled).toBe(true)
    act(() => button('Back').click())
    expect(sent).toEqual([{ _tag: 'MoveInHistory', by: -1 }])
    act(() => root.unmount())
  })

  it('sends the press on the settings button', () => {
    const { sent, button, root } = render()
    act(() => button('Settings of App').click())
    expect(sent).toEqual([{ _tag: 'OpenSettings' }])
    act(() => root.unmount())
  })

  it('says Settings with no sync account, and the name of the profile with one', () => {
    const none = render(null)
    expect(none.button('Settings').textContent).toBe('Settings')
    act(() => none.root.unmount())
    const named = render({ name: 'Work', seed: 3, changedAt: 0 })
    expect(named.button('Settings of Work').textContent).toBe('Work')
    act(() => named.root.unmount())
  })
})
