/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { DEFAULT_PROFILE } from 'reader-ui/profile/profile'
import { DEFAULT_THEME } from 'reader-ui/theme/theme'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type * as App from '../src/renderer/app'
import {
  DialogMemo,
  type DialogShown,
  type DriveShown,
  type FolderRow,
} from '../src/renderer/dialog'
import { type Msg } from '../src/renderer/type'
import { modelWith, update } from '../src/renderer/update'
import { type DriveStatus } from '../src/shared/api'

// The settings as an iPhone shows them: Google Drive comes with the sync
// key, connected and imported into on a computer
vi.mock('../src/renderer/app', async (importOriginal) => ({
  ...(await importOriginal<typeof App>()),
  ON_PHONE: true,
}))

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

// What the app of a phone answers: a client to use the token with, and no
// Picker, which needs a loopback address
const ON_PHONE_STATUS: DriveStatus = {
  available: true,
  connected: true,
  canImport: false,
  error: null,
}

const DRIVE: DriveShown = {
  status: ON_PHONE_STATUS,
  connected: true,
  email: 'reader@example.com',
  count: 3,
  imported: 1,
  addTo: true,
  keyOn: true,
  busy: false,
}

const NO_DRIVE: DriveShown = {
  ...DRIVE,
  status: { ...ON_PHONE_STATUS, connected: false },
  connected: false,
  email: null,
  count: 0,
  imported: 0,
  addTo: false,
}

const DOCUMENTS: FolderRow = { folder: '/Documents', count: 2, addTo: false }

const settings = (
  tab: 'library' | 'profile',
  drive: DriveShown,
  folders: FolderRow[] = [DOCUMENTS],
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
})

let root: Root
let container: HTMLElement
let sent: Msg[]

const show = (dialog: DialogShown) =>
  act(() =>
    root.render(
      <DialogMemo
        dialog={dialog}
        surface='Dialog'
        dispatch={(msg) => {
          sent.push(msg)
        }}
      />,
    ),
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

describe('Google Drive on the iPhone', () => {
  it('shows the account the sync key brings, with no Connect or Import', () => {
    show(settings('profile', DRIVE))
    const text = container.textContent
    expect(text).toContain('Connected as reader@example.com')
    expect(text).toContain('use a computer of your sync key')
    expect(buttonNamed('Connect Google Drive')).toBeUndefined()
    expect(buttonNamed('Import from Google Drive')).toBeUndefined()
    expect(buttonNamed('Disconnect on every device')).toBeDefined()
  })

  it('says to connect on a computer and join its sync key', () => {
    show(settings('profile', NO_DRIVE))
    expect(container.textContent).toContain(
      'connect Google Drive in the app on a computer, then join its sync key here',
    )
    expect(buttonNamed('Connect Google Drive')).toBeUndefined()
  })

  it('chooses between the Files app and Drive for new books', () => {
    show(settings('library', DRIVE))
    expect(container.textContent).toContain('Cloud Library')
    expect(container.textContent).toContain('Disconnect it in the Profile tab')
    expect(buttonNamed('Import from Google Drive')).toBeUndefined()
    buttonNamed('Use for new books')?.click()
    expect(sent).toEqual([{ _tag: 'SetAddTo', folder: '/Documents' }])
  })

  it('offers no choice while Drive is not connected', () => {
    show(settings('library', NO_DRIVE))
    expect(container.textContent).not.toContain('Cloud Library')
    expect(buttonNamed('Use for new books')).toBeUndefined()
  })
})

describe('a book of the iPhone moved to Google Drive', () => {
  it('says its file here is deleted, as a phone has no Trash', () => {
    show({
      _tag: 'MoveToDrive',
      id: 'a',
      title: 'A Book',
      inAppleBooks: false,
    })
    const text = container.textContent
    expect(text).toContain('Its file on this iPhone is then deleted')
    expect(text).not.toContain('Trash')
  })

  it('says so when its file could not be deleted', () => {
    const [moved] = update(
      {
        _tag: 'MovedToDrive',
        state: {
          settings: {
            folders: ['/Documents'],
            addTo: '/Documents',
            addToDrive: true,
          },
          files: [],
          drive: ON_PHONE_STATUS,
        },
        from: 'a',
        to: 'drive:new',
        trashError: 'denied',
        seq: 0,
      },
      modelWith([]),
    )
    expect(moved.notice).toBe(
      'The book is in Google Drive, but its file on this iPhone could not be deleted (denied)',
    )
  })
})
