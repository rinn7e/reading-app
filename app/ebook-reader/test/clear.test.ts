/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it, vi } from 'vitest'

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
    await clearThisDevice(() => steps.push('restart'))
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
    await expect(clearThisDevice(restart)).rejects.toThrow('busy')
    expect(localStorage.length).toBe(4)
    expect(restart).not.toHaveBeenCalled()
  })
})
