/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
  IconAlertCircle,
  IconArrowLeft,
  IconArrowRight,
  IconBook,
  IconBooks,
  IconBrandApple,
  IconList,
  IconLoader2,
  IconPlus,
  IconSettings,
  IconTrash,
  IconTypography,
  IconX,
} from '@tabler/icons-react'
import clsx from 'clsx'
import { type LayoutMsg, isFocused } from 'reader-ui/layout/layout'
import {
  type DragHandle,
  type PanelLabel,
  dialogView,
  panelsView,
  topBarView,
} from 'reader-ui/layout/view'
import { READING_BASE_PX, READING_WIDTH } from 'reader-ui/reading/reading'
import {
  aboutRowView,
  readingView,
  settingsDialogShellView,
  settingsSectionView,
  themeView,
} from 'reader-ui/settings/view'
import { formatText } from 'reader-ui/storage/schema'
import { SCROLLBAR } from 'reader-ui/style'
import { type Dispatcher } from 'tea-cup-fp'

import { APP_NAME, LAYOUT, type Panel } from './app'
import { ChapterMemo } from './chapter'
import { type TocEntry } from './epub/epub'
import { type Book, sortedBooks } from './library'
import { CURRENT_SCHEMA_VERSION } from './storage/schema'
import { type Model, type Msg, type OpenBook, type SettingsTab } from './type'
import { APP_COMMIT, APP_VERSION, BUILD_DATE, versionText } from './version'

interface Props {
  model: Model
  dispatch: Dispatcher<Msg>
}

const PANEL_LABELS: Record<Panel, PanelLabel> = {
  books: { label: 'Books', icon: <IconBooks size='1rem' /> },
  content: { label: 'Reader', icon: <IconBook size='1rem' /> },
  toc: { label: 'Contents', icon: <IconList size='1rem' /> },
}

const SETTINGS_TABS: { tab: SettingsTab; label: string }[] = [
  { tab: 'customize', label: 'Customize' },
  { tab: 'about', label: 'About' },
]

const SIDE_ROW =
  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-theme-hover'
const BUTTON =
  'border-theme-line hover:bg-theme-hover flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs disabled:opacity-50'
// One height for every panel header, so their bottom lines meet across the
// window; the header is also the handle that drags its panel
const PANEL_HEADER =
  'border-theme-line flex h-12 shrink-0 cursor-grab items-center gap-2 border-b px-4 active:cursor-grabbing'
const ICON_BUTTON = 'hover:bg-theme-hover rounded-md p-1.5 disabled:opacity-50'

const openBookOf = (model: Model): OpenBook | null =>
  model.opening._tag === 'Open' ? model.opening.book : null

const openIdOf = (model: Model): string | null => {
  switch (model.opening._tag) {
    case 'None':
      return null
    case 'Opening':
      return model.opening.id
    case 'Open':
      return model.opening.book.id
  }
}

const emptyView = (text: string) => (
  <p className='text-theme-text-muted px-4 py-6 text-center text-sm'>{text}</p>
)

// --- The books panel

const bookRowView = ({ model, dispatch, book }: Props & { book: Book }) => {
  const current = openIdOf(model) === book.id
  return (
    <li className='group relative'>
      <button
        type='button'
        aria-current={current ? 'page' : undefined}
        onClick={() => dispatch({ _tag: 'OpenBook', id: book.id })}
        className={clsx(
          SIDE_ROW,
          'items-start pr-9',
          current && 'bg-theme-hover font-medium',
        )}
      >
        <IconBook size='0.875rem' className='mt-0.5 shrink-0' />
        <span className='flex min-w-0 flex-1 flex-col'>
          <span className='truncate'>{book.title}</span>
          {book.author !== null && (
            <span className='text-theme-text-muted truncate text-xs font-normal'>
              {book.author}
            </span>
          )}
        </span>
      </button>
      <button
        type='button'
        aria-label={`Remove ${book.title}`}
        title='Remove the book'
        onClick={() =>
          dispatch({
            _tag: 'OpenDialog',
            dialog: { _tag: 'RemoveBook', id: book.id },
          })
        }
        className={clsx(
          ICON_BUTTON,
          'text-theme-text-muted absolute top-1 right-1 opacity-0 group-hover:opacity-100 focus:opacity-100',
        )}
      >
        <IconTrash size='0.875rem' />
      </button>
    </li>
  )
}

