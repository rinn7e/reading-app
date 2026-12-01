/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { deriveSyncKeys, open, seal } from './crypto'
import { type SnapshotFormat, readSnapshotOf } from './snapshot'

// Talking to the sync server (`app/rss-reader-worker/src/sync.ts`): the
// snapshot of a key is sealed before it leaves (`seal`) and opened when it
// comes back (`open`). Every app talks to the same server, each with its
// own salt and snapshot format, so its boxes are its own

// The sync server as an app sees it
export interface SyncServer<S> {
  // The address of the routes, `<origin>/sync`
  url: string
  // The fixed salt of the app (`deriveSyncKeys`)
  salt: string
  format: SnapshotFormat<S>
  // What to say of a box of a newer release: how to update the app
  newer: string
}

export interface Pulled<S> {
  // None before the first device of this key wrote one
  snapshot: S | null
  version: number | null
}

export type Pushed = { _tag: 'Stored'; version: number } | { _tag: 'Conflict' }

// The account of the key was deleted (Delete account, on any device of
// it): the server answers 410 and keeps no box there any more, so this
// device is logged out and cleared, or a key just joined is refused
// (`AccountDeleted` of the sync component)
export class AccountDeletedError extends Error {
  constructor() {
    super('The account of this sync key was deleted')
  }
}

const boxUrl = (base: string, id: string) => `${base.replace(/\/$/, '')}/${id}`

const failure = async (response: Response, what: string): Promise<Error> => {
  let reason = `${response.status}`
  try {
    const body: unknown = await response.json()
    if (typeof body === 'object' && body !== null && 'error' in body) {
      reason = String((body as { error: unknown }).error)
    }
  } catch {
    // The status says enough
  }
  return new Error(`${what}: ${reason}`)
}

export const pullSnapshot = async <S>(
  server: SyncServer<S>,
  key: string,
): Promise<Pulled<S>> => {
  const keys = await deriveSyncKeys(key, server.salt)
  const response = await fetch(boxUrl(server.url, keys.id))
  if (response.status === 404) {
    return { snapshot: null, version: null }
  }
  if (response.status === 410) {
    throw new AccountDeletedError()
  }
  if (!response.ok) {
    throw await failure(response, 'The sync server refused to send')
  }
  const box = (await response.json()) as { version: number; data: string }
  let text: string
  try {
    text = await open(keys.cryptoKey, box.data)
  } catch {
    throw new Error('The synced data cannot be opened with this key')
  }
  const read = readSnapshotOf(server.format, text)
  // Nothing is pushed after a failed pull, so a newer box stays as it is
  switch (read._tag) {
    case 'Read':
      return { snapshot: read.snapshot, version: box.version }
    case 'Newer':
      throw new Error(
        `The synced data comes from a newer version of the app: ${server.newer}`,
      )
    case 'Broken':
      throw new Error('The synced data cannot be read')
  }
}

export const pushSnapshot = async <S>(
  server: SyncServer<S>,
  key: string,
  snapshot: S,
  version: number | null,
): Promise<Pushed> => {
  const keys = await deriveSyncKeys(key, server.salt)
  const response = await fetch(boxUrl(server.url, keys.id), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Sync-Token': keys.token },
    body: JSON.stringify({
      data: await seal(keys.cryptoKey, JSON.stringify(snapshot)),
      version,
    }),
  })
  if (response.status === 409) {
    return { _tag: 'Conflict' }
  }
  if (response.status === 410) {
    throw new AccountDeletedError()
  }
  if (!response.ok) {
    throw await failure(response, 'The sync server refused to store')
  }
  const body = (await response.json()) as { version: number }
  return { _tag: 'Stored', version: body.version }
}

// Forgets what the server keeps for a key
export const deleteSnapshot = async <S>(
  server: SyncServer<S>,
  key: string,
): Promise<void> => {
  const keys = await deriveSyncKeys(key, server.salt)
  const response = await fetch(boxUrl(server.url, keys.id), {
    method: 'DELETE',
    headers: { 'X-Sync-Token': keys.token },
  })
  if (!response.ok && response.status !== 404) {
    throw await failure(response, 'The sync server refused to delete')
  }
}
