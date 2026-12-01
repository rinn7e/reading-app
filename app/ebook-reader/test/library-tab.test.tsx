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
import { type Msg } from '../src/renderer/type'
import { modelWith } from '../src/renderer/update'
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
  keyOn: true,
  busy: false,
}

const BOOKS = { folder: '/Books', count: 2, addTo: true }
const BOOKS_ONE = { ...BOOKS, count: 1 }

const libraryTab = (
  folders: FolderRow[],
  drive: DriveShown = NO_DRIVE,
): DialogShown => ({
  _tag: 'Settings',
  tab: 'library',
  profile: DEFAULT_PROFILE,
  sync: { _tag: 'Off', joinKey: '', joinError: null, confirmReplace: false },
  theme: DEFAULT_THEME,
  workerVersion: { _tag: 'Loading' },
  systemDark: false,
  folders,
  drive,
})

let root: Root
let container: HTMLElement
let sent: Msg[]

const show = (folders: FolderRow[], drive?: DriveShown) =>
  act(() =>
    root.render(
      <DialogMemo
        dialog={libraryTab(folders, drive)}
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
    expect(container.textContent).toContain('New books go here')
    expect(container.textContent).toContain(
      'Books you add with the + or drop on the window are copied into the folder for new books.',
    )
  })

  it('adds the Cloud Library while Google Drive is connected', () => {
    show([BOOKS], DRIVE)
    expect(headings()).toEqual([
      'Local Library',
      'Cloud Library',
      'Google Drive',
    ])
    const text = container.textContent
    expect(text).toContain('Connected as reader@example.com')
    expect(cloudRows()).toEqual([
      expect.stringMatching(/^R7E Ebook Reader folder.*3 books$/),
      expect.stringMatching(/^Imported from elsewhere in your Drive.*1 book$/),
    ])
    expect(text).toContain(
      'Books you add with the + or drop on the window go to Google Drive',
    )
    expect(text).toContain('Folder for new books')
    expect(text).not.toContain('New books go here')
    expect(text).not.toContain('are copied into the folder for new books')
  })

  it('lets another folder take new books while Drive is connected', () => {
    show([BOOKS, { folder: '/More', count: 0, addTo: false }], DRIVE)
    act(() => buttonNamed('Use for new books')?.click())
    expect(sent).toEqual([{ _tag: 'SetAddTo', folder: '/More' }])
    expect(buttonNamed('Put new books here')).toBeUndefined()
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
    expect(container.textContent).toContain(
      'are copied into the folder for new books',
    )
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
  })

  it('counts the books of the Drive folder apart from the ones imported', () => {
    const shown = dialogShown({
      ...modelWith([], undefined, { token: 'refresh', at: 1 }),
      library: {
        settings: { folders: ['/Books'], addTo: '/Books' },
        files: [
          file('local', 'local'),
          file('folder-1', 'drive'),
          file('folder-2', 'drive'),
          file('picked', 'drive', true),
        ],
        drive: CONNECTED,
      },
      dialog: { _tag: 'Settings', tab: 'library' },
    })
    expect(shown?._tag === 'Settings' && shown.folders).toEqual([BOOKS_ONE])
    expect(shown?._tag === 'Settings' && shown.drive).toMatchObject({
      connected: true,
      count: 2,
      imported: 1,
    })
  })
})