const booksPanelView = ({
  model,
  dispatch,
  handle,
}: Props & { handle: DragHandle }) => (
  <>
    <header {...handle} className={PANEL_HEADER}>
      <h2 className='flex-1 text-sm font-semibold'>Books</h2>
      {model.adding > 0 && (
        <IconLoader2
          size='0.875rem'
          aria-label='Adding books'
          className='text-theme-text-muted animate-spin'
        />
      )}
      <button
        type='button'
        aria-label='Add books'
        title='Add EPUB books'
        onClick={() => dispatch({ _tag: 'AddBooks', from: 'file' })}
        className={ICON_BUTTON}
      >
        <IconPlus size='0.875rem' />
      </button>
      <button
        type='button'
        aria-label='Import from Apple Books'
        title='Import from Apple Books: the books you added to it (not the ones bought in its store, which only Apple Books can open)'
        onClick={() => dispatch({ _tag: 'AddBooks', from: 'apple-books' })}
        className={ICON_BUTTON}
      >
        <IconBrandApple size='0.875rem' />
      </button>
    </header>
    <div className={clsx('flex min-h-0 flex-1 flex-col p-2', SCROLLBAR)}>
      {model.books.length === 0 ? (
        <button
          type='button'
          onClick={() => dispatch({ _tag: 'AddBooks', from: 'file' })}
          className={clsx(SIDE_ROW, 'text-theme-text-muted')}
        >
          <IconPlus size='0.875rem' />
          Add your first book
        </button>
      ) : null}
      {model.books.length === 0 ? (
        <button
          type='button'
          onClick={() => dispatch({ _tag: 'AddBooks', from: 'apple-books' })}
          className={clsx(SIDE_ROW, 'text-theme-text-muted')}
        >
          <IconBrandApple size='0.875rem' />
          Import from Apple Books
        </button>
      ) : (
        <ul aria-label='Books' className='flex flex-col gap-0.5'>
          {sortedBooks(model.books).map((book) =>
            bookRowView({ model, dispatch, book }),
          )}
        </ul>
      )}
      {model.books.length === 0 &&
        emptyView(
          'Add EPUB books with the +, or drop them on the window. Books bought in the Apple Books store are locked to it.',
        )}
    </div>
  </>
)

// --- The contents panel

// An entry is current when it is in the chapter on screen
const tocView = ({
  entries,
  book,
  dispatch,
  depth,
}: {
  entries: TocEntry[]
  book: OpenBook
  dispatch: Dispatcher<Msg>
  depth: number
}): React.ReactNode => (
  <ul className='flex flex-col gap-0.5'>
    {entries.map((entry, index) => {
      const current = book.epub.chapters[book.chapter] === entry.path
      return (
        <li key={`${entry.path}#${entry.fragment ?? ''}-${index}`}>
          <button
            type='button'
            aria-current={current ? 'location' : undefined}
            onClick={() =>
              dispatch({
                _tag: 'GoTo',
                path: entry.path,
                fragment: entry.fragment,
              })
            }
            style={{ paddingLeft: `${0.5 + depth * 0.875}rem` }}
            className={clsx(SIDE_ROW, current && 'bg-theme-hover font-medium')}
          >
            <span className='min-w-0 flex-1'>{entry.label}</span>
          </button>
          {entry.children.length > 0 &&
            tocView({
              entries: entry.children,
              book,
              dispatch,
              depth: depth + 1,
            })}
        </li>
      )
    })}
  </ul>
)

const tocPanelView = ({
  model,
  dispatch,
  handle,
}: Props & { handle: DragHandle }) => {
  const book = openBookOf(model)
  return (
    <>
      <header {...handle} className={PANEL_HEADER}>
        <h2 className='flex-1 text-sm font-semibold'>Contents</h2>
      </header>
      <nav
        aria-label='Contents'
        className={clsx('flex min-h-0 flex-1 flex-col p-2', SCROLLBAR)}
      >
        {book === null
          ? emptyView('The contents of the book open show here.')
          : book.epub.toc.length === 0
            ? emptyView('This book has no table of contents.')
            : tocView({ entries: book.epub.toc, book, dispatch, depth: 0 })}
      </nav>
    </>
  )
}

