/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { deriveSyncKeys, open, seal } from './crypto'
import { type Snapshot, readSnapshot } from './snapshot'

// Talking to the sync server (`worker/sync.ts`): the snapshot of a key is
// sealed before it leaves (`seal`) and opened when it comes back (`open`)

export interface Pulled {
  // None before the first device of this key wrote one
  snapshot: Snapshot | null
  version: number | null
}

export type Pushed = { _tag: 'Stored'; version: number } | { _tag: 'Conflict' }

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

export const pullSnapshot = async (
  base: string,
  key: string,
): Promise<Pulled> => {
  const keys = await deriveSyncKeys(key)
  const response = await fetch(boxUrl(base, keys.id))
  if (response.status === 404) {
    return { snapshot: null, version: null }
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
  const read = readSnapshot(text)
  // Nothing is pushed after a failed pull, so a newer box stays as it is
  switch (read._tag) {
    case 'Read':
      return { snapshot: read.snapshot, version: box.version }
    case 'Newer':
      throw new Error(
        'The synced data comes from a newer version of the app: reload the page to update it',
      )
    case 'Broken':
      throw new Error('The synced data cannot be read')
  }
}

export const pushSnapshot = async (
  base: string,
  key: string,
  snapshot: Snapshot,
  version: number | null,
): Promise<Pushed> => {
  const keys = await deriveSyncKeys(key)
  const response = await fetch(boxUrl(base, keys.id), {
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
  if (!response.ok) {
    throw await failure(response, 'The sync server refused to store')
  }
  const body = (await response.json()) as { version: number }
  return { _tag: 'Stored', version: body.version }
}

// Forgets what the server keeps for a key
export const deleteSnapshot = async (
  base: string,
  key: string,
): Promise<void> => {
  const keys = await deriveSyncKeys(key)
  const response = await fetch(boxUrl(base, keys.id), {
    method: 'DELETE',
    headers: { 'X-Sync-Token': keys.token },
  })
  if (!response.ok && response.status !== 404) {
    throw await failure(response, 'The sync server refused to delete')
  }
}
