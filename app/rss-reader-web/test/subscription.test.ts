/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { layoutWith } from 'reader-ui/layout/layout'
import { showToast, showToastCmd } from 'reader-ui/toast/toast'
import { describe, expect, it, vi } from 'vitest'

import { LAYOUT } from '../src/app'
import { subscriptions } from '../src/subscription'
import { type Msg } from '../src/type'
import { modelWith } from '../src/update'

describe('the toasts the shared components ask for', () => {
  it('reach the toast of the page', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }))
    const sent: Msg[] = []
    const sub = subscriptions(modelWith(layoutWith(null, LAYOUT)))
    sub.init((msg) => sent.push(msg))
    showToastCmd<never>('Set up like MacBook', 'Done').execute(() => undefined)
    sub.release()
    vi.unstubAllGlobals()
    expect(sent).toContainEqual({
      _tag: 'Toast',
      msg: showToast('Set up like MacBook', 'Done'),
    })
  })
})
