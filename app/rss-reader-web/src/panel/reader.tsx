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
import { memo } from 'react'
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
import { ReadingSettingsMemo } from 'reader-ui/settings/view'
import { SCROLLBAR } from 'reader-ui/style'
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

// The article chosen, whole when its feed gives its content
const articleView = ({
  item,
  reading,
  focused,
  dispatch,
}: Pick<ReaderPanelProps, 'reading' | 'focused' | 'dispatch'> & {
  item: ArticleItem
}) => {
  const { article } = item
  const content = articleContent(article)
  return (
    <div className={clsx('min-h-0 flex-1', SCROLLBAR)}>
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
                className={clsx(BUTTON, 'self-start')}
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
            />
          ) : article.summary !== '' ? (
            <p className='article-content'>{article.summary}</p>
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
}: ReaderPanelProps) => (
  <>
    <header {...handle} className={PANEL_HEADER}>
      <h2 className='flex-1 text-sm font-semibold'>Reader</h2>
      {selected !== null && (
        <button
          type='button'
          aria-label='Copy the article'
          title='Copy the whole article'
          onClick={() => dispatch({ _tag: 'CopyArticle', id: selected.id })}
          className='hover:bg-theme-hover rounded-md p-1.5'
        >
          {selected.copied ? (
            <IconCheck size='0.875rem' aria-label='Copied' />
          ) : (
            <IconCopy size='0.875rem' />
          )}
        </button>
      )}
      {/* The settings of the reader belong to it: a floating panel it
          opens itself, closed like the others */}
      <button
        type='button'
        aria-label='Reading settings'
        title='Reading settings'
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
    </header>
    {readingOpen && (
      <section
        aria-label='Reading settings'
        data-floating=''
        className='bg-theme-bg border-theme-line absolute top-14 right-3 z-20 flex w-80 max-w-[calc(100%-1.5rem)] flex-col gap-3 rounded-xl border p-4 shadow-sm'
      >
        <h2 className='text-sm font-semibold'>Reading</h2>
        <ReadingSettingsMemo
          reading={reading}
          focused={focused}
          dispatch={(msg) => dispatch({ _tag: 'Reading', msg })}
        />
      </section>
    )}
    {item === null ? (
      <p className='text-theme-text-muted px-6 py-8 text-center text-sm'>
        Choose an article to read it here.
      </p>
    ) : (
      articleView({ item, reading, focused, dispatch })
    )}
  </>
)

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
