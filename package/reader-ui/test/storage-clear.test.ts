/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it, vi } from 'vitest'

import { clearDevice } from '../src/storage/clear'
import {
  OutdatedPageError,
  type Schema,
  type StorageLike,
  prepareStorage,
  storeOf,
} from '../src/storage/schema'

const storageWith = (entries: Record<string, string>) => {
  const items = new Map(Object.entries(entries))
  const storage: StorageLike & { items: Map<string, string> } = {
    items,
    get length() {
      return items.size
    },
    key: (index) => [...items.keys()][index] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value)
    },
    removeItem: (key) => {
      items.delete(key)
    },
  }
  return storage
}

// Each test has an app of its own: a page that cleared a prefix writes it
// no more
const schemaOf = (prefix: string): Schema => ({
  prefix,
  steps: [{ to: 2, migrate: (stored) => stored }],
})

const kept = (prefix: string) => ({
  [`${prefix}schema`]: '2',
  [`${prefix}profile:v1`]: '{"name":"Tidy Fox"}',
  [`${prefix}sync:v1`]: '{"key":"acid-acorn-abacus-agent-alarm-album"}',
  'other-app:theme:v1': '"cream"',
})

describe('clearing this device', () => {
  it('clears the rest of the app first, then every key of its prefix, then restarts', async () => {
    const schema = schemaOf('app-a:')
    const storage = storageWith(kept('app-a:'))
    const steps: string[] = []
    await clearDevice({
      schema,
      storage,
      clearOthers: () => {
        steps.push(`others with ${storage.items.size} keys`)
        return Promise.resolve()
      },
      restart: () => steps.push(`restart with ${storage.items.size} keys`),
    })
    expect(steps).toEqual(['others with 4 keys', 'restart with 1 keys'])
    // The keys of another app stay
    expect([...storage.items.keys()]).toEqual(['other-app:theme:v1'])
    // The next start is a first start
    const fresh = storageWith(Object.fromEntries(storage.items))
    expect(prepareStorage(fresh, schema)).toEqual({ _tag: 'Fresh' })
  })

  it('writes nothing of the app again before the page restarts', async () => {
    const schema = schemaOf('app-b:')
    const storage = storageWith(kept('app-b:'))
    const store = storeOf(schema, storage)
    await clearDevice({
      schema,
      storage,
      clearOthers: () => Promise.resolve(),
      restart: () => undefined,
    })
    expect(() => store.write('layout:v1', {})).toThrow(OutdatedPageError)
    expect(() => store.remove('sync:v1')).toThrow(OutdatedPageError)
    expect([...storage.items.keys()]).toEqual(['other-app:theme:v1'])
  })

  it('keeps the keys when the rest of the app could not be cleared', async () => {
    const schema = schemaOf('app-c:')
    const storage = storageWith(kept('app-c:'))
    const restart = vi.fn()
    await expect(
      clearDevice({
        schema,
        storage,
        clearOthers: () => Promise.reject(new Error('busy')),
        restart,
      }),
    ).rejects.toThrow('busy')
    expect(storage.items.size).toBe(4)
    expect(restart).not.toHaveBeenCalled()
    // The page still writes, so the user can try again
    storeOf(schema, storage).write('layout:v1', {})
  })

  it('only starts again when another tab cleared the device already', async () => {
    const schema = schemaOf('app-d:')
    const storage = storageWith({ 'other-app:theme:v1': '"cream"' })
    const clearOthers = vi.fn(() => Promise.resolve())
    const restart = vi.fn()
    await clearDevice({ schema, storage, clearOthers, restart })
    expect(clearOthers).not.toHaveBeenCalled()
    expect(restart).toHaveBeenCalledOnce()
    expect(storage.items.size).toBe(1)
  })
})
