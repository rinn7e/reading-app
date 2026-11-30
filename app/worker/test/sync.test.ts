/**
 * @vitest-environment node
 */
/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { describe, expect, it } from 'vitest'

import { handleSync, memoryStore } from '../src/sync'

// A write token and the address it opens, as the reader makes them: the
// address is the SHA-256 of the token
const keyPair = async (fill: number) => {
  const tokenBytes = new Uint8Array(32).fill(fill)
  const hex = (bytes: Uint8Array) =>
    Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', tokenBytes),
  )
  return { id: hex(digest), token: hex(tokenBytes) }
}

const send = (
  method: string,
  id: string,
  { token, body }: { token?: string; body?: unknown } = {},
) =>
  new Request(`http://localhost/sync/${id}`, {
    method,
    headers: token === undefined ? {} : { 'X-Sync-Token': token },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

describe('the sync server', () => {
  it('stores a box for its key, by version, and refuses an old version', async () => {
    const { id, token } = await keyPair(7)
    const store = memoryStore()
    expect((await handleSync(send('GET', id), id, store, 0)).status).toBe(404)
    const first = await handleSync(
      send('PUT', id, { token, body: { data: 'box1', version: null } }),
      id,
      store,
      0,
    )
    expect(await first.json()).toEqual({ version: 1 })
    const stale = await handleSync(
      send('PUT', id, { token, body: { data: 'box2', version: null } }),
      id,
      store,
      0,
    )
    expect(stale.status).toBe(409)
    expect(await stale.json()).toEqual({ version: 1 })
    await handleSync(
      send('PUT', id, { token, body: { data: 'box2', version: 1 } }),
      id,
      store,
      0,
    )
    const got = await handleSync(send('GET', id), id, store, 0)
    expect(await got.json()).toEqual({ version: 2, data: 'box2' })
    expect(
      (await handleSync(send('DELETE', id, { token }), id, store, 0)).status,
    ).toBe(200)
    expect((await handleSync(send('GET', id), id, store, 0)).status).toBe(404)
  })

  it('refuses a write without the token of the key, and a bad address', async () => {
    const { id } = await keyPair(7)
    const store = memoryStore()
    const forged = await handleSync(
      send('PUT', id, {
        token: 'f'.repeat(64),
        body: { data: 'x', version: null },
      }),
      id,
      store,
      0,
    )
    expect(forged.status).toBe(403)
    expect(
      (await handleSync(send('GET', '../etc'), '../etc', store, 0)).status,
    ).toBe(404)
  })
})
