/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways, NullableEq } from '@rinn7e/tea-cup-prelude'
import {
  IconCheck,
  IconCopy,
  IconExternalLink,
  IconTypography,
} from '@tabler/icons-react'
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import { memo, useLayoutEffect, useRef } from 'react'
import { ArticleContentMemo } from 'reader-ui/article-content'
import { isFloatingOpen, isFocused } from 'reader-ui/layout/layout'
import { type DragHandle, DragHandleEq } from 'reader-ui/layout/view'
import {
  READING_BASE_PX,
  READING_WIDTH,
  type Reading,
  ReadingEq,
  readingFontClass,
} from 'reader-ui/reading/reading'
import { firstMatchOf } from 'reader-ui/search/match'
import { ReadingSettingsMemo } from 'reader-ui/settings/view'
import { SCROLLBAR } from 'reader-ui/style'
import { TooltipTrigger, tip } from 'reader-ui/tooltip/view'
import { type Dispatcher } from 'tea-cup-fp'

import { articleContent } from '../common/type/feed'
import { BUTTON, PANEL_HEADER } from '../style'
import {
  type Model,
  type Msg,
  type SelectedArticle,
  SelectedArticleEq,
} from '../type'
import { feedOf, libraryOf } from '../update'
import {
  type ArticleItem,
  ArticleItemEq,
  type Source,
  articleItemOf,
  sourceOf,
  sourceView,
} from './articles'

// The Reader panel: the article chosen, and the reading settings it opens
// from its header

export interface ReaderPanelProps {
  handle: DragHandle
  selected: SelectedArticle | null
  // The article selected, none before one is chosen or once it is gone
  item: ArticleItem | null
  reading: Reading
  readingOpen: boolean
  focused: boolean
  dispatch: Dispatcher<Msg>
}

export const ReaderPanelPropsEq: EqClass.Eq<ReaderPanelProps> =
  EqClass.struct<ReaderPanelProps>({
    handle: DragHandleEq,
    selected: NullableEq(SelectedArticleEq),
    item: NullableEq(ArticleItemEq),
    reading: ReadingEq,
    readingOpen: B.Eq,
    focused: B.Eq,
    dispatch: EqAlways,
  })

// Plain text as HTML that shows it as it is
const escapeText = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// The article chosen, whole when its feed gives its content
const articleView = ({
  item,
  marks,
  reading,
  focused,
  dispatch,
  area,
}: Pick<ReaderPanelProps, 'reading' | 'focused' | 'dispatch'> & {
  item: ArticleItem
  // The words of the search it was opened from, marked
  marks: string[]
  area: React.RefObject<HTMLDivElement | null>
}) => {
  const { article } = item
  const content = articleContent(article)
  return (
    <div ref={area} className={clsx('min-h-0 flex-1', SCROLLBAR)}>
      <article
        className={clsx('px-6 py-8', readingFontClass(reading.font))}
        style={{
          '--reading-size': `${reading.fontSize}px`,
          '--reading-leading': reading.lineHeight,
        }}
      >
        <div
          className='flex w-full flex-col gap-5'
          style={{
            maxWidth: `${READING_WIDTH[reading.width] * READING_BASE_PX}px`,
            // The room the column leaves, shared out by its position: all
            // on the right at 0, half on each side at 0.5
            // (each mode has its own position)
            marginLeft: `calc((100% - min(100%, ${READING_WIDTH[reading.width] * READING_BASE_PX}px)) * ${focused ? reading.focusPosition : reading.position})`,
          }}
        >
          <header className='flex flex-col gap-2'>
            {sourceView(item, dispatch)}
            <h1 className='reading-title leading-tight font-semibold text-balance'>
              {article.title}
            </h1>
            {article.link !== null && (
              <a
                href={article.link}
                target='_blank'
                rel='noopener noreferrer'
                // A link taps on 44pt on a phone, as a button does
                // (`reader.css`)
                className={clsx(BUTTON, 'self-start max-md:min-h-[44px]')}
              >
                <IconExternalLink size='0.875rem' />
                Open the original
              </a>
            )}
          </header>
          {content !== '' ? (
            <ArticleContentMemo
              html={content}
              base={article.link ?? article.feedUrl}
              sentenceLines={reading.sentenceLines}
              marks={marks}
            />
          ) : article.summary !== '' ? (
            // The summary is plain text: escaped into one paragraph, it
            // shows as before and takes the marks of a search too
            <ArticleContentMemo
              html={`<p>${escapeText(article.summary)}</p>`}
              base={article.link ?? article.feedUrl}
              sentenceLines={false}
              marks={marks}
            />
          ) : (
            <p className='text-theme-text-muted text-sm'>
              This feed gives no text for its articles: open the original to
              read it.
            </p>
          )}
        </div>
      </article>
    </div>
  )
}

