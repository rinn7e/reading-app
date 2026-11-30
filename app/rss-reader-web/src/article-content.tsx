/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { memo, useMemo } from 'react'

import { sanitizeHtml } from './common/html/sanitize'
import { breakSentences } from './common/html/sentences'

// The content of an article, sanitized once for each article (`sanitizeHtml`
// is the only way feed HTML reaches the page), one sentence per line when
// that setting is on
export const ArticleContentMemo = memo(
  ({
    html,
    base,
    sentenceLines,
  }: {
    html: string
    base: string
    sentenceLines: boolean
  }) => {
    const clean = useMemo(() => {
      const safe = sanitizeHtml(html, base)
      return sentenceLines ? breakSentences(safe) : safe
    }, [html, base, sentenceLines])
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
