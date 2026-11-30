/**
 * @vitest-environment node
 */
/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { deriveSyncKeys, open, seal } from '../src/sync/crypto'

const KEY = 'acid-acorn-abacus-agent-alarm-album'

describe('the keys of a sync key in two apps', () => {
  it('give each app its own address and token for the same words', async () => {
    const a = await deriveSyncKeys(KEY, 'app-a-sync-v1')
    const b = await deriveSyncKeys(KEY, 'app-b-sync-v1')
    expect(a.id).not.toBe(b.id)
    expect(a.token).not.toBe(b.token)
    expect((await deriveSyncKeys(KEY, 'app-a-sync-v1')).id).toBe(a.id)
  })

  it('never open the box of another app', async () => {
    const a = await deriveSyncKeys(KEY, 'app-a-sync-v1')
    const b = await deriveSyncKeys(KEY, 'app-b-sync-v1')
    const box = await seal(a.cryptoKey, 'the places of app a')
    expect(await open(a.cryptoKey, box)).toBe('the places of app a')
    await expect(open(b.cryptoKey, box)).rejects.toThrow()
  })
})
