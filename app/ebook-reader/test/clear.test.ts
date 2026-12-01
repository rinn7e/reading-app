/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { takeStartNotice } from 'reader-ui/storage/clear'
import { ACCOUNT_GONE_NOTICE } from 'reader-ui/sync/sync'
import { describe, expect, it, vi } from 'vitest'

import { EBOOK_SCHEMA } from '../src/renderer/storage/schema'
import { clearThisDevice } from '../src/renderer/sync/sync'
import { type BooksApi } from '../src/shared/api'

const seed = () => {
  localStorage.clear()
  localStorage.setItem('ebook-reader:schema', '5')
  localStorage.setItem('ebook-reader:library:v1', '{}')
  localStorage.setItem('ebook-reader:drive:v1', '{"token":"r","at":1}')
  localStorage.setItem('rss-reader:profile:v1', '{"name":"Tidy Fox"}')
}

describe('Log out and Delete account', () => {
  it('clear the app first, then every key of the ebook reader, then restart', async () => {
    seed()
    const steps: string[] = []
    window.books = {
      resetDevice: () => {
        steps.push(`reset with ${localStorage.length} keys`)
        return Promise.resolve()
      },
    } as Partial<BooksApi> as BooksApi
    await clearThisDevice(null, () => steps.push('restart'))
    expect(steps).toEqual(['reset with 4 keys', 'restart'])
    expect(Object.keys(localStorage)).toEqual(['rss-reader:profile:v1'])
  })
})

describe('a reset the app refused', () => {
  it('keeps the keys, the Drive connection with them, to try again', async () => {
    seed()
    window.books = {
      resetDevice: () => Promise.reject(new Error('busy')),
    } as Partial<BooksApi> as BooksApi
    const restart = vi.fn()
    await expect(clearThisDevice(null, restart)).rejects.toThrow('busy')
    expect(localStorage.length).toBe(4)
    expect(restart).not.toHaveBeenCalled()
  })
})

describe('a device whose account was deleted on another one', () => {
  it('is cleared as Log out clears it, then says so once when it starts again', async () => {
    seed()
    const reset = vi.fn(() => Promise.resolve())
    window.books = { resetDevice: reset } as Partial<BooksApi> as BooksApi
    await clearThisDevice(ACCOUNT_GONE_NOTICE, () => undefined)
    expect(reset).toHaveBeenCalledOnce()
    expect(Object.keys(localStorage)).toEqual(['rss-reader:profile:v1'])
    // Left for the fresh start (`start-notice.test.ts`), once
    expect(takeStartNotice(EBOOK_SCHEMA)).toBe(ACCOUNT_GONE_NOTICE)
    expect(takeStartNotice(EBOOK_SCHEMA)).toBeNull()
  })
})
