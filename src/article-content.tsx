/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { memo, useMemo } from 'react'

import { sanitizeHtml } from './common/html/sanitize'

// The content of an article, sanitized once for each article (`sanitizeHtml`
// is the only way feed HTML reaches the page)
export const ArticleContentMemo = memo(
  ({ html, base }: { html: string; base: string }) => {
    const clean = useMemo(() => sanitizeHtml(html, base), [html, base])
    return (
      <div
        className='article-content'
        dangerouslySetInnerHTML={{ __html: clean }}
      />
    )
  },
)
