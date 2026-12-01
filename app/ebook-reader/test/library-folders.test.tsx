/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { DEFAULT_PROFILE } from 'reader-ui/profile/profile'
import { DEFAULT_THEME } from 'reader-ui/theme/theme'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  DialogMemo,
  type DialogShown,
  type FolderRow,
} from '../src/renderer/dialog'
import { type Msg } from '../src/renderer/type'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const LAST_FOLDER_LINE =
  'There must be at least one library folder: add another one before removing this one.'

const libraryTab = (folders: FolderRow[]): DialogShown => ({
  _tag: 'Settings',
  tab: 'library',
  profile: DEFAULT_PROFILE,
  sync: { _tag: 'Off', joinKey: '', joinError: null, confirmReplace: false },
  theme: DEFAULT_THEME,
  workerVersion: { _tag: 'Loading' },
  systemDark: false,
  folders,
  drive: {
    status: null,
    connected: false,
    email: null,
    count: 0,
    keyOn: false,
    busy: false,
  },
})

let root: Root
let container: HTMLElement
let sent: Msg[]

const show = (folders: FolderRow[]) =>
  act(() =>
    root.render(
      <DialogMemo
        dialog={libraryTab(folders)}
        dispatch={(msg) => {
          sent.push(msg)
        }}
      />,
    ),
  )

const removeButtons = () =>
  Array.from(
    container.querySelectorAll<HTMLButtonElement>(
      'button[aria-label^="Remove "]',
    ),
  )

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  sent = []
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('the library folders of the settings', () => {
  it('keep the only folder, saying why', () => {
    show([{ folder: '/Books', count: 2, addTo: true }])
    const [remove] = removeButtons()
    expect(remove?.disabled).toBe(true)
    act(() => remove?.click())
    expect(sent).toEqual([])
    expect(container.textContent).toContain(LAST_FOLDER_LINE)
  })

  it('remove either of two folders', () => {
    show([
      { folder: '/Books', count: 2, addTo: true },
      { folder: '/More', count: 0, addTo: false },
    ])
    const buttons = removeButtons()
    expect(buttons.map((button) => button.disabled)).toEqual([false, false])
    act(() => buttons[1]?.click())
    expect(sent).toEqual([{ _tag: 'RemoveFolder', folder: '/More' }])
    expect(container.textContent).not.toContain(LAST_FOLDER_LINE)
  })
})
