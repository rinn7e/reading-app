/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// The sync server: it keeps one sealed box per sync key, which it cannot
// open (the reader encrypts it with the key first, `src/sync/crypto.ts`).
// `/sync/<id>`:
// - GET: the box and its version, 404 when there is none yet, or 410 when
//   its account was deleted;
// - PUT `{ data, version }`: stores a new box, if `version` is still the
//   version stored (none for the first box), else 409 with the version
//   stored, so the reader merges with it and tries again; 410 when the
//   account was deleted;
// - DELETE: deletes the account: the box goes, and the address is kept as
//   deleted (no data), so no device of the key makes a box there again.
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
  // Deletes the box and keeps the address as deleted, in that order of
  // effect: a first box written meanwhile is refused (`put`)
  remove: (id: string, now: number) => Promise<void>
  // Whether the account of the address was deleted
  isDeleted: (id: string) => Promise<boolean>
}

// The answer for an address whose account was deleted, which a device
// tells apart from no box yet: it is logged out and cleared
const GONE = { error: 'The account of this sync key was deleted' }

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
    // The mark first: a delete that marked the address but failed to drop
    // the box still answers that the account is gone
    if (await store.isDeleted(id)) {
      return json(410, GONE)
    }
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
    await store.remove(id, now)
    return json(200, {})
  }
  if (await store.isDeleted(id)) {
    return json(410, GONE)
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
    // The account may have been deleted since the check above
    if (await store.isDeleted(id)) {
      return json(410, GONE)
    }
    const stored = await store.get(id)
    return json(409, { version: stored?.version ?? null })
  }
  return json(200, { version })
}

// Kept in memory, for the dev server and the tests
export const memoryStore = (): SyncStore => {
  const boxes = new Map<string, StoredBox>()
  const deleted = new Set<string>()
  return {
    get: async (id) => boxes.get(id) ?? null,
    put: async (id, data, expected) => {
      if (deleted.has(id)) {
        return null
      }
      const current = boxes.get(id)?.version ?? null
      if (current !== expected) {
        return null
      }
      const version = (current ?? 0) + 1
      boxes.set(id, { version, data })
      return version
    },
    remove: async (id) => {
      deleted.add(id)
      boxes.delete(id)
    },
    isDeleted: async (id) => deleted.has(id),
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
// everywhere, so the check of the version holds (the tables: `schema.sql`;
// a deleted account is a row of `deleted_boxes`, which a first box never
// passes, as its insert checks it in the same statement)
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
              'INSERT INTO boxes (id, version, data, updated_at) SELECT ?, 1, ?, ? WHERE NOT EXISTS (SELECT 1 FROM deleted_boxes WHERE id = ?) ON CONFLICT (id) DO NOTHING',
            )
            .bind(id, data, now, id)
            .run()
        : await db
            .prepare(
              'UPDATE boxes SET version = version + 1, data = ?, updated_at = ? WHERE id = ? AND version = ?',
            )
            .bind(data, now, id, expected)
            .run()
    return result.meta.changes === 1 ? (expected ?? 0) + 1 : null
  },
  remove: async (id, now) => {
    // The mark first, so a first box written between the two is refused
    await db
      .prepare(
        'INSERT INTO deleted_boxes (id, deleted_at) VALUES (?, ?) ON CONFLICT (id) DO NOTHING',
      )
      .bind(id, now)
      .run()
    await db.prepare('DELETE FROM boxes WHERE id = ?').bind(id).run()
  },
  isDeleted: async (id) =>
    (await db
      .prepare('SELECT 1 AS deleted FROM deleted_boxes WHERE id = ?')
      .bind(id)
      .first<{ deleted: number }>()) !== null,
})
