/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import {
  type DevicesShown,
  devicesShownOf,
  devicesView,
} from '../src/sync/devices'
import { EMPTY_SETTINGS_SYNC, type SettingsSyncMsg } from '../src/sync/settings'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const containers: HTMLElement[] = []
afterEach(() => {
  containers.splice(0).forEach((container) => container.remove())
})

const SHOWN: DevicesShown = {
  devices: [
    { id: 'phone', name: 'Phone', kind: 'phone', here: true },
    { id: 'mac', name: 'MacBook', kind: 'computer', here: false },
  ],
  own: ['scheme'],
}

const render = (
  shown: DevicesShown,
  sent: SettingsSyncMsg[],
  pages = true,
  contents = true,
) => {
  const container = document.createElement('div')
  document.body.append(container)
  containers.push(container)
  act(() => {
    createRoot(container).render(
      devicesView({
        shown,
        pages,
        contents,
        dispatch: (msg) => sent.push(msg),
      }),
    )
  })
  return container
}

describe('the devices of the sync key in the Sync section', () => {
  it('shows none while the key is off or this device has no id', () => {
    const model = {
      ...EMPTY_SETTINGS_SYNC,
      device: { id: 'a', name: 'Mac', kind: 'computer' as const },
    }
    expect(devicesShownOf(model, false)).toBeNull()
    expect(devicesShownOf(EMPTY_SETTINGS_SYNC, true)).toBeNull()
    expect(devicesShownOf(model, true)).toEqual({
      devices: [{ id: 'a', name: 'Mac', kind: 'computer', here: true }],
      own: [],
    })
  })

  it('names this device in a field, and renames it once left', () => {
    const sent: SettingsSyncMsg[] = []
    const container = render(SHOWN, sent)
    const field = container.querySelector<HTMLInputElement>(
      'input[aria-label="Name of this device"]',
    )
    expect(field?.value).toBe('Phone')
    act(() => {
      field?.focus()
      if (field !== null) {
        field.value = 'Kitchen'
      }
      field?.blur()
    })
    expect(sent).toEqual([{ _tag: 'Rename', name: 'Kitchen' }])
  })

  it('shows the name again when the field is left empty or padded', () => {
    const sent: SettingsSyncMsg[] = []
    const container = render(SHOWN, sent)
    const field = container.querySelector<HTMLInputElement>(
      'input[aria-label="Name of this device"]',
    )
    for (const typed of ['   ', '  Phone ']) {
      act(() => {
        field?.focus()
        if (field !== null) {
          field.value = typed
        }
        field?.blur()
      })
      expect(field?.value).toBe('Phone')
    }
    expect(sent).toEqual([])
  })

  it('sets this device up like another', () => {
    const sent: SettingsSyncMsg[] = []
    const container = render(SHOWN, sent)
    act(() => {
      container
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Set up like this: MacBook"]',
        )
        ?.click()
    })
    expect(sent).toEqual([{ _tag: 'SetUpLike', id: 'mac' }])
  })

  it('switches each setting kept on this device', () => {
    const sent: SettingsSyncMsg[] = []
    const container = render(SHOWN, sent)
    const appearance = container.querySelector<HTMLButtonElement>(
      '[role="group"][aria-label="Customize"] [role="switch"][aria-label="Appearance"]',
    )
    expect(appearance?.getAttribute('aria-checked')).toBe('true')
    const font = container.querySelector<HTMLButtonElement>(
      '[role="group"][aria-label="Reader (phones)"] [role="switch"][aria-label="Font"]',
    )
    expect(font?.getAttribute('aria-checked')).toBe('false')
    act(() => {
      appearance?.click()
      font?.click()
    })
    expect(sent).toEqual([
      { _tag: 'SetOwn', name: 'scheme', own: false },
      { _tag: 'SetOwn', name: 'reading.font', own: true },
    ])
  })

  it('says which kind each device is, and which settings go with this kind', () => {
    const container = render(SHOWN, [])
    expect(container.textContent).toContain('This device, phone')
    expect(container.textContent).toContain('MacBook')
    expect(container.textContent).toContain('Computer')
    expect(container.textContent).toContain(
      'the reader settings on every phone of the key: the computers keep their own',
    )
  })

  it('offers to keep the Mode here only in an app that reads in pages', () => {
    const switchOf = (container: HTMLElement) =>
      container.querySelector('[role="switch"][aria-label="Mode"]')
    expect(switchOf(render(SHOWN, []))).not.toBeNull()
    expect(switchOf(render(SHOWN, [], false))).toBeNull()
  })

  it('offers to keep the chapters missing from the contents here only in an app with contents', () => {
    const switchOf = (container: HTMLElement) =>
      container.querySelector(
        '[role="switch"][aria-label="Add chapters missing from the contents"]',
      )
    const sent: SettingsSyncMsg[] = []
    const shown = switchOf(render(SHOWN, sent))
    expect(shown).not.toBeNull()
    act(() => (shown as HTMLButtonElement).click())
    expect(sent).toEqual([
      { _tag: 'SetOwn', name: 'addMissingChapters', own: true },
    ])
    expect(switchOf(render(SHOWN, [], false, false))).toBeNull()
  })
})
