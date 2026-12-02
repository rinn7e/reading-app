/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { deviceKind } from '../src/storage/steps'

// The steps several apps run, on the stored values of an app with the
// prefix `app:`

describe('the step that gives this device its kind', () => {
  const step = deviceKind('app:', () => 'phone')
  const KEY = 'app:settings-sync:v1'

  it('gives the device its kind and forgets the devices of the last sync', () => {
    const stored = {
      'app:theme:v1': { theme: 'cream' },
      [KEY]: {
        device: { id: 'a', name: 'iPhone' },
        account: { 'reading.font': ['sans', 3] },
        own: ['scheme'],
        at: 4,
        devices: { b: { name: 'Mac', at: 1, layout: null, own: {} } },
      },
    }
    expect(step(stored)).toEqual({
      'app:theme:v1': { theme: 'cream' },
      [KEY]: {
        device: { id: 'a', name: 'iPhone', kind: 'phone' },
        account: { 'reading.font': ['sans', 3] },
        own: ['scheme'],
        at: 4,
        devices: {},
      },
    })
  })

  it('leaves a device not made yet, and nothing kept, as they are', () => {
    expect(step({ [KEY]: { device: null, devices: {} } })).toEqual({
      [KEY]: { device: null, devices: {} },
    })
    expect(step({ 'app:theme:v1': 1 })).toEqual({ 'app:theme:v1': 1 })
    expect(step({ [KEY]: 'broken' })).toEqual({ [KEY]: 'broken' })
  })
})
