/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */

// The sync server: it keeps one sealed box per sync key, which it cannot
// open (the reader encrypts it with the key first, `src/sync/crypto.ts`).
// `/sync/<id>`:
// - GET: the box and its version, or 404 when there is none yet;
// - PUT `{ data, version }`: stores a new box, if `version` is still the
//   version stored (none for the first box), else 409 with the version
//   stored, so the reader merges with it and tries again;
// - DELETE: forgets the box.
// Writing needs the token of the key in `X-Sync-Token`: the id is the
// SHA-256 of the token, so the server checks it with nothing to keep.
// Shared by the Worker (stored in D1, `d1Store`) and the dev server (stored
// in memory, `memoryStore`)

export interface StoredBox {
  version: number
  data: string
}

export interface SyncStore {
  get: (id: string) => Promise<StoredBox | null>
  // The new version, or null when `expected` is no longer the version
  // stored
  put: (
    id: string,
    data: string,
    expected: number | null,
    now: number,
  ) => Promise<number | null>
  remove: (id: string) => Promise<void>
}

// A box past this is refused: a few thousand feeds and marks, compressed,
// stay far below it
export const MAX_BOX_CHARS = 1_000_000

const ID = /^[0-9a-f]{64}$/

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })

const sha256Hex = async (text: string): Promise<string> => {
  const bytes = Uint8Array.from(text.match(/../g) ?? [], (pair) =>
    parseInt(pair, 16),
  )
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}

const tokenFits = async (id: string, token: string | null): Promise<boolean> =>
  token !== null && ID.test(token) && (await sha256Hex(token)) === id

const readBody = async (
  request: Request,
): Promise<{ data: string; version: number | null } | null> => {
  try {
    const body: unknown = await request.json()
    if (typeof body !== 'object' || body === null) {
      return null
    }
    const { data, version } = body as Record<string, unknown>
    return typeof data === 'string' &&
      (version === null ||
        (typeof version === 'number' && Number.isInteger(version)))
      ? { data, version }
      : null
  } catch {
    return null
  }
}

// The answer to a request for `/sync/<id>` (`id` as it came in the path)
export const handleSync = async (
  request: Request,
  id: string,
  store: SyncStore,
  now: number,
): Promise<Response> => {
  if (!ID.test(id)) {
    return json(404, { error: 'No such sync box' })
  }
  if (request.method === 'GET') {
    const box = await store.get(id)
    return box === null
      ? json(404, { error: 'No sync box yet' })
      : json(200, box)
  }
  if (request.method !== 'PUT' && request.method !== 'DELETE') {
    return json(405, { error: 'Only GET, PUT and DELETE' })
  }
  if (!(await tokenFits(id, request.headers.get('X-Sync-Token')))) {
    return json(403, { error: 'This key cannot write here' })
  }
  if (request.method === 'DELETE') {
    await store.remove(id)
    return json(200, {})
  }
  const body = await readBody(request)
  if (body === null) {
    return json(400, { error: 'A box needs data and a version' })
  }
  if (body.data.length > MAX_BOX_CHARS) {
    return json(413, { error: 'The sync box is too big' })
  }
  const version = await store.put(id, body.data, body.version, now)
  if (version === null) {
    const stored = await store.get(id)
    return json(409, { version: stored?.version ?? null })
  }
  return json(200, { version })
}

// Kept in memory, for the dev server and the tests
export const memoryStore = (): SyncStore => {
  const boxes = new Map<string, StoredBox>()
  return {
    get: async (id) => boxes.get(id) ?? null,
    put: async (id, data, expected) => {
      const current = boxes.get(id)?.version ?? null
      if (current !== expected) {
        return null
      }
      const version = (current ?? 0) + 1
      boxes.set(id, { version, data })
      return version
    },
    remove: async (id) => {
      boxes.delete(id)
    },
  }
}

// The part of the D1 binding of a Worker this store uses
export interface D1Like {
  prepare: (query: string) => {
    bind: (...values: unknown[]) => {
      first: <T>() => Promise<T | null>
      run: () => Promise<{ meta: { changes: number } }>
    }
  }
}

// Kept in D1, the SQL database of Cloudflare: its writes are seen at once
// everywhere, so the check of the version holds (the table: `schema.sql`)
export const d1Store = (db: D1Like): SyncStore => ({
  get: (id) =>
    db
      .prepare('SELECT version, data FROM boxes WHERE id = ?')
      .bind(id)
      .first<StoredBox>(),
  put: async (id, data, expected, now) => {
    const result =
      expected === null
        ? await db
            .prepare(
              'INSERT INTO boxes (id, version, data, updated_at) VALUES (?, 1, ?, ?) ON CONFLICT (id) DO NOTHING',
            )
            .bind(id, data, now)
            .run()
        : await db
            .prepare(
              'UPDATE boxes SET version = version + 1, data = ?, updated_at = ? WHERE id = ? AND version = ?',
            )
            .bind(data, now, id, expected)
            .run()
    return result.meta.changes === 1 ? (expected ?? 0) + 1 : null
  },
  remove: async (id) => {
    await db.prepare('DELETE FROM boxes WHERE id = ?').bind(id).run()
  },
})
