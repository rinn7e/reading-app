/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { DEFAULT_PROFILE } from 'reader-ui/profile/profile'
import { DEFAULT_THEME } from 'reader-ui/theme/theme'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  DialogMemo,
  type DialogShown,
  type DriveShown,
  type FolderRow,
  dialogShown,
} from '../src/renderer/dialog'
import { type Model, type Msg } from '../src/renderer/type'
import { modelWith, update } from '../src/renderer/update'
import { type DriveStatus, type LibraryFile } from '../src/shared/api'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const LAST_FOLDER_LINE =
  'There must be at least one library folder: add another one before removing this one.'

const NO_DRIVE: DriveShown = {
  status: null,
  connected: false,
  email: null,
  count: 0,
  imported: 0,
  addTo: false,
  keyOn: false,
  busy: false,
}

const CONNECTED: DriveStatus = {
  available: true,
  connected: true,
  canImport: true,
  error: null,
}

const DRIVE: DriveShown = {
  status: CONNECTED,
  connected: true,
  email: 'reader@example.com',
  count: 3,
  imported: 1,
  addTo: true,
  keyOn: true,
  busy: false,
}

const BOOKS = { folder: '/Books', count: 2, addTo: true }
const BOOKS_NOT_CHOSEN = { ...BOOKS, addTo: false }
const BOOKS_ONE = { ...BOOKS, count: 1 }

const libraryTab = (
  folders: FolderRow[],
  drive: DriveShown = NO_DRIVE,
  tab: 'library' | 'profile' = 'library',
): DialogShown => ({
  _tag: 'Settings',
  tab,
  profile: DEFAULT_PROFILE,
  sync: {
    _tag: 'Off',
    joinKey: '',
    joinError: null,
    confirmReplace: false,
    leaving: { _tag: 'None' },
  },
  theme: DEFAULT_THEME,
  workerVersion: { _tag: 'Loading' },
  systemDark: false,
  folders,
  drive,
  devices: null,
})

// The settings open on their Library tab
const withLibraryTab = (model: Model): Model =>
  update(
    { _tag: 'OpenDialog', dialog: { _tag: 'Settings', tab: 'library' } },
    model,
  )[0]

let root: Root
let container: HTMLElement
let sent: Msg[]

const show = (folders: FolderRow[], drive?: DriveShown) =>
  act(() =>
    root.render(
      <DialogMemo
        dialog={libraryTab(folders, drive)}
        surface='Dialog'
        dispatch={(msg) => {
          sent.push(msg)
        }}
      />,
    ),
  )

const removeButtons = () =>
  Array.from(
    container.querySelectorAll<HTMLButtonElement>(
      'button[aria-label^="Remove "]',
    ),
  )

const headings = () =>
  Array.from(container.querySelectorAll('h3')).map((h) => h.textContent)

// The text of each row of the Cloud Library, with its count
const cloudRows = () =>
  Array.from(
    Array.from(container.querySelectorAll('section'))
      .find((section) => section.textContent.startsWith('Cloud Library'))
      ?.querySelectorAll('li') ?? [],
    (row) => row.textContent,
  )

const buttonNamed = (name: string) =>
  Array.from(container.querySelectorAll('button')).find(
    (button) => button.textContent === name,
  )

// Each row of the Library tab, local and cloud, with what it says of new
// books: its mark, its button, or nothing
const newBooksMarks = () =>
  Array.from(container.querySelectorAll('li'), (row) => {
    const text = row.textContent
    return text.includes('Folder for new books')
      ? 'chosen'
      : text.includes('Use for new books')
        ? 'use'
        : 'none'
  })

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

