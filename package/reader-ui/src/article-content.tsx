/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { memo, useMemo } from 'react'

import { type SanitizeOptions, sanitizeHtml } from './html/sanitize'
import { breakSentences } from './html/sentences'

// The content of an article, sanitized once for each article (`sanitizeHtml`
// is the only way feed HTML reaches the page), one sentence per line when
// that setting is on
export const ArticleContentMemo = memo(
  ({
    html,
    base,
    sentenceLines,
    options,
  }: {
    html: string
    base: string
    sentenceLines: boolean
    options?: SanitizeOptions
  }) => {
    const book = options?.book === true
    const allowLocal = options?.allowLocal
    const clean = useMemo(() => {
      const safe = sanitizeHtml(html, base, { book, allowLocal })
      return sentenceLines ? breakSentences(safe) : safe
    }, [html, base, sentenceLines, book, allowLocal])
    return (
      <div
        className={
          sentenceLines ? 'article-content sentence-lines' : 'article-content'
        }
        dangerouslySetInnerHTML={{ __html: clean }}
      />
    )
  },
)
