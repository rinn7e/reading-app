/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import {
  NO_TOAST,
  type ToastTone,
  showToast,
  toastUpdate,
} from 'reader-ui/toast/toast'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { NO_DRIVE } from '../src/renderer/drive'
import { type Book, START } from '../src/renderer/library'
import {
  type BookRow,
  BooksPanelMemo,
  bookDetailOf,
  bookDetailText,
  booksPanelProps,
  inAppOf,
} from '../src/renderer/panel/books'
import { BOOK_ROW_DETAIL, BOOK_ROW_TITLE } from '../src/renderer/style'
import { type Model, type Msg } from '../src/renderer/type'
import { modelWith } from '../src/renderer/update'
import {
  EMPTY_WEB,
  copiedAbout,
  withLink,
  withWebBook,
} from '../src/renderer/web'
import { DEAD_LINK, type LibraryFile } from '../src/shared/api'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const file = (
  id: string,
  folder: string,
  subfolder = '',
  source: LibraryFile['source'] = 'local',
): LibraryFile => ({
  id,
  fileName: `${id}.epub`,
  folder,
  subfolder,
  modifiedAt: 0,
  source,
  cached: true,
  imported: false,
  size: null,
})

// A library of two folders, a book in a subfolder of a subfolder, and a
// book of Google Drive, connected
const model: Model = {
  ...modelWith(),
  library: {
    settings: {
      folders: ['/me/Books', '/me/Novels'],
      addTo: '/me/Books',
      addToDrive: true,
    },
    files: [
      file('top', '/me/Books'),
      file('deep', '/me/Books', 'Fiction/Old'),
      file('novel', '/me/Novels'),
      file('drive:1', '', '', 'drive'),
    ],
    browser: null,
    drive: { available: true, connected: true, canImport: false, error: null },
  },
  drive: { ...NO_DRIVE, token: 'token', at: 1 },
}

const handle = { draggable: true }

let root: Root
let container: HTMLElement
let sent: Msg[]

const show = (closedGroups: string[], shownModel: Model = model) =>
  act(() =>
    root.render(
      <BooksPanelMemo
        {...booksPanelProps({ ...shownModel, closedGroups }, handle, (msg) => {
          sent.push(msg)
        })}
      />,
    ),
  )

// The library with the book of Drive not downloaded here, 329 MB in Drive
const notDownloaded: Model = {
  ...model,
  library:
    model.library === null
      ? null
      : {
          ...model.library,
          files: model.library.files.map((each) =>
            each.id === 'drive:1'
              ? { ...each, cached: false, size: 329_000_000 }
              : each,
          ),
        },
}

const row: BookRow = {
  id: 'a',
  fileName: 'a.epub',
  place: { _tag: 'Drive', cached: true, size: 329_000_000 },
  read: { title: 'A', author: 'Someone', unread: 2, bookmarks: 0 },
  error: null,
  current: false,
  movable: false,
  download: null,
  lastRead: false,
}

// The names of the groups and books shown, in order: a book by the first
// of its two lines
const shown = () =>
  Array.from(
    container.querySelectorAll<HTMLElement>(
      'button[aria-expanded]:not([aria-hidden]), li.group > button:first-child',
    ),
  ).map((button) =>
    button.hasAttribute('aria-expanded')
      ? button.textContent
      : (button.querySelector('span > span')?.textContent ?? null),
  )

// The two lines of the row of a book: its title, then what is known of it
const linesOf = (id: string) => {
  const button = container.querySelector<HTMLButtonElement>(
    `li.group > button[data-book="${id}"]`,
  )
  const [title, detail] = Array.from(
    button?.querySelectorAll(':scope > span > span') ?? [],
  )
  return { button, title, detail }
}