const ReaderPanelView = ({
  handle,
  selected,
  item,
  reading,
  readingOpen,
  focused,
  dispatch,
}: ReaderPanelProps) => {
  const area = useRef<HTMLDivElement>(null)
  // An article opened from a search shows the first word found in its
  // text, a third of the way down, once per article and search
  const marks = (selected?.marks ?? []).join(' ')
  useLayoutEffect(() => {
    const element = area.current
    const first =
      element === null || marks === ''
        ? undefined
        : firstMatchOf(element, marks.split(' '))
    if (element !== null && first !== undefined) {
      element.scrollTop +=
        first.getBoundingClientRect().top -
        element.getBoundingClientRect().top -
        element.clientHeight / 3
    }
  }, [selected?.id, marks])
  return (
    <>
      <header {...handle} className={PANEL_HEADER}>
        <h2 className='flex-1 text-sm font-semibold'>Reader</h2>
        {selected !== null && (
          <TooltipTrigger
            id='reader:copy'
            content={tip(
              'Copy the article',
              'The whole article, as text and as HTML',
            )}
          >
            <button
              type='button'
              aria-label='Copy the article'
              onClick={() => dispatch({ _tag: 'CopyArticle', id: selected.id })}
              className='hover:bg-theme-hover rounded-md p-1.5'
            >
              {selected.copied ? (
                <IconCheck size='0.875rem' aria-label='Copied' />
              ) : (
                <IconCopy size='0.875rem' />
              )}
            </button>
          </TooltipTrigger>
        )}
        {/* The settings of the reader belong to it: a floating panel it
          opens itself, closed like the others */}
        <TooltipTrigger id='reader:reading' content={tip('Reading settings')}>
          <button
            type='button'
            aria-label='Reading settings'
            aria-pressed={readingOpen}
            data-floating=''
            onClick={() =>
              dispatch({
                _tag: 'Layout',
                msg: { _tag: 'ToggleFloating', panel: 'reading' },
              })
            }
            className={clsx(
              'rounded-md p-1.5',
              readingOpen
                ? 'bg-theme-accent text-theme-bg'
                : 'hover:bg-theme-hover',
            )}
          >
            <IconTypography size='0.875rem' />
          </button>
        </TooltipTrigger>
      </header>
      {readingOpen && (
        <section
          aria-label='Reading settings'
          data-floating=''
          // On a phone, whose rows are 44pt and follow the text size of the
          // system, it scrolls when taller than the panel
          className='bg-theme-bg border-theme-line absolute top-14 right-3 z-20 flex w-80 max-w-[calc(100%-1.5rem)] flex-col gap-3 rounded-xl border p-4 shadow-sm max-md:max-h-[calc(100%-4.5rem)] max-md:overflow-y-auto'
        >
          <h2 className='text-sm font-semibold'>Reading</h2>
          <ReadingSettingsMemo
            reading={reading}
            focused={focused}
            // An article is read as a scroll
            pages={false}
            dispatch={(msg) => dispatch({ _tag: 'Reading', msg })}
          />
        </section>
      )}
      {item === null ? (
        <p className='text-theme-text-muted px-6 py-8 text-center text-sm'>
          Choose an article to read it here.
        </p>
      ) : (
        articleView({
          item,
          marks: selected?.marks ?? [],
          reading,
          focused,
          dispatch,
          area,
        })
      )}
    </>
  )
}

export const ReaderPanelMemo = memo(ReaderPanelView, ReaderPanelPropsEq.equals)

const sourceOfFeed = (model: Model, url: string): Source | null => {
  const feed = feedOf(model, url)
  return feed === undefined ? null : sourceOf(feed, model.failedIcons)
}

// What the Reader panel shows of the model
export const readerPanelProps = (
  model: Model,
  handle: DragHandle,
  dispatch: Dispatcher<Msg>,
): ReaderPanelProps => {
  const article =
    libraryOf(model).articles.find(
      (each) => each.id === model.selectedArticle?.id,
    ) ?? null
  return {
    handle,
    selected: model.selectedArticle,
    item:
      article === null
        ? null
        : articleItemOf(article, sourceOfFeed(model, article.feedUrl)),
    reading: model.reading,
    readingOpen: isFloatingOpen(model.layout, 'reading'),
    focused: isFocused(model.layout),
    dispatch,
  }
}
