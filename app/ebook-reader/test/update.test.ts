/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { START } from '../src/renderer/library'
import { type Model, type Msg } from '../src/renderer/type'
import { modelWith, update } from '../src/renderer/update'
import { type LibraryState } from '../src/shared/api'

const step = (model: Model, msg: Msg): Model => update(msg, model)[0]

const state = (ids: string[]): LibraryState => ({
  settings: { folders: ['/Users/me/Books'], addTo: '/Users/me/Books' },
  files: ids.map((id) => ({
    id,
    fileName: `${id}.epub`,
    folder: '/Users/me/Books',
    modifiedAt: 0,
  })),
})

const book = (id: string) => ({
  id,
  title: `Title ${id}`,
  author: null,
  addedAt: 0,
  position: START,
})

describe('the library', () => {
  it('takes the answer to the last request only', () => {
    const asked = step(step(modelWith(), { _tag: 'Rescan' }), {
      _tag: 'Rescan',
    })
    expect(asked.scanSeq).toBe(2)
    // The answer to the first rescan comes last: it is not the library
    const stale = step(asked, { _tag: 'Scanned', state: state(['a']), seq: 1 })
    expect(stale.library).toBeNull()
    const fresh = step(asked, { _tag: 'Scanned', state: state(['a']), seq: 2 })
    expect(fresh.library?.files.map((file) => file.id)).toEqual(['a'])
  })

  it('reads each book found once for its title', () => {
    const asked = step(modelWith([book('known')]), { _tag: 'Rescan' })
    const scanned = step(asked, {
      _tag: 'Scanned',
      state: state(['known', 'new', 'locked']),
      seq: asked.scanSeq,
    })
    // The known book is not read again
    expect(scanned.readingTitles).toBe(2)
    const read = step(scanned, { _tag: 'BookRead', book: book('new') })
    const refused = step(read, {
      _tag: 'BookUnreadable',
      id: 'locked',
      error: 'DRM',
    })
    expect(refused.books.map((b) => b.id).sort()).toEqual(['known', 'new'])
    expect(refused.unreadable).toEqual({ locked: 'DRM' })
    expect(refused.readingTitles).toBe(0)
    // A book that cannot be read is not read again on the next scan
    const again = step(step(refused, { _tag: 'Rescan' }), {
      _tag: 'Scanned',
      state: state(['known', 'new', 'locked']),
      seq: refused.scanSeq + 1,
    })
    expect(again.readingTitles).toBe(0)
  })

  it('forgets the place reached in a book moved to the Trash', () => {
    const removed = step(modelWith([book('a'), book('b')]), {
      _tag: 'RemoveBook',
      id: 'a',
    })
    expect(removed.books.map((b) => b.id)).toEqual(['b'])
    // Its answer is the one taken next
    expect(removed.scanSeq).toBe(1)
  })
})
