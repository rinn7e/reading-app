/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { memo, useLayoutEffect, useRef } from 'react'
import { ArticleContentMemo } from 'reader-ui/article-content'
import { SCROLLBAR } from 'reader-ui/style'

import { BOOK_ORIGIN, resolvePath } from './epub/epub'
import { type ChapterContent, type Target } from './type'

// A chapter in the reader, in its own scrolling area: it goes to its target
// once per move (back to where the book was left, a place of the contents,
// or the top), tells how far down it is as it scrolls, and keeps the links
// to other chapters inside the reader. Its content goes through the
// sanitizer of the shared reader, in its book mode (images of the book,
// anchors of the contents)
export const ChapterMemo = memo(
  ({
    content,
    target,
    moveSeq,
    sentenceLines,
    frame,
    onScrolled,
    onPlaced,
    onGoTo,
  }: {
    content: ChapterContent
    target: Target
    moveSeq: number
    sentenceLines: boolean
    // The reading column around the text, with what comes before it (the
    // title) and after it (the way on)
    frame: (text: React.ReactNode) => React.ReactNode
    // A scroll of the reader, and the scroll of the jump to a target
    onScrolled: (progress: number) => void
    onPlaced: (progress: number) => void
    onGoTo: (path: string, fragment: string | null) => void
  }) => {
    const area = useRef<HTMLDivElement>(null)
    // Where the last jump left the area, until the next scroll: the scroll
    // event that lands there is the one of the jump, not of the reader
    const jumpedTo = useRef<number | null>(null)
    // The place to go to, once the content of a move is in the page and
    // before it paints, so the reader never shows the wrong place first
    useLayoutEffect(() => {
      const element = area.current
      if (element === null) {
        return
      }
      const jumpTo = (top: number) => {
        element.scrollTop = top
        jumpedTo.current = element.scrollTop
      }
      switch (target._tag) {
        case 'Top':
          jumpTo(0)
          return
        case 'Progress':
          jumpTo(
            target.progress * (element.scrollHeight - element.clientHeight),
          )
          return
        case 'Fragment': {
          // The sanitizer prefixes the ids of a book
          const place = element.querySelector(
            `[id="user-content-${CSS.escape(target.id)}"]`,
          )
          jumpTo(
            place === null
              ? 0
              : place.getBoundingClientRect().top -
                  element.getBoundingClientRect().top +
                  element.scrollTop,
          )
        }
      }
      // Once per move: a scroll changes the target nothing
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [moveSeq, content])
    return (
      <div
        ref={area}
        className={SCROLLBAR}
        onScroll={(event) => {
          const element = event.currentTarget
          const room = element.scrollHeight - element.clientHeight
          const progress = room <= 0 ? 0 : element.scrollTop / room
          const jumped = jumpedTo.current === element.scrollTop
          jumpedTo.current = null
          if (jumped) {
            onPlaced(progress)
          } else {
            onScrolled(progress)
          }
        }}
        onClick={(event) => {
          const link =
            event.target instanceof Element
              ? event.target.closest('a[href]')
              : null
          const href = link?.getAttribute('href')
          if (href?.startsWith(BOOK_ORIGIN) === true) {
            event.preventDefault()
            const { path, fragment } = resolvePath('', href)
            onGoTo(path, fragment)
          }
        }}
        style={{ minHeight: 0, flex: 1 }}
      >
        {frame(
          <ArticleContentMemo
            html={content.html}
            base={content.base}
            sentenceLines={sentenceLines}
            options={{ book: true }}
          />,
        )}
      </div>
    )
  },
)
