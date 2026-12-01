/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { UndefinableEq } from '@rinn7e/tea-cup-prelude'
import * as EqClass from 'fp-ts/Eq'
import * as A from 'fp-ts/ReadonlyArray'
import * as B from 'fp-ts/boolean'
import * as S from 'fp-ts/string'
import { memo, useLayoutEffect, useMemo, useRef } from 'react'

import { type SanitizeOptions, sanitizeHtml } from './html/sanitize'
import { breakSentences } from './html/sentences'
import { highlightRanges, matchRanges } from './search/match'

export interface ArticleContentProps {
  html: string
  base: string
  sentenceLines: boolean
  options?: SanitizeOptions
  // The words of a search it was opened from, marked where they are
  // (folded, `queryWords`)
  marks?: string[]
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
    marks: UndefinableEq(A.getEq(S.Eq)),
  })

// The content of an article, sanitized once for each article (`sanitizeHtml`
// is the only way feed HTML reaches the page), one sentence per line when
// that setting is on
const ArticleContentView = ({
  html,
  base,
  sentenceLines,
  options,
  marks,
}: ArticleContentProps) => {
  const book = options?.book === true
  const allowLocal = options?.allowLocal
  const clean = useMemo(() => {
    const safe = sanitizeHtml(html, base, { book, allowLocal })
    return sentenceLines ? breakSentences(safe) : safe
  }, [html, base, sentenceLines, book, allowLocal])
  const content = useRef<HTMLDivElement>(null)
  // The words marked again whenever the text is drawn again
  const words = (marks ?? []).join(' ')
  useLayoutEffect(() => {
    const element = content.current
    return element === null || words === ''
      ? undefined
      : highlightRanges(matchRanges(element, words.split(' ')))
  }, [clean, words])
  return (
    <div
      ref={content}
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