// --- The reader

const chapterNavView = ({
  book,
  dispatch,
}: {
  book: OpenBook
  dispatch: Dispatcher<Msg>
}) => (
  <nav
    aria-label='Chapters'
    className='border-theme-line flex items-center justify-between gap-2 border-t pt-4'
  >
    <button
      type='button'
      disabled={book.chapter <= 0}
      onClick={() =>
        dispatch({
          _tag: 'ShowChapter',
          chapter: book.chapter - 1,
          target: { _tag: 'Top' },
        })
      }
      className={BUTTON}
    >
      <IconArrowLeft size='0.875rem' />
      Previous
    </button>
    <span className='text-theme-text-muted text-xs'>
      {book.chapter + 1} of {book.epub.chapters.length}
    </span>
    <button
      type='button'
      disabled={book.chapter >= book.epub.chapters.length - 1}
      onClick={() =>
        dispatch({
          _tag: 'ShowChapter',
          chapter: book.chapter + 1,
          target: { _tag: 'Top' },
        })
      }
      className={BUTTON}
    >
      Next
      <IconArrowRight size='0.875rem' />
    </button>
  </nav>
)

const bookView = ({ model, dispatch }: Props) => {
  if (model.opening._tag === 'Opening') {
    return emptyView('Opening the book…')
  }
  const book = openBookOf(model)
  if (book === null) {
    return emptyView('Choose a book to read it here.')
  }
  if (book.content === null) {
    return emptyView('Reading the chapter…')
  }
  const width = READING_WIDTH[model.reading.width] * READING_BASE_PX
  const position = isFocused(model.layout)
    ? model.reading.focusPosition
    : model.reading.position
  return (
    <ChapterMemo
      content={book.content}
      target={book.target}
      moveSeq={book.moveSeq}
      sentenceLines={model.reading.sentenceLines}
      onScrolled={(progress) => dispatch({ _tag: 'Scrolled', progress })}
      onGoTo={(path, fragment) => dispatch({ _tag: 'GoTo', path, fragment })}
      frame={(text) => (
        <article
          className={clsx(
            'px-6 py-8',
            model.reading.font === 'serif' && 'reading-serif',
          )}
          style={{
            '--reading-size': `${model.reading.fontSize}px`,
            '--reading-leading': model.reading.lineHeight,
          }}
        >
          <div
            className='flex w-full flex-col gap-5'
            style={{
              maxWidth: `${width}px`,
              // The room the column leaves, shared out by its position
              marginLeft: `calc((100% - min(100%, ${width}px)) * ${position})`,
            }}
          >
            <span className='text-theme-text-muted text-xs'>
              {book.epub.title}
              {book.epub.author !== null && ` · ${book.epub.author}`}
            </span>
            {text}
            {chapterNavView({ book, dispatch })}
          </div>
        </article>
      )}
    />
  )
}

const contentPanelView = ({
  model,
  dispatch,
  handle,
}: Props & { handle: DragHandle }) => {
  const readingOpen = model.layout.floating.includes('reading')
  return (
    <>
      <header {...handle} className={PANEL_HEADER}>
        <h2 className='min-w-0 flex-1 truncate text-sm font-semibold'>
          {openBookOf(model)?.epub.title ?? 'Reader'}
        </h2>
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
          {readingView({
            reading: model.reading,
            focused: isFocused(model.layout),
            send: (msg) => dispatch({ _tag: 'Reading', msg }),
          })}
        </section>
      )}
      {bookView({ model, dispatch })}
    </>
  )
}

// --- The dialogs

const aboutView = () => (
  <div className='flex flex-col gap-1.5'>
    {aboutRowView(
      'App version',
      `${versionText(APP_VERSION, APP_COMMIT)}, built ${new Date(BUILD_DATE).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}`,
    )}
    {aboutRowView('App data format', formatText(CURRENT_SCHEMA_VERSION))}
  </div>
)

const settingsTabView = ({
  model,
  dispatch,
  tab,
}: Props & { tab: SettingsTab }) => {
  switch (tab) {
    case 'customize':
      return themeView({
        theme: model.theme,
        send: (msg) => dispatch({ _tag: 'Theme', msg }),
      })
    case 'about':
      return settingsSectionView({ title: APP_NAME, children: aboutView() })
  }
}

