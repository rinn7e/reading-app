/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { memo, useMemo } from 'react'

import { sanitizeHtml } from './common/html/sanitize'
import { markSentences } from './common/html/sentences'

// The content of an article, sanitized once for each article (`sanitizeHtml`
// is the only way feed HTML reaches the page), with every other sentence
// marked when the sentence guide is on
export const ArticleContentMemo = memo(
  ({
    html,
    base,
    sentenceGuide,
  }: {
    html: string
    base: string
    sentenceGuide: boolean
  }) => {
    const clean = useMemo(() => {
      const safe = sanitizeHtml(html, base)
      return sentenceGuide ? markSentences(safe) : safe
    }, [html, base, sentenceGuide])
    return (
      <div
        className='article-content'
        dangerouslySetInnerHTML={{ __html: clean }}
      />
    )
  },
)