const ids = (rows: BookRow[]) => rows.map((row) => row.id)

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  sent = []
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('the Books panel', () => {
  it('groups the books by library folder, subfolder and Google Drive', () => {
    const { groups } = booksPanelProps(model, handle, () => undefined)
    expect(groups?.map((group) => [group.name, ids(group.books)])).toEqual([
      ['Books', ['top']],
      ['Novels', ['novel']],
      ['Google Drive', ['drive:1']],
    ])
    const fiction = groups?.[0]?.groups[0]
    expect(fiction?.name).toBe('Fiction')
    expect(fiction?.groups[0]?.id).toBe('/me/Books/Fiction/Old')
    expect(ids(fiction?.groups[0]?.books ?? [])).toEqual(['deep'])
  })

  it('shows a group open with its books, then its subfolders', () => {
    show([])
    expect(shown()).toEqual([
      'Books',
      'top',
      'Fiction',
      'Old',
      'deep',
      'Novels',
      'novel',
      'Google Drive',
      'drive:1',
    ])
  })

  it('hides everything under a group closed, its subfolders too', () => {
    show(['/me/Books'])
    expect(shown()).toEqual([
      'Books',
      'Novels',
      'novel',
      'Google Drive',
      'drive:1',
    ])
    show(['/me/Books/Fiction'])
    expect(shown()).toEqual([
      'Books',
      'top',
      'Fiction',
      'Novels',
      'novel',
      'Google Drive',
      'drive:1',
    ])
  })

  it('opens and closes a group from its row', () => {
    show([])
    const row = container.querySelector<HTMLButtonElement>(
      'button[aria-expanded="true"]:not([aria-hidden])',
    )
    act(() => row?.click())
    expect(sent).toEqual([{ _tag: 'ToggleGroup', id: '/me/Books' }])
  })

  it('gives every book row a title and a second line, whatever the book', () => {
    show([], notDownloaded)
    for (const id of ['top', 'deep', 'novel', 'drive:1']) {
      const { title, detail } = linesOf(id)
      expect(title?.textContent).toBe(id)
      // One line each, whatever it says: the classes that set their height
      expect(title?.className).toContain(BOOK_ROW_TITLE)
      expect(detail?.className).toContain(BOOK_ROW_DETAIL)
      expect(detail?.textContent).not.toBe('')
    }
    expect(linesOf('top').detail?.textContent).toBe('Unknown author')
  })

  it('shows a book of Drive not downloaded muted, with its size', () => {
    show([], notDownloaded)
    const { button, detail } = linesOf('drive:1')
    expect(detail?.textContent).toBe('Not downloaded, 329 MB')
    expect(detail?.querySelector('svg')).not.toBeNull()
    expect(button?.className).toContain('text-theme-text-muted')
    expect(button?.title).toBe(
      'Opening the book downloads it from Google Drive',
    )
    // Once downloaded, a row like the others
    show([])
    expect(linesOf('drive:1').detail?.textContent).toBe('Unknown author')
    expect(linesOf('drive:1').button?.className).not.toContain(
      'text-theme-text-muted',
    )
  })

  it('shows the download of a book in its second line, and cancels it', () => {
    show([], {
      ...notDownloaded,
      downloads: {
        'drive:1': {
          _tag: 'Downloading',
          received: 123_000_000,
          total: 329_000_000,
        },
      },
    })
    expect(linesOf('drive:1').detail?.textContent).toBe('123 of 329 MB')
    expect(linesOf('drive:1').detail?.className).toContain(BOOK_ROW_DETAIL)
    const bar = container.querySelector('[role=progressbar]')
    expect(bar?.getAttribute('aria-valuenow')).toBe('37')
    expect(bar?.getAttribute('aria-label')).toBe('Download of drive:1')
    act(() =>
      container
        .querySelector<HTMLButtonElement>(
          '[aria-label="Cancel the download of drive:1"]',
        )
        ?.click(),
    )
    expect(sent).toEqual([{ _tag: 'CancelDownload', id: 'drive:1' }])
  })
})

describe('a book of Drive not downloaded but read on another device', () => {
  it('shows no count of chapters until it is downloaded here', () => {
    const book: Book = {
      id: 'drive:1',
      title: 'Read Elsewhere',
      author: 'Someone',
      addedAt: 0,
      position: START,
      read: [],
      marks: {},
      chapters: [0, 1, 2],
      contentsScroll: { progress: 0, at: 0 },
      bookmarks: { kept: {}, removed: {} },
    }
    const withBook = (each: Model): Model => ({
      ...each,
      books: [...each.books, book],
    })
    show([], withBook(notDownloaded))
    // The count of chapters, the one span of the button with tabular numbers
    const count = () =>
      linesOf('drive:1').button?.querySelector(':scope > .tabular-nums')
        ?.textContent ?? null
    expect(linesOf('drive:1').detail?.textContent).toBe(
      'Not downloaded, 329 MB',
    )
    expect(count()).toBeNull()
    show([], withBook({ ...notDownloaded, library: model.library }))
    expect(linesOf('drive:1').detail?.textContent).toBe('Someone')
    expect(count()).toBe('3')
  })
})

