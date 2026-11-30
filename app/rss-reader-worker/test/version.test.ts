/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import worker from '../src/index'

const ORIGIN = 'https://reader.rinn7e.com'
const env = { ALLOWED_ORIGINS: ORIGIN, VERSION: '0.1.0', COMMIT: 'abc1234' }

const ask = (origin: string | null) =>
  worker.fetch(
    new Request('https://reader-api.rinn7e.com/version', {
      headers: origin === null ? {} : { Origin: origin },
    }),
    env,
  )

describe('the version of the Worker', () => {
  it('says which release and commit it runs, to the reader', async () => {
    const response = await ask(ORIGIN)
    expect(response.status).toBe(200)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    expect(await response.json()).toEqual({
      version: '0.1.0',
      commit: 'abc1234',
    })
  })

  it('answers no other site', async () => {
    expect((await ask('https://example.com')).status).toBe(403)
  })
})
