/**
 * @vitest-environment node
 */
/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'

import { type D1Like, d1Store, handleSync, memoryStore } from '../src/sync'

// The D1 store on a SQLite database in memory, made by `schema.sql` itself
const sqliteStore = () => {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'))
  const d1: D1Like = {
    prepare: (query) => ({
      bind: (...values) => {
        const statement = db.prepare(query)
        const params = values as (string | number)[]
        return {
          first: <T>() =>
            Promise.resolve(
              (statement.get(...params) as T | undefined) ?? null,
            ),
          run: () =>
            Promise.resolve({
              meta: { changes: Number(statement.run(...params).changes) },
            }),
        }
      },
    }),
  }
  return d1Store(d1)
}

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
    expect((await handleSync(send('GET', id), id, store, 0)).status).toBe(410)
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

  for (const [name, makeStore] of [
    ['in memory', memoryStore],
    ['in D1', sqliteStore],
  ] as const) {
    it(`keeps a deleted account deleted (${name})`, async () => {
      const { id, token } = await keyPair(7)
      const other = await keyPair(8)
      const store = makeStore()
      const put = (
        key: { id: string; token: string },
        version: number | null,
      ) =>
        handleSync(
          send('PUT', key.id, {
            token: key.token,
            body: { data: 'b', version },
          }),
          key.id,
          store,
          0,
        )
      expect((await put({ id, token }, null)).status).toBe(200)
      expect((await put(other, null)).status).toBe(200)
      expect(
        (await handleSync(send('DELETE', id, { token }), id, store, 5)).status,
      ).toBe(200)
      // Another device of the key finds it gone, told apart from no box yet
      const got = await handleSync(send('GET', id), id, store, 0)
      expect(got.status).toBe(410)
      expect(await got.json()).toEqual({
        error: 'The account of this sync key was deleted',
      })
      // and cannot make it again, as a first box or over the last version
      expect((await put({ id, token }, null)).status).toBe(410)
      expect((await put({ id, token }, 1)).status).toBe(410)
      expect((await handleSync(send('GET', id), id, store, 0)).status).toBe(410)
      // Deleting again is fine, and other keys go on
      expect(
        (await handleSync(send('DELETE', id, { token }), id, store, 6)).status,
      ).toBe(200)
      expect((await put(other, 1)).status).toBe(200)
      // A box that never was can still be made
      const fresh = await keyPair(9)
      expect(
        (await handleSync(send('GET', fresh.id), fresh.id, store, 0)).status,
      ).toBe(404)
      expect((await put(fresh, null)).status).toBe(200)
    })
  }

  it('refuses a first box of a deleted account in the statement that writes it (D1)', async () => {
    const { id } = await keyPair(7)
    const store = sqliteStore()
    await store.remove(id, 5)
    // Past the check of the handler: the insert itself refuses
    expect(await store.put(id, 'b', null, 0)).toBeNull()
    expect(await store.get(id)).toBeNull()
  })

  it('says an account is gone once it is marked, even if its box is still there', async () => {
    const { id, token } = await keyPair(7)
    const memory = memoryStore()
    // A delete that marked the address, then failed to drop the box
    const store = {
      ...memory,
      remove: async () => {
        throw new Error('D1 failed')
      },
      isDeleted: async () => true,
    }
    await handleSync(
      send('PUT', id, { token, body: { data: 'b', version: null } }),
      id,
      memory,
      0,
    )
    expect((await handleSync(send('GET', id), id, store, 0)).status).toBe(410)
  })
})