describe('the count of the bookmarks of a book on its row', () => {
  const mark = (at: number) => ({
    chapter: 0,
    progress: 0,
    words: 'Some words',
    name: null,
    at,
  })
  // A book of Drive downloaded here, two bookmarks kept and a third
  // removed after it was made
  const marked: Book = {
    id: 'drive:1',
    title: 'Marked',
    author: 'Someone',
    addedAt: 0,
    position: START,
    read: [],
    marks: {},
    chapters: [0, 1, 2],
    contentsScroll: { progress: 0, at: 0 },
    bookmarks: {
      kept: { a: mark(1), b: mark(2), c: mark(3) },
      removed: { c: 4 },
    },
  }
  const withMarked = (each: Model, book: Book = marked): Model => ({
    ...each,
    books: [...each.books, book],
  })

  it('counts the bookmarks shown, not the ones removed', () => {
    const { groups } = booksPanelProps(withMarked(model), handle, () => {})
    const drive = groups?.find((group) => group.name === 'Google Drive')
    expect(drive?.books[0]?.read?.bookmarks).toBe(2)
  })

  it('shows the icon and the count after the author, heard as bookmarks', () => {
    show([], withMarked(model))
    const { detail } = linesOf('drive:1')
    expect(detail?.querySelectorAll('svg')).toHaveLength(1)
    // The dot, the count, then what a screen reader hears
    expect(detail?.textContent).toBe('Someone·2, 2 bookmarks')
    expect(detail?.querySelector('.sr-only')?.textContent).toBe(', 2 bookmarks')
    const one: Book = {
      ...marked,
      bookmarks: { kept: { a: mark(1) }, removed: {} },
    }
    show([], withMarked(model, one))
    expect(
      linesOf('drive:1').detail?.querySelector('.sr-only')?.textContent,
    ).toBe(', 1 bookmark')
  })

  it('shows nothing new for a book with none', () => {
    show(
      [],
      withMarked(model, { ...marked, bookmarks: { kept: {}, removed: {} } }),
    )
    const { detail } = linesOf('drive:1')
    expect(detail?.textContent).toBe('Someone')
    expect(detail?.querySelector('svg')).toBeNull()
  })

  it('leaves the count out where the second line says something else', () => {
    const counted: BookRow = {
      ...row,
      read: { ...row.read!, bookmarks: 2 },
    }
    expect(bookDetailOf(counted)).toEqual({
      _tag: 'Author',
      author: 'Someone',
      bookmarks: 2,
    })
    const others: BookRow[] = [
      { ...counted, place: { _tag: 'Drive', cached: false, size: null } },
      {
        ...counted,
        download: { _tag: 'Downloading', received: 1, total: 2 },
      },
      { ...counted, download: { _tag: 'Failed', error: 'Gone' } },
      { ...counted, error: 'Locked' },
      { ...counted, place: { _tag: 'InApp' } },
    ]
    for (const each of others) {
      expect(bookDetailOf(each)._tag).not.toBe('Author')
    }
    // Not downloaded: what it says wins, with no count
    show([], withMarked(notDownloaded))
    expect(linesOf('drive:1').detail?.textContent).toBe(
      'Not downloaded, 329 MB',
    )
  })
})

describe('a book row on a device with no hover', () => {
  it('shows Cancel beside the actions button while a book downloads', () => {
    show([], {
      ...notDownloaded,
      touch: true,
      downloads: {
        'drive:1': { _tag: 'Downloading', received: 1, total: 2 },
      },
    })
    const item = linesOf('drive:1').button?.parentElement
    expect(
      item?.querySelector('[aria-label="Actions of drive:1"]'),
    ).not.toBeNull()
    expect(
      item?.querySelector('[aria-label="Cancel the download of drive:1"]')
        ?.className,
    ).toContain('right-10')
    expect(linesOf('drive:1').button?.className).toContain('pr-20')
  })
})

