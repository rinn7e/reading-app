/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { queryWords } from 'reader-ui/search/match'
import { describe, expect, it } from 'vitest'

import { chapterText, searchChapters } from '../src/renderer/browser/search'
import { type Zip } from '../src/renderer/browser/zip'

const zipOf = (files: Record<string, string>): Zip => ({
  names: Object.keys(files),
  read: (name) => Promise.resolve(new TextEncoder().encode(files[name] ?? '')),
})

describe('the search of a book in the browser', () => {
  it('reads the text of a chapter as the app does', () => {
    expect(
      chapterText(
        '<html><head><title>Skip</title><style>p{}</style></head><body><h1>One</h1><p>a hy&shy;phen <em>da</em>ting</p><script>x</script><p>Caf&eacute;</p></body></html>',
      ),
    ).toBe('One a hy­phen dating Café')
  })

  it('finds the chapters with every word, each with a piece around the first', async () => {
    const zip = zipOf({
      'c1.xhtml': '<p>Call me Ishmael.</p>',
      'c2.xhtml': `<p>${'word '.repeat(100)}The whale, the white whale, Ahab said.</p>`,
      'c3.xhtml': '<p>A whale alone.</p>',
    })
    const found = await searchChapters(
      zip,
      ['c1.xhtml', 'c2.xhtml', 'missing.xhtml', 'c3.xhtml'],
      queryWords('ahab WHALE'),
    )
    expect(found.map(({ chapter }) => chapter)).toEqual([1])
    expect(found[0]?.excerpt).toContain('The whale, the white whale, Ahab')
    // Cut 120 letters before the first word found, `whale`
    expect(found[0]?.excerpt.startsWith(' word word')).toBe(true)
    expect(found[0]?.excerpt.length).toBeLessThan(500)
  })

  it('ignores accents and case', async () => {
    const found = await searchChapters(
      zipOf({ 'c.xhtml': '<p>Le CAFÉ du coin</p>' }),
      ['c.xhtml'],
      queryWords('cafe'),
    )
    expect(found).toEqual([{ chapter: 0, excerpt: 'Le CAFÉ du coin' }])
  })
})