describe('the library folders of the settings', () => {
  it('keep the only folder, saying why', () => {
    show([{ folder: '/Books', count: 2, addTo: true }])
    const [remove] = removeButtons()
    expect(remove?.disabled).toBe(true)
    act(() => remove?.click())
    expect(sent).toEqual([])
    expect(container.textContent).toContain(LAST_FOLDER_LINE)
  })

  it('remove either of two folders', () => {
    show([
      { folder: '/Books', count: 2, addTo: true },
      { folder: '/More', count: 0, addTo: false },
    ])
    const buttons = removeButtons()
    expect(buttons.map((button) => button.disabled)).toEqual([false, false])
    act(() => buttons[1]?.click())
    expect(sent).toEqual([{ _tag: 'RemoveFolder', folder: '/More' }])
    expect(container.textContent).not.toContain(LAST_FOLDER_LINE)
  })
})

describe('where the books of the library come from', () => {
  it('shows the Local Library alone while Google Drive is not connected', () => {
    show([BOOKS, { folder: '/More', count: 1, addTo: false }])
    expect(headings()).toEqual(['Local Library'])
    expect(container.textContent).toContain('(3 books)')
    expect(newBooksMarks()).toEqual(['chosen', 'use'])
    act(() => buttonNamed('Use for new books')?.click())
    expect(sent).toEqual([{ _tag: 'SetAddTo', folder: '/More' }])
    // The mark says where new books go, with no paragraph to explain it
    expect(container.textContent).not.toContain('Books you add with the +')
  })

  it('adds the Cloud Library while Google Drive is connected', () => {
    show([BOOKS_NOT_CHOSEN], DRIVE)
    expect(headings()).toEqual([
      'Local Library',
      'Cloud Library',
      'Google Drive',
    ])
    expect(container.textContent).toContain('Connected as reader@example.com')
    expect(cloudRows()).toEqual([
      expect.stringMatching(
        /^R7E Ebook Reader folder3 books · In your Google DriveFolder for new books$/,
      ),
      expect.stringMatching(/^Imported from elsewhere in your Drive1 book · /),
    ])
    expect(container.textContent).not.toContain('Books you add with the +')
  })

  it('marks exactly one place for new books, Drive or a folder', () => {
    const more = { folder: '/More', count: 0, addTo: false }
    // Drive chosen: every folder offers to take new books instead
    show([BOOKS_NOT_CHOSEN, more], DRIVE)
    expect(newBooksMarks()).toEqual(['use', 'use', 'chosen', 'none'])
    act(() => buttonNamed('Use for new books')?.click())
    expect(sent).toEqual([{ _tag: 'SetAddTo', folder: '/Books' }])
    // A folder chosen while Drive is connected: the Drive folder offers too
    show([BOOKS, more], { ...DRIVE, addTo: false })
    expect(newBooksMarks()).toEqual(['chosen', 'use', 'use', 'none'])
    sent = []
    const [, driveButton] = Array.from(
      container.querySelectorAll('button'),
    ).filter((button) => button.textContent === 'Use for new books')
    act(() => driveButton?.click())
    expect(sent).toEqual([{ _tag: 'SetAddToDrive' }])
  })

  it('imports from Google Drive, and points to the Profile tab', () => {
    show([BOOKS], DRIVE)
    act(() => buttonNamed('Import from Google Drive')?.click())
    expect(sent).toEqual([{ _tag: 'ImportFromDrive' }])
    // Connecting and disconnecting stay in the Profile tab
    expect(buttonNamed('Disconnect on every device')).toBeUndefined()
    expect(container.textContent).toContain(
      'Connect and disconnect Google Drive in the Profile tab',
    )
  })

  it('copies new books into the folder in a build without Google Drive', () => {
    // A token from the box of the sync key, which this build cannot use
    // (`takes_books` of the app)
    show([BOOKS], {
      ...DRIVE,
      status: { ...CONNECTED, available: false },
    })
    expect(headings()).toEqual(['Local Library'])
    expect(newBooksMarks()).toEqual(['chosen'])
  })
})