describe('a failed download on a book row', () => {
  it('is announced outside the row button, and tried again', () => {
    show([], {
      ...notDownloaded,
      downloads: {
        'drive:1': { _tag: 'Failed', error: 'The download stopped' },
      },
    })
    const { button, detail } = linesOf('drive:1')
    expect(detail?.textContent).toBe('The download stopped')
    expect(detail?.className).toContain('text-theme-danger')
    expect(detail?.className).toContain(BOOK_ROW_DETAIL)
    // The children of a button are not read as roles, so the alert is a
    // sibling of it
    expect(button?.querySelector('[role=alert]')).toBeNull()
    expect(
      button?.parentElement?.querySelector(':scope > [role=alert]')
        ?.textContent,
    ).toBe('The download stopped')
    expect(button?.title).toBe('The download stopped')
    act(() =>
      container
        .querySelector<HTMLButtonElement>(
          '[aria-label="Retry the download of drive:1"]',
        )
        ?.click(),
    )
    expect(sent).toEqual([{ _tag: 'RetryDownload', id: 'drive:1' }])
  })
})

describe('a book of Google Drive in the web release', () => {
  it('shows greyed, saying it opens in the apps, and not twice', () => {
    const known = (id: string): Book => ({
      id,
      title: `Title ${id}`,
      author: 'Someone',
      addedAt: 0,
      position: START,
      read: [],
      marks: {},
      chapters: null,
      contentsScroll: { progress: 0, at: 0 },
      bookmarks: { kept: {}, removed: {} },
    })
    const rows = inAppOf(
      {
        ...model,
        books: [known('drive:2'), known('drive:1'), known('url:abc')],
      },
      new Set(['drive:1']),
    )
    // Only a book of Drive the library here does not hold
    expect(rows.map(({ row }) => row.id)).toEqual(['drive:2'])
    // None while the key carries no connection of Drive
    expect(
      inAppOf(
        {
          ...model,
          drive: { ...model.drive, token: null },
          books: [known('drive:2')],
        },
        new Set(),
      ),
    ).toEqual([])
    expect(rows[0]?.source).toBe('drive')
    const shownRow = rows[0]?.row
    expect(shownRow?.place).toEqual({ _tag: 'InApp' })
    expect(shownRow && bookDetailText(bookDetailOf(shownRow))).toBe(
      'Opens in the desktop and iPhone apps, coming soon',
    )
  })
})

describe('the second line of a book row', () => {
  it('says what is known of the book', () => {
    const text = (each: BookRow) => bookDetailText(bookDetailOf(each))
    expect(text(row)).toBe('Someone')
    expect(text({ ...row, read: null })).toBe('Unknown author')
    const notHere: BookRow = {
      ...row,
      place: { _tag: 'Drive', cached: false, size: 329_000_000 },
    }
    expect(text(notHere)).toBe('Not downloaded, 329 MB')
    expect(
      text({ ...notHere, place: { _tag: 'Drive', cached: false, size: null } }),
    ).toBe('Not downloaded')
    expect(text({ ...row, place: { _tag: 'Local' } })).toBe('Someone')
    expect(
      text({
        ...notHere,
        download: { _tag: 'Downloading', received: 5_000_000, total: null },
      }),
    ).toBe('5.0 MB')
    expect(
      text({
        ...row,
        download: { _tag: 'Failed', error: 'The download stopped' },
      }),
    ).toBe('The download stopped')
    expect(text({ ...row, error: 'Locked' })).toBe(
      'Cannot be opened (locked to Apple Books?)',
    )
    // A Kindle book with DRM says so, not Apple Books
    expect(text({ ...row, error: 'Locked by Kindle DRM' })).toBe(
      'Locked by Kindle DRM',
    )
  })
})

