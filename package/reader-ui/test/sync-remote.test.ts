/**
 * @vitest-environment node
 */
/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as t from 'io-ts'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  AccountDeletedError,
  type SyncServer,
  pullSnapshot,
  pushSnapshot,
} from '../src/sync/remote'

const SERVER: SyncServer<unknown> = {
  url: 'http://localhost/sync',
  salt: 'app-a-sync-v1',
  format: { codec: t.unknown, version: 1, steps: [] },
  newer: 'update the app',
}
const KEY = 'acid-acorn-abacus-agent-alarm-album'

const answering = (status: number, body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify(body), { status })),
    ),
  )

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the client of the sync server', () => {
  it('tells a deleted account apart from no box yet, when pulling', async () => {
    answering(404, { error: 'No sync box yet' })
    expect(await pullSnapshot(SERVER, KEY)).toEqual({
      snapshot: null,
      version: null,
    })
    answering(410, { error: 'The account of this sync key was deleted' })
    await expect(pullSnapshot(SERVER, KEY)).rejects.toBeInstanceOf(
      AccountDeletedError,
    )
  })

  it('says the account was deleted when pushing to it', async () => {
    answering(410, { error: 'The account of this sync key was deleted' })
    await expect(pushSnapshot(SERVER, KEY, {}, null)).rejects.toBeInstanceOf(
      AccountDeletedError,
    )
    answering(409, { version: 2 })
    expect(await pushSnapshot(SERVER, KEY, {}, 1)).toEqual({ _tag: 'Conflict' })
  })
})
