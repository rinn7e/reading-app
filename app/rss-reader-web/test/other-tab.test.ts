/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import 'fake-indexeddb/auto'
import { deleteDB } from 'idb'
import { describe, expect, it, vi } from 'vitest'

import { type Feed } from '../src/common/type/feed'
import { PAGE_OUTDATED_EVENT, loadAll, saveChanges } from '../src/storage/db'

const feed: Feed = {
  url: 'https://a.example/rss',
  title: 'A',
  siteUrl: null,
  addedAt: 1,
  lastFetchedAt: null,
  error: null,
}

describe('a tab whose database another tab deletes (Log out, Delete account)', () => {
  it('stops using it, says it is out of date, and never makes it again', async () => {
    await saveChanges({ feeds: [feed] })
    const outdated = vi.fn()
    window.addEventListener(PAGE_OUTDATED_EVENT, outdated)
    // Another tab clears this device
    await deleteDB('rss-reader')
    expect(outdated).toHaveBeenCalledOnce()
    // A sync or save of this tab on its way writes nothing back
    await expect(saveChanges({ feeds: [feed] })).rejects.toThrow('reload it')
    await expect(loadAll()).rejects.toThrow('reload it')
    expect((await indexedDB.databases()).map((db) => db.name)).not.toContain(
      'rss-reader',
    )
  })
})
