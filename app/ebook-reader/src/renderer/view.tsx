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
  IconBrandGoogleDrive,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconCloudUpload,
  IconFolderPlus,
  IconLink,
  IconList,
  IconLoader2,
  IconPlus,
  IconRefresh,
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
import {
  profileContentView,
  profileSettingsButtonView,
} from 'reader-ui/profile/view'
import { READING_BASE_PX, READING_WIDTH } from 'reader-ui/reading/reading'
import {
  aboutView,
  readingView,
  settingsDialogShellView,
  settingsSectionView,
  themeView,
} from 'reader-ui/settings/view'
import { SCROLLBAR } from 'reader-ui/style'
import { CARD, SOLID, cardTitleView, syncKeyView } from 'reader-ui/sync/view'
import {
  UNREAD_TITLE,
  markIconView,
  markLabel,
  unreadCountView,
  unreadDotView,
} from 'reader-ui/unread'
import { type Dispatcher } from 'tea-cup-fp'

import { type LibraryFile } from '../shared/api'
import { APP_NAME, HISTORY_KEY, LAYOUT, type Panel, TITLE_BAR } from './app'
import { ChapterMemo } from './chapter'
import { type TocEntry, chapterOf } from './epub/epub'
import { type Book, isEntryUnread, unreadCount } from './library'
import { logoView } from './logo'
import { referenceKey } from './reference'
import { CURRENT_SCHEMA_VERSION } from './storage/schema'
import { SNAPSHOT_VERSION } from './sync/snapshot'
import { SYNC_TEXTS } from './sync/sync'
import { type Model, type Msg, type OpenBook, type SettingsTab } from './type'
import { canGoBack, canGoForward } from './url'
import { APP_COMMIT, APP_VERSION, BUILD_DATE } from './version'

interface Props {
  model: Model
  dispatch: Dispatcher<Msg>
}

const PANEL_LABELS: Record<Panel, PanelLabel> = {
  books: { label: 'Books', icon: <IconBooks size='1rem' /> },
  content: { label: 'Reader', icon: <IconBook size='1rem' /> },
  toc: { label: 'Table of contents', icon: <IconList size='1rem' /> },
}

const SETTINGS_TABS: { tab: SettingsTab; label: string }[] = [
  { tab: 'profile', label: 'Profile' },
  { tab: 'library', label: 'Library' },
  { tab: 'customize', label: 'Customize' },
]

const SIDE_ROW =
  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-theme-hover'
// The rows of the table of contents follow the size of the text of the
// book, a step smaller (`em` of the panel, set from the reading settings:
// 14px for the 16px of a new reader)
const TOC_ROW =
  'flex w-full items-baseline gap-2 rounded-md px-2 py-1.5 text-left text-[0.875em] hover:bg-theme-hover'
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
    case 'Wanted':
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

// A book of the library: what was read from it, or its file name while it
// is read, or why it cannot be (a book bought in Apple Books)
interface ShelfEntry {
  file: LibraryFile
  book: Book | null
  error: string | null
}

const shelfOf = (model: Model): ShelfEntry[] =>
  (model.library?.files ?? [])
    .map((file) => ({
      file,
      book: model.books.find((book) => book.id === file.id) ?? null,
      error: model.unreadable[file.id] ?? null,
    }))
    .sort((a, b) =>
      (a.book?.title ?? a.file.fileName).localeCompare(
        b.book?.title ?? b.file.fileName,
      ),
    )

// The folder of Apple Books: a book removed there leaves Apple Books too
const inAppleBooks = (folder: string) =>
  folder.includes('iCloud~com~apple~iBooks') ||
  folder.includes('com.apple.BKAgentService')

