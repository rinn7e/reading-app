/**
 * @vitest-environment node
 */
/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { deriveSyncKeys, open, seal, sha256Hex } from '../src/sync/crypto'

const KEY = 'acid-acorn-abacus-agent-alarm-album'

describe('the keys of a sync key', () => {
  it('give the same address and token every time, the address the hash of the token', async () => {
    const keys = await deriveSyncKeys(KEY)
    expect(keys.id).toMatch(/^[0-9a-f]{64}$/)
    expect(keys.token).toMatch(/^[0-9a-f]{64}$/)
    expect(keys.id).not.toBe(keys.token)
    const tokenBytes = Uint8Array.from(keys.token.match(/../g) ?? [], (pair) =>
      parseInt(pair, 16),
    )
    expect(await sha256Hex(tokenBytes)).toBe(keys.id)
    expect((await deriveSyncKeys(KEY)).id).toBe(keys.id)
    expect((await deriveSyncKeys(`${KEY}x`)).id).not.toBe(keys.id)
  })

  it('keep the address of the boxes synced before the derivation was shared', async () => {
    // The salt of the RSS reader never changes: a new one would move every
    // box out of reach of the keys that made it
    expect((await deriveSyncKeys(KEY)).id).toBe(
      '4339f9135923b1ea727aa3f94e77b2a7f447c752439592ffa94e7679f35a57e4',
    )
  })

  it('seal a text that only the same key opens', async () => {
    const keys = await deriveSyncKeys(KEY)
    const text = JSON.stringify({ hello: 'world'.repeat(100) })
    const box = await seal(keys.cryptoKey, text)
    expect(box).not.toContain('world')
    expect(await open(keys.cryptoKey, box)).toBe(text)
    const other = await deriveSyncKeys('zoom-zoom-zoom-zoom-zoom-zoom')
    await expect(open(other.cryptoKey, box)).rejects.toThrow()
  })
})