describe('the Google Drive card of the Profile tab', () => {
  const showProfile = (drive: DriveShown) =>
    act(() =>
      root.render(
        <DialogMemo
          dialog={libraryTab([BOOKS_NOT_CHOSEN], drive, 'profile')}
          surface='Dialog'
          dispatch={() => undefined}
        />,
      ),
    )

  it('says where books added go, Drive or a library folder', () => {
    showProfile(DRIVE)
    expect(container.textContent).toContain(
      'and books you add are uploaded there.',
    )
    showProfile({ ...DRIVE, addTo: false })
    expect(container.textContent).toContain(
      'and books you add go to the library folder chosen for them in the Library tab.',
    )
    expect(container.textContent).not.toContain('uploaded there')
  })
})

describe('the Cloud Library as Google Drive is', () => {
  it('shows what it can before the library is first looked at', () => {
    show([BOOKS], { ...DRIVE, status: null, email: null })
    expect(headings()).toContain('Cloud Library')
    expect(container.textContent).not.toContain('Connected as')
    expect(container.textContent).toContain('Connected')
    expect(buttonNamed('Import from Google Drive')).toBeUndefined()
  })

  it('says why its last request failed, and waits while it is busy', () => {
    show([BOOKS], {
      ...DRIVE,
      status: { ...CONNECTED, error: 'Offline' },
      busy: true,
    })
    expect(container.textContent).toContain('Offline')
    expect(buttonNamed('Import from Google Drive')?.disabled).toBe(true)
  })

  it('offers no import in a build without the Picker', () => {
    show([BOOKS], { ...DRIVE, status: { ...CONNECTED, canImport: false } })
    expect(buttonNamed('Import from Google Drive')).toBeUndefined()
    expect(headings()).toContain('Cloud Library')
  })
})

describe('the counts of the Library tab', () => {
  // `systemIsDark`, for the Customize tab
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const file = (
    id: string,
    source: LibraryFile['source'],
    imported = false,
  ): LibraryFile => ({
    id,
    fileName: `${id}.epub`,
    folder: source === 'local' ? '/Books' : '',
    subfolder: '',
    modifiedAt: 0,
    source,
    cached: false,
    imported,
    size: null,
  })

  const settingsOf = (
    addToDrive: boolean,
    drive: DriveStatus,
    token: string | null = 'refresh',
  ) => {
    const shown = dialogShown(
      withLibraryTab({
        ...modelWith([], undefined, { token, at: 1 }),
        library: {
          settings: {
            folders: ['/Books', '/More'],
            addTo: '/More',
            addToDrive,
          },
          files: [],
          drive,
        },
      }),
    )
    return shown?._tag === 'Settings'
      ? [...shown.folders.map((row) => row.addTo), shown.drive.addTo]
      : null
  }

  it('choose Drive or the folder for new books, never both', () => {
    // Drive chosen and connected takes new books
    expect(settingsOf(true, CONNECTED)).toEqual([false, false, true])
    // A folder chosen while Drive is connected takes them
    expect(settingsOf(false, CONNECTED)).toEqual([false, true, false])
    // Drive disconnected, or in a build that cannot use it: the folder
    expect(settingsOf(true, CONNECTED, null)).toEqual([false, true, false])
    expect(settingsOf(true, { ...CONNECTED, available: false })).toEqual([
      false,
      true,
      false,
    ])
  })

  it('counts the books of the Drive folder apart from the ones imported', () => {
    const shown = dialogShown(
      withLibraryTab({
        ...modelWith([], undefined, { token: 'refresh', at: 1 }),
        library: {
          settings: { folders: ['/Books'], addTo: '/Books', addToDrive: true },
          files: [
            file('local', 'local'),
            file('folder-1', 'drive'),
            file('folder-2', 'drive'),
            file('picked', 'drive', true),
          ],
          drive: CONNECTED,
        },
      }),
    )
    expect(shown?._tag === 'Settings' && shown.folders).toEqual([
      { ...BOOKS_ONE, addTo: false },
    ])
    expect(shown?._tag === 'Settings' && shown.drive).toMatchObject({
      connected: true,
      count: 2,
      imported: 1,
      addTo: true,
    })
  })
})
