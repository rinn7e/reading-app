/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
// @vitest-environment node
// The Blobs of Node, which IndexedDB (here `fake-indexeddb`) clones as a
// browser does
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { openFileStore } from '../src/web/files'

const bytes = (size: number, fill: number) => new Uint8Array(size).fill(fill)

const textOf = async (blob: Blob | null) =>
  blob === null ? null : new Uint8Array(await blob.arrayBuffer())

let count = 0
// A database of its own for each test
const fresh = (now: () => number = Date.now) => {
  count += 1
  return openFileStore(`files-test-${count}`, now)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the files of a web release', () => {
  it('keeps a file written in pieces once whole, and reads it back', async () => {
    const store = fresh()
    const writer = store.write('a', 'application/epub+zip')
    // Larger than a piece, so it is written as several
    await writer.append(bytes(700 * 1024, 1))
    await writer.append(bytes(700 * 1024, 2))
    await writer.append(bytes(10, 3))
    expect(await store.read('a')).toBeNull()
    expect(await writer.finish()).toBe(1400 * 1024 + 10)
    const read = await textOf(await store.read('a'))
    expect(read?.length).toBe(1400 * 1024 + 10)
    expect(read?.[0]).toBe(1)
    expect(read?.[700 * 1024]).toBe(2)
    expect(read?.[1400 * 1024]).toBe(3)
    expect((await store.read('a'))?.type).toBe('application/epub+zip')
    expect((await store.list()).map(({ name, size }) => [name, size])).toEqual([
      ['a', 1400 * 1024 + 10],
    ])
  })

  it('keeps nothing of a write aborted', async () => {
    const store = fresh()
    const writer = store.write('a', '')
    await writer.append(bytes(2 * 1024 * 1024, 1))
    await writer.abort()
    expect(await store.read('a')).toBeNull()
    expect(await store.list()).toEqual([])
  })

  it('keeps only the files named, and drops the others', async () => {
    let now = 1_000_000_000
    const store = fresh(() => now)
    for (const name of ['a', 'b']) {
      const writer = store.write(name, '')
      await writer.append(bytes(5, 1))
      await writer.finish()
    }
    now += 2 * 60 * 1000
    await store.keepOnly(['a'])
    expect((await store.list()).map(({ name }) => name)).toEqual(['a'])
  })

  it('spares a file written a moment ago, which another tab may just have added', async () => {
    let now = 1_000_000_000
    const store = fresh(() => now)
    const writer = store.write('new', '')
    await writer.append(bytes(5, 1))
    await writer.finish()
    await store.keepOnly([])
    expect((await store.list()).map(({ name }) => name)).toEqual(['new'])
    now += 2 * 60 * 1000
    await store.keepOnly([])
    expect(await store.list()).toEqual([])
  })

  it('never drops a file another write holds, in this tab or another', async () => {
    let now = 1_000_000_000
    const store = fresh(() => now)
    const writing = store.write('c', '')
    await writing.append(bytes(2 * 1024 * 1024, 1))
    // A tab whose list does not hold `c` yet
    await store.keepOnly([])
    expect(await writing.finish()).toBe(2 * 1024 * 1024)
    expect((await store.list()).map(({ name }) => name)).toEqual(['c'])
    // Its lock is let go once written
    now += 2 * 60 * 1000
    await store.keepOnly([])
    expect(await store.list()).toEqual([])
  })

  it('drops the pieces of a write that lost them, keeping no file with a hole', async () => {
    // A browser with no locks of its own
    vi.stubGlobal('navigator', {})
    const store = fresh()
    const writing = store.write('c', '')
    await writing.append(bytes(2 * 1024 * 1024, 1))
    await store.keepOnly([])
    await expect(writing.finish()).rejects.toThrow('not written whole')
    expect(await store.read('c')).toBeNull()
  })

  it('sweeps the pieces a page stopped on its way left, when it opens again', async () => {
    // The page that left them is gone, and its locks with it
    vi.stubGlobal('navigator', {})
    let now = 1_000_000_000
    const name = `files-test-stale-${Date.now()}`
    const first = openFileStore(name, () => now)
    const left = first.write('a', '')
    await left.append(bytes(2 * 1024 * 1024, 1))
    // Another load opens the store a day later
    now += 24 * 60 * 60 * 1000
    const again = openFileStore(name, () => now)
    expect(await again.list()).toEqual([])
    await expect(left.finish()).rejects.toThrow('not written whole')
  })

  it('keeps the pieces of a long download still on its way', async () => {
    let now = 1_000_000_000
    const name = `files-test-long-${Date.now()}`
    const first = openFileStore(name, () => now)
    const long = first.write('a', '')
    await long.append(bytes(2 * 1024 * 1024, 1))
    now += 24 * 60 * 60 * 1000
    // Another tab opens the store meanwhile
    await openFileStore(name, () => now).list()
    expect(await long.finish()).toBe(2 * 1024 * 1024)
  })

  it('removes a file, and clears every one', async () => {
    const store = fresh()
    for (const name of ['a', 'b']) {
      const writer = store.write(name, '')
      await writer.append(bytes(5, 1))
      await writer.finish()
    }
    await store.remove('a')
    expect((await store.list()).map(({ name }) => name)).toEqual(['b'])
    await store.clear()
    expect(await store.list()).toEqual([])
  })
})