const removeBookDialogView = ({
  model,
  dispatch,
  id,
}: Props & { id: string }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  const title = model.books.find((book) => book.id === id)?.title
  return dialogView({
    title: 'Remove this book?',
    description: `${title ?? 'This book'} and the place you reached in it will be removed from this computer.`,
    onClose: close,
    actions: (
      <>
        <button type='button' onClick={close} className={BUTTON}>
          Keep it
        </button>
        <button
          type='button'
          // The answer that changes something waits for a choice
          autoFocus
          onClick={() => dispatch({ _tag: 'RemoveBook', id })}
          className={clsx(BUTTON, 'text-theme-danger')}
        >
          <IconTrash size='0.875rem' />
          Remove
        </button>
      </>
    ),
  })
}

const dialogOf = ({ model, dispatch }: Props) => {
  switch (model.dialog?._tag) {
    case undefined:
      return null
    case 'Settings':
      return settingsDialogShellView({
        tabs: SETTINGS_TABS,
        current: model.dialog.tab,
        onTab: (tab) => dispatch({ _tag: 'ShowSettingsTab', tab }),
        onClose: () => dispatch({ _tag: 'CloseDialog' }),
        content: settingsTabView({ model, dispatch, tab: model.dialog.tab }),
      })
    case 'RemoveBook':
      return removeBookDialogView({ model, dispatch, id: model.dialog.id })
  }
}

// --- The window

export const appView = ({ model, dispatch }: Props) => {
  const layoutDispatch = (msg: LayoutMsg<Panel>) =>
    dispatch({ _tag: 'Layout', msg })
  return (
    <div className='flex h-full flex-col'>
      {topBarView({
        model: model.layout,
        dispatch: layoutDispatch,
        config: LAYOUT,
        labels: PANEL_LABELS,
        // Its own logo comes later
        logo: (
          <span title={APP_NAME} className='text-theme-text-muted'>
            <IconBooks size='1.25rem' />
          </span>
        ),
        actions: (
          <button
            type='button'
            aria-label='Settings'
            title='Settings: customize the look, and about'
            onClick={() =>
              dispatch({
                _tag: 'OpenDialog',
                dialog: { _tag: 'Settings', tab: 'customize' },
              })
            }
            className={clsx(
              'flex h-8 items-center gap-2 rounded-md px-2',
              model.dialog?._tag === 'Settings'
                ? 'bg-theme-hover'
                : 'hover:bg-theme-hover',
            )}
          >
            <IconSettings size='1rem' className='shrink-0' />
            <span className='hidden text-xs font-medium sm:inline'>
              Settings
            </span>
          </button>
        ),
      })}
      {model.notice !== null && (
        <div
          role='status'
          className='bg-theme-panel border-theme-line flex items-center gap-2 border-b px-4 py-2 text-xs'
        >
          <IconAlertCircle size='0.875rem' className='text-theme-danger' />
          <span className='flex-1'>{model.notice}</span>
          <button
            type='button'
            aria-label='Close the notice'
            onClick={() => dispatch({ _tag: 'CloseNotice' })}
            className={ICON_BUTTON}
          >
            <IconX size='0.75rem' />
          </button>
        </div>
      )}
      {model.outdated &&
        dialogView({
          title: 'This window is out of date',
          description:
            'The reader was updated in another window. Reload to keep going: until then, nothing more is saved here.',
          onClose: () => undefined,
          actions: (
            <button
              type='button'
              autoFocus
              onClick={() => dispatch({ _tag: 'ReloadPage' })}
              className={BUTTON}
            >
              Reload
            </button>
          ),
        })}
      <div className='relative min-h-0 flex-1'>
        {panelsView({
          model: model.layout,
          dispatch: layoutDispatch,
          config: LAYOUT,
          render: (panel, handle) => {
            switch (panel) {
              case 'books':
                return booksPanelView({ model, dispatch, handle })
              case 'toc':
                return tocPanelView({ model, dispatch, handle })
              case 'content':
                return contentPanelView({ model, dispatch, handle })
            }
          },
        })}
      </div>
      {dialogOf({ model, dispatch })}
    </div>
  )
}
