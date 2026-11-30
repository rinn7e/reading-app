/**
 * @vitest-environment node
 */
/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { deriveSyncKeys } from 'reader-ui/sync/crypto'
import { describe, expect, it } from 'vitest'

import { decodeDrive } from '../src/renderer/drive'
import { SALT } from '../src/renderer/sync/salt'

const KEY = 'acid-acorn-abacus-agent-alarm-album'

describe('the box of a sync key in the ebook reader', () => {
  it('stays at its address, apart from the one of the RSS reader', async () => {
    // The salt never changes: a new one would move every box out of reach
    expect((await deriveSyncKeys(KEY, SALT)).id).toBe(
      'fd068eb1cf0508bc06ee66dbef45fffe8bae7f0a87d3bc0121f4fd1eb01ec707',
    )
    expect((await deriveSyncKeys(KEY, 'rss-reader-sync-v1')).id).not.toBe(
      (await deriveSyncKeys(KEY, SALT)).id,
    )
  })
})

describe('the connection of Google Drive kept on this device', () => {
  it('reads what was kept, and none from anything else', () => {
    expect(decodeDrive('{"token":"r","at":5}')).toEqual({ token: 'r', at: 5 })
    expect(decodeDrive('{"token":null,"at":9}')).toEqual({
      token: null,
      at: 9,
    })
    const none = { token: null, at: 0 }
    expect(decodeDrive(null)).toEqual(none)
    expect(decodeDrive('not json')).toEqual(none)
    expect(decodeDrive('{"token":5,"at":1}')).toEqual(none)
  })
})
