/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { UndefinableEq } from '@rinn7e/tea-cup-prelude'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as S from 'fp-ts/string'
import { memo, useMemo } from 'react'

import { type SanitizeOptions, sanitizeHtml } from './html/sanitize'
import { breakSentences } from './html/sentences'

export interface ArticleContentProps {
  html: string
  base: string
  sentenceLines: boolean
  options?: SanitizeOptions
}

export const SanitizeOptionsEq: EqClass.Eq<SanitizeOptions> =
  EqClass.struct<SanitizeOptions>({
    book: UndefinableEq(B.Eq),
    allowLocal: UndefinableEq(B.Eq),
  })

export const ArticleContentPropsEq: EqClass.Eq<ArticleContentProps> =
  EqClass.struct<ArticleContentProps>({
    html: S.Eq,
    base: S.Eq,
    sentenceLines: B.Eq,
    options: UndefinableEq(SanitizeOptionsEq),
  })

// The content of an article, sanitized once for each article (`sanitizeHtml`
// is the only way feed HTML reaches the page), one sentence per line when
// that setting is on
const ArticleContentView = ({
  html,
  base,
  sentenceLines,
  options,
}: ArticleContentProps) => {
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
}

export const ArticleContentMemo = memo(
  ArticleContentView,
  ArticleContentPropsEq.equals,
)
