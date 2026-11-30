/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { ArticleContentMemo } from '../src/article-content'

const view = (allowLocal: boolean) =>
  renderToStaticMarkup(
    <ArticleContentMemo
      html='<img src="http://192.168.0.1/i.png">'
      base='https://blog.example/'
      sentenceLines={false}
      options={{ allowLocal }}
    />,
  )

describe('the content of an article', () => {
  it('passes on whether local addresses may stay', () => {
    expect(view(false)).not.toContain('192.168')
    expect(view(true)).toContain('src="http://192.168.0.1/i.png"')
  })
})