const bookRowView = ({
  model,
  dispatch,
  entry,
}: Props & { entry: ShelfEntry }) => {
  const { file, book, error } = entry
  const current = openIdOf(model) === file.id
  const inDrive = file.source === 'drive'
  // A book of Drive not read here yet is downloaded when opened
  const readable = error === null && (book !== null || inDrive)
  const movable =
    !inDrive && model.drive.token !== null && error === null && !model.driveBusy
  return (
    <li key={file.id} className='group relative'>
      <button
        type='button'
        aria-current={current ? 'page' : undefined}
        disabled={!readable}
        title={error ?? undefined}
        onClick={() => dispatch({ _tag: 'OpenBook', id: file.id })}
        className={clsx(
          SIDE_ROW,
          movable ? 'items-start pr-16' : 'items-start pr-9',
          'disabled:cursor-default disabled:opacity-60',
          current && 'bg-theme-hover font-medium',
        )}
      >
        <IconBook size='0.875rem' className='mt-0.5 shrink-0' />
        <span className='flex min-w-0 flex-1 flex-col'>
          <span className='truncate'>
            {book?.title ?? file.fileName.replace(/\.epub$/i, '')}
          </span>
          <span className='text-theme-text-muted flex items-center gap-1 truncate text-xs font-normal'>
            {inDrive && (
              <IconBrandGoogleDrive
                size='0.75rem'
                aria-label='In Google Drive'
                className='shrink-0'
              />
            )}
            {error !== null
              ? 'Cannot be opened (locked to Apple Books?)'
              : book === null
                ? inDrive
                  ? 'Google Drive'
                  : 'Reading…'
                : (book.author ?? '')}
          </span>
        </span>
        {/* The chapters not read yet, as the unread count of a feed */}
        {book !== null && unreadCountView(unreadCount(book) ?? 0)}
      </button>
      {movable && (
        <button
          type='button'
          aria-label={`Move ${book?.title ?? file.fileName} to Google Drive`}
          title='Move the book to Google Drive, to read it on every device'
          onClick={() =>
            dispatch({
              _tag: 'OpenDialog',
              dialog: { _tag: 'MoveToDrive', id: file.id },
            })
          }
          className={clsx(
            ICON_BUTTON,
            'text-theme-text-muted absolute top-1 right-8 opacity-0 group-hover:opacity-100 focus:opacity-100',
          )}
        >
          <IconCloudUpload size='0.875rem' />
        </button>
      )}
      <button
        type='button'
        aria-label={`Remove ${book?.title ?? file.fileName}`}
        title={
          inDrive
            ? 'Move the book to the trash of Google Drive'
            : 'Move the book to the Trash'
        }
        onClick={() =>
          dispatch({
            _tag: 'OpenDialog',
            dialog: { _tag: 'RemoveBook', id: file.id },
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
      {model.readingTitles > 0 && (
        <IconLoader2
          size='0.875rem'
          aria-label='Adding books'
          className='text-theme-text-muted animate-spin'
        />
      )}
      <button
        type='button'
        aria-label='Add books'
        title={
          model.drive.token !== null
            ? 'Add EPUB books: uploaded to Google Drive'
            : 'Add EPUB books: copied into the folder new books go to'
        }
        onClick={() => dispatch({ _tag: 'AddBooks', from: 'file' })}
        className={ICON_BUTTON}
      >
        <IconPlus size='0.875rem' />
      </button>
      <button
        type='button'
        aria-label='Look for new books'
        title='Look for new books in the library folders'
        onClick={() => dispatch({ _tag: 'Rescan' })}
        className={ICON_BUTTON}
      >
        <IconRefresh size='0.875rem' />
      </button>
      <button
        type='button'
        aria-label='Add the Apple Books folder'
        title='Add the folder of Apple Books to the library: its books are read where they are (not the ones bought in its store, which only Apple Books can open)'
        onClick={() => dispatch({ _tag: 'AddFolder', from: 'apple-books' })}
        className={ICON_BUTTON}
      >
        <IconBrandApple size='0.875rem' />
      </button>
    </header>
    <div className={clsx('flex min-h-0 flex-1 flex-col p-2', SCROLLBAR)}>
      {model.library === null ? (
        emptyView('Looking for your books…')
      ) : model.library.files.length === 0 ? (
        <>
          <button
            type='button'
            onClick={() => dispatch({ _tag: 'AddBooks', from: 'file' })}
            className={clsx(SIDE_ROW, 'text-theme-text-muted')}
          >
            <IconPlus size='0.875rem' />
            Add your first book
          </button>
          <button
            type='button'
            onClick={() => dispatch({ _tag: 'AddFolder', from: 'apple-books' })}
            className={clsx(SIDE_ROW, 'text-theme-text-muted')}
          >
            <IconBrandApple size='0.875rem' />
            Add the Apple Books folder
          </button>
          {emptyView(
            'Your books are the EPUB files in your library folders (Settings, Library). Add books with the +, drop them on the window, or add the folder of Apple Books.',
          )}
        </>
      ) : (
        <ul aria-label='Books' className='flex flex-col gap-0.5'>
          {shelfOf(model).map((entry) =>
            bookRowView({ model, dispatch, entry }),
          )}
        </ul>
      )}
    </div>
  </>
)

// --- The contents panel

// The label of an entry with the bold and italic the book gives it
const tocLabelView = (entry: TocEntry) => (
  <span className='min-w-0 flex-1'>
    {entry.runs.map((run, index) => (
      <span
        key={index}
        className={clsx(run.bold && 'font-semibold', run.italic && 'italic')}
      >
        {run.text}
      </span>
    ))}
  </span>
)

// The dot of an entry not read yet, on the first line of a long title and
// said in words to a screen reader. Sized from the text of the contents,
// the same on a heading (0.75em) as on an entry (0.875em)
const tocDotView = (unread: boolean, size: string) => (
  <>
    <span aria-hidden='true' className='shrink-0 [&>svg]:inline'>
      {unreadDotView(!unread, size)}
    </span>
    {unread && <span className='sr-only'>Not read: </span>}
  </>
)

const tocView = ({
  entries,
  book,
  read,
  dispatch,
  depth,
}: {
  entries: TocEntry[]
  book: OpenBook
  // None while what was read from the book is not kept yet (a book the URL
  // opened before its title was read): nothing to mark then
  read: number[] | null
  dispatch: Dispatcher<Msg>
  depth: number
}): React.ReactNode => (
  <ul className='flex flex-col gap-0.5'>
    {entries.map((entry, index) => {
      const chapter =
        entry.path === null ? -1 : chapterOf(book.epub, entry.path)
      // An entry is current when it is in the chapter on screen
      const current = chapter >= 0 && chapter === book.chapter
      // A heading is not read while any entry under it is not
      const unread = isEntryUnread(book.epub, read ?? [], entry)
      const indent = { paddingLeft: `${0.5 + depth * 1.25}rem` }
      // Numbered within its level, as the contents page of a book is
      const number = (
        <span className='text-theme-text-muted min-w-[1.5em] shrink-0 text-right tabular-nums'>
          {index + 1}.
        </span>
      )
      return (
        <li key={`${entry.path ?? 'heading'}#${entry.fragment ?? ''}-${index}`}>
          {/* The row and its control only, so a hover shows the control of
              this entry and not of the entries under it */}
          <div className='group relative'>
            {entry.path === null ? (
              // A heading that only groups the entries under it
              <span
                style={indent}
                className='text-theme-text-muted flex items-baseline gap-2 px-2 pt-2 pb-1 text-[0.75em] font-semibold'
              >
                {tocDotView(unread, `${(0.5 * 0.875) / 0.75}em`)}
                {number}
                {tocLabelView(entry)}
              </span>
            ) : (
              <button
                type='button'
                aria-current={current ? 'location' : undefined}
                onClick={() =>
                  entry.path !== null &&
                  dispatch({
                    _tag: 'GoTo',
                    path: entry.path,
                    fragment: entry.fragment,
                    via: 'contents',
                  })
                }
                style={indent}
                // The number on the first line of a long title
                className={clsx(
                  TOC_ROW,
                  chapter >= 0 && 'pr-[2.5em]',
                  current && 'bg-theme-hover',
                  // One weight: not read wins over the chapter on screen
                  unread ? UNREAD_TITLE : current && 'font-medium',
                )}
              >
                {tocDotView(unread, '0.5em')}
                {number}
                {tocLabelView(entry)}
              </button>
            )}
            {chapter >= 0 && read !== null && (
              // As the control of an article of the RSS reader; the entries
              // in one chapter mark it together
              <button
                type='button'
                // Named with its chapter, as a screen reader goes from one
                // row to the next
                aria-label={`${markLabel(!unread)}: ${entry.label}`}
                title={markLabel(!unread)}
                onClick={() =>
                  dispatch({ _tag: 'MarkChapter', chapter, read: unread })
                }
                // Sized from the text of the contents, as its rows are
                className='text-theme-text-muted hover:text-theme-text-main hover:bg-theme-bg absolute top-[0.2em] right-1 flex h-[1.75em] w-[1.75em] items-center justify-center rounded-md opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
              >
                {markIconView(!unread)}
              </button>
            )}
          </div>
          {entry.children.length > 0 &&
            tocView({
              entries: entry.children,
              book,
              read,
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
  // What is kept of the book open, none while its title is still being read
  const kept =
    book === null ? undefined : model.books.find((each) => each.id === book.id)
  return (
    <>
      <header {...handle} className={PANEL_HEADER}>
        <h2 className='flex-1 text-sm font-semibold'>Table of contents</h2>
        {book !== null && (
          <>
            <button
              type='button'
              aria-label='Mark the book read'
              title='Mark every chapter of the book read'
              disabled={kept === undefined || unreadCount(kept) === 0}
              onClick={() => dispatch({ _tag: 'MarkBook', read: true })}
              className={ICON_BUTTON}
            >
              {markIconView(false)}
            </button>
            <button
              type='button'
              aria-label='Mark the book unread'
              title='Mark every chapter of the book not read'
              disabled={kept === undefined || kept.read.length === 0}
              onClick={() => dispatch({ _tag: 'MarkBook', read: false })}
              className={ICON_BUTTON}
            >
              {markIconView(true)}
            </button>
          </>
        )}
      </header>
      <nav
        aria-label='Table of contents'
        // In the font of the book and sized from its text size, as the
        // reading settings say
        style={{ fontSize: `${model.reading.fontSize}px` }}
        className={clsx(
          'reading-font flex min-h-0 flex-1 flex-col p-2',
          model.reading.font === 'serif' && 'reading-serif',
          SCROLLBAR,
        )}
      >
        {book === null
          ? emptyView('The table of contents of the book open shows here.')
          : book.epub.toc.length === 0
            ? emptyView('This book has no table of contents.')
            : tocView({
                entries: book.epub.toc,
                book,
                read: kept?.read ?? null,
                dispatch,
                depth: 0,
              })}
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
      onClick={() => dispatch({ _tag: 'NextChapter' })}
      className={BUTTON}
    >
      Next
      <IconArrowRight size='0.875rem' />
    </button>
  </nav>
)

const bookView = ({ model, dispatch }: Props) => {
  if (model.opening._tag === 'Opening' || model.opening._tag === 'Wanted') {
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
      onPlaced={(progress) => dispatch({ _tag: 'Placed', progress })}
      onShownWhole={() => dispatch({ _tag: 'ShownWhole' })}
      onGoTo={(path, fragment) =>
        dispatch({ _tag: 'GoTo', path, fragment, via: 'link' })
      }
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

// Copy reference: the book file and the chapter in it, to paste to an AI
// agent that reads the files of this computer; done (a check) while the
// reader stays on the chapter it was copied for
const referenceButtonView = ({ model, dispatch }: Props) => {
  const book = openBookOf(model)
  if (book === null) {
    return null
  }
  const copied = model.copiedReference === referenceKey(book)
  return (
    <button
      type='button'
      aria-label='Copy a reference to this chapter'
      title='Copy a reference to this chapter for an AI agent: the book file, and the chapter inside it'
      onClick={() => dispatch({ _tag: 'CopyReference' })}
      className='hover:bg-theme-hover rounded-md p-1.5'
    >
      {copied ? (
        <IconCheck size='0.875rem' aria-label='Copied' />
      ) : (
        <IconLink size='0.875rem' />
      )}
    </button>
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
        {referenceButtonView({ model, dispatch })}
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

// A folder for people: the home folder as `~`
const folderText = (folder: string) => folder.replace(/^\/Users\/[^/]+/, '~')

// The library folders, like the library folders of a game store: their
// books are read where they are, and one of them takes the books added
const libraryView = ({ model, dispatch }: Props) => {
  const settings = model.library?.settings
  return settingsSectionView({
    title: 'Library folders',
    children: (
      <>
        <p className='text-theme-text-muted text-xs'>
          Your books are the EPUB files in these folders, and in their
          subfolders, read where they are. Books you add with the + are copied
          into the one marked for new books.
        </p>
        <ul className='border-theme-line divide-theme-line flex flex-col divide-y rounded-lg border'>
          {(settings?.folders ?? []).map((folder) => {
            const count =
              model.library?.files.filter((file) => file.folder === folder)
                .length ?? 0
            return (
              <li key={folder} className='flex items-center gap-2 px-3 py-2'>
                <span className='flex min-w-0 flex-1 flex-col'>
                  <span className='truncate text-sm' title={folder}>
                    {folderText(folder)}
                  </span>
                  <span className='text-theme-text-muted text-xs'>
                    {count === 1 ? '1 book' : `${count} books`}
                    {inAppleBooks(folder) && ' · Apple Books'}
                  </span>
                </span>
                {settings?.addTo === folder ? (
                  <span className='bg-theme-panel text-theme-text-muted rounded-full px-2.5 py-0.5 text-xs font-medium'>
                    New books go here
                  </span>
                ) : (
                  <button
                    type='button'
                    onClick={() => dispatch({ _tag: 'SetAddTo', folder })}
                    className={BUTTON}
                  >
                    Put new books here
                  </button>
                )}
                <button
                  type='button'
                  aria-label={`Remove ${folderText(folder)} from the library`}
                  title='Remove from the library (its files stay where they are)'
                  onClick={() => dispatch({ _tag: 'RemoveFolder', folder })}
                  className={ICON_BUTTON}
                >
                  <IconX size='0.875rem' />
                </button>
              </li>
            )
          })}
          {(settings?.folders.length ?? 0) === 0 && (
            <li className='text-theme-text-muted px-3 py-2 text-xs'>
              No library folder: add one to see your books.
            </li>
          )}
        </ul>
        <div className='flex flex-wrap gap-2'>
          <button
            type='button'
            onClick={() => dispatch({ _tag: 'AddFolder', from: 'folder' })}
            className={BUTTON}
          >
            <IconFolderPlus size='0.875rem' />
            Add a folder
          </button>
          <button
            type='button'
            onClick={() => dispatch({ _tag: 'AddFolder', from: 'apple-books' })}
            className={BUTTON}
          >
            <IconBrandApple size='0.875rem' />
            Add the Apple Books folder
          </button>
        </div>
        <p className='text-theme-text-muted text-xs'>
          Removing a folder from the library leaves its files where they are.
          Books bought in the Apple Books store are locked to it, and cannot be
          opened here.
        </p>
      </>
    ),
  })
}

// Google Drive, storage for the books and never an account: connected once,
// its token kept in the box of the sync key, so the other devices of the
// key use it with no Google step
const driveView = ({ model, dispatch }: Props) => {
  const status = model.library?.drive ?? null
  const connected = model.drive.token !== null
  const count =
    model.library?.files.filter((file) => file.source === 'drive').length ?? 0
  return (
    <div className={CARD}>
      {cardTitleView(<IconBrandGoogleDrive size='1rem' />, 'Google Drive')}
      {status !== null && !status.available ? (
        <p className='text-theme-text-muted text-xs'>
          Google Drive is not set up in this build of the app (it has no Google
          client to connect with).
        </p>
      ) : connected ? (
        <>
          <p className='text-theme-text-muted text-xs'>
            Connected: your books are in the Ebook Reader folder of your Google
            Drive ({count === 1 ? '1 book' : `${count} books`}), and books you
            add are uploaded there.{' '}
            {model.sync._tag === 'KeyOn'
              ? 'Every device of your sync key reads them, with no Google sign in of its own.'
              : 'Turn on sync to read them on your other devices, with no Google sign in of their own.'}
          </p>
          {status?.error != null && (
            <p className='text-theme-danger text-xs'>{status.error}</p>
          )}
          <button
            type='button'
            onClick={() => dispatch({ _tag: 'DisconnectDrive' })}
            title='Every device of your sync key stops using Google Drive; the books stay in your Drive'
            className={clsx(BUTTON, 'self-center')}
          >
            Disconnect on every device
          </button>
        </>
      ) : (
        <>
          <p className='text-theme-text-muted text-xs'>
            Keep your books in a folder of your own Google Drive, read on every
            device of your sync key. Google Drive is only storage, not an
            account: the app asks for the files it makes and nothing else (not
            your name or email), and the access goes into your sync key,
            encrypted.
          </p>
          <button
            type='button'
            onClick={() => dispatch({ _tag: 'ConnectDrive' })}
            disabled={model.driveBusy}
            className={clsx(SOLID, 'self-center disabled:opacity-50')}
          >
            {model.driveBusy
              ? 'Waiting for Google in your browser…'
              : 'Connect Google Drive'}
          </button>
        </>
      )}
    </div>
  )
}

// What is yours and goes with you: who this reader is, then sync (the sync
// key, which is the account: no login, everything it carries encrypted on
// this device, `doc/account-model.md`) and Google Drive, then About, as in
// the Profile tab of the RSS reader
const profileView = ({ model, dispatch }: Props) => (
  <div className='divide-theme-line flex flex-col divide-y'>
    {settingsSectionView({
      title: 'Profile',
      children: profileContentView({
        model: model.profile,
        dispatch: (msg) => dispatch({ _tag: 'Profile', msg }),
        appName: APP_NAME,
        hint: 'Names the window (in the Window menu on a Mac), to tell your readers apart (one for work, one for personal).',
      }),
    })}
    {settingsSectionView({
      title: 'Sync',
      children: (
        <>
          <p className='text-theme-text-muted text-xs'>
            Your profile, and where you are in your books of Google Drive, on
            all your devices.
          </p>
          <div className='flex flex-col gap-3'>
            {syncKeyView({
              model: model.sync,
              dispatch: (msg) => dispatch({ _tag: 'Sync', msg }),
              onSyncNow: () => dispatch({ _tag: 'SyncNow' }),
              texts: SYNC_TEXTS,
            })}
            {driveView({ model, dispatch })}
          </div>
        </>
      ),
    })}
    {settingsSectionView({
      title: 'About',
      children: aboutView({
        app: { version: APP_VERSION, commit: APP_COMMIT, builtAt: BUILD_DATE },
        appFormat: CURRENT_SCHEMA_VERSION,
        worker: model.workerVersion,
        workerFormat: SNAPSHOT_VERSION,
      }),
    })}
  </div>
)

const settingsTabView = ({
  model,
  dispatch,
  tab,
}: Props & { tab: SettingsTab }) => {
  switch (tab) {
    case 'profile':
      return profileView({ model, dispatch })
    case 'library':
      return libraryView({ model, dispatch })
    case 'customize':
      return themeView({
        theme: model.theme,
        send: (msg) => dispatch({ _tag: 'Theme', msg }),
        readerHint:
          'The reader and the table of contents have their own, the text size in the Aa of the header of the reader.',
      })
  }
}

const removeBookDialogView = ({
  model,
  dispatch,
  id,
}: Props & { id: string }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  const file = model.library?.files.find((each) => each.id === id)
  const title =
    model.books.find((book) => book.id === id)?.title ?? file?.fileName
  const apple = file !== undefined && inAppleBooks(file.folder)
  const inDrive = file?.source === 'drive'
  return dialogView({
    title: inDrive
      ? 'Move this book to the trash of Google Drive?'
      : 'Move this book to the Trash?',
    description: inDrive
      ? `${title ?? 'This book'} goes to the trash of your Google Drive, where you can take it back from, and leaves every device of your sync key.`
      : `${title ?? 'This book'} goes to the Trash, where you can take it back from.${apple ? ' It is in the folder of Apple Books, so it leaves Apple Books too.' : ''}`,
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
          Move to the Trash
        </button>
      </>
    ),
  })
}

// A book of a library folder moved to Google Drive, with its place and the
// chapters read
const moveToDriveDialogView = ({
  model,
  dispatch,
  id,
}: Props & { id: string }) => {
  const close = () => dispatch({ _tag: 'CloseDialog' })
  const file = model.library?.files.find((each) => each.id === id)
  const title =
    model.books.find((book) => book.id === id)?.title ?? file?.fileName
  const apple = file !== undefined && inAppleBooks(file.folder)
  return dialogView({
    title: 'Move this book to Google Drive?',
    description: `${title ?? 'This book'} is uploaded to the Ebook Reader folder of your Google Drive, where every device of your sync key reads it, with the place you reached and the chapters you read. Its file here then goes to the Trash, where you can take it back from.${apple ? ' It is in the folder of Apple Books, so it leaves Apple Books too.' : ''}`,
    onClose: close,
    actions: (
      <>
        <button type='button' onClick={close} className={BUTTON}>
          Keep it here
        </button>
        <button
          type='button'
          autoFocus
          onClick={() => dispatch({ _tag: 'MoveToDrive', id })}
          className={BUTTON}
        >
          <IconCloudUpload size='0.875rem' />
          Move to Google Drive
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
    case 'MoveToDrive':
      return moveToDriveDialogView({ model, dispatch, id: model.dialog.id })
  }
}

// --- The window

// Back and forward through the history of the window, as Command [ and ]
// and the side buttons of a mouse do, each disabled with no entry that way
const historyView = ({ model, dispatch }: Props) => (
  <>
    <button
      type='button'
      aria-label='Back'
      title={`Back (${HISTORY_KEY} [)`}
      disabled={!canGoBack(model.history)}
      onClick={() => dispatch({ _tag: 'MoveInHistory', by: -1 })}
      className={HISTORY_BUTTON}
    >
      <IconChevronLeft size='1rem' />
    </button>
    <button
      type='button'
      aria-label='Forward'
      title={`Forward (${HISTORY_KEY} ])`}
      disabled={!canGoForward(model.history)}
      onClick={() => dispatch({ _tag: 'MoveInHistory', by: 1 })}
      className={HISTORY_BUTTON}
    >
      <IconChevronRight size='1rem' />
    </button>
  </>
)

const HISTORY_BUTTON =
  'enabled:hover:bg-theme-hover flex h-8 items-center rounded-md px-1.5 disabled:opacity-40'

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
        logo: logoView(),
        navigation: historyView({ model, dispatch }),
        titleBar: TITLE_BAR,
        actions: profileSettingsButtonView({
          model: model.profile,
          appName: APP_NAME,
          title:
            'Settings: profile and sync, library folders, and customize the look',
          open: model.dialog?._tag === 'Settings',
          onClick: () =>
            dispatch({
              _tag: 'OpenDialog',
              dialog: { _tag: 'Settings', tab: 'profile' },
            }),
        }),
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