describe('a book of the web on its row', () => {
  const ID = 'url:0123456789abcdef'
  const URL = 'https://example.org/gone.epub'
  // The library with a book of the web, its link dead, not downloaded here
  const libraryOf = (cached: boolean, failed: boolean): Model => ({
    ...model,
    library:
      model.library === null
        ? null
        : {
            ...model.library,
            files: [
              ...model.library.files,
              { ...file(ID, '', '', 'web'), cached, size: 10 },
            ],
          },
    web: withLink(
      withWebBook(EMPTY_WEB, { id: ID, url: URL, size: 10 }, 1),
      ID,
      true,
      2,
    ),
    downloads: failed
      ? { [ID]: { _tag: 'Failed', error: `${DEAD_LINK} (404)` } }
      : {},
  })
  const webRow: BookRow = {
    ...row,
    id: ID,
    place: {
      _tag: 'Web',
      cached: false,
      size: 10,
      url: URL,
      dead: false,
      copied: null,
    },
  }

  it('says the link no longer works, and what that means for each device', () => {
    show([], libraryOf(false, true))
    expect(shown()).toContain('From the web')
    const { button, detail } = linesOf(ID)
    expect(detail?.textContent).toBe('The link no longer works')
    expect(detail?.className).toContain('text-theme-danger')
    expect(button?.title).toContain(
      'no device of your sync key can download it',
    )
    // Announced outside the button, as a failed download is
    expect(
      button?.parentElement?.querySelector(':scope > [role=alert]')
        ?.textContent,
    ).toContain('no device of your sync key can download it')
    show([], libraryOf(true, false))
    expect(linesOf(ID).button?.title).toContain('This device keeps its copy')
  })

  it('keeps Copy link, Copy share link and Remove beside Retry once its download failed', () => {
    show([], libraryOf(false, true))
    const button = (label: string) =>
      container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)
    expect(button(`Retry the download of ${ID}`)).not.toBeNull()
    act(() => button(`Copy the link of ${ID}.epub`)?.click())
    act(() => button(`Copy the share link of ${ID}.epub`)?.click())
    act(() => button(`Remove ${ID}.epub`)?.click())
    expect(sent).toEqual([
      { _tag: 'CopyBookUrl', url: URL },
      { _tag: 'CopyShareLink', url: URL },
      { _tag: 'OpenDialog', dialog: { _tag: 'RemoveBook', id: ID } },
    ])
  })

  it('shows a check on the button whose copy the toast says was done', () => {
    const button = (label: string) =>
      container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)
    const copiedOf = (label: string) =>
      button(label)?.querySelector('[aria-label="Copied"]') ?? null
    const share = `Copy the share link of ${ID}.epub`
    const link = `Copy the link of ${ID}.epub`
    const toastOf = (tone: ToastTone, about: string): Model => ({
      ...libraryOf(false, false),
      toast: toastUpdate(showToast('Copied', tone, about), NO_TOAST, {
        reducedMotion: false,
      })[0],
    })
    show([], toastOf('Done', copiedAbout('ShareLink', URL)))
    expect(copiedOf(share)).not.toBeNull()
    expect(copiedOf(link)).toBeNull()
    show([], toastOf('Done', copiedAbout('Link', URL)))
    expect(copiedOf(share)).toBeNull()
    expect(copiedOf(link)).not.toBeNull()
    // A copy that failed shows no check
    show([], toastOf('Failed', copiedAbout('ShareLink', URL)))
    expect(copiedOf(share)).toBeNull()
  })

  it('tells a download on its way first, then a dead link, then the rest', () => {
    const text = (each: BookRow) => bookDetailText(bookDetailOf(each))
    const dead: BookRow = {
      ...webRow,
      place: { ...webRow.place, dead: true } as BookRow['place'],
    }
    expect(text(webRow)).toBe('Not downloaded, 0.0 MB')
    expect(bookDetailOf(dead)).toEqual({ _tag: 'DeadLink', cached: false })
    expect(
      bookDetailOf({
        ...dead,
        place: { ...dead.place, cached: true } as BookRow['place'],
      }),
    ).toEqual({ _tag: 'DeadLink', cached: true })
    // A Retry of a dead link shows how far it is
    expect(
      text({
        ...dead,
        download: { _tag: 'Downloading', received: 5_000_000, total: null },
      }),
    ).toBe('5.0 MB')
    expect(text({ ...dead, download: { _tag: 'Failed', error: 'Gone' } })).toBe(
      'The link no longer works',
    )
  })
})
