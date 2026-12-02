/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { phonePanelOf } from 'reader-ui/layout/layout'
import { DEFAULT_PROFILE } from 'reader-ui/profile/profile'
import { DEFAULT_THEME } from 'reader-ui/theme/theme'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type * as App from '../src/renderer/app'
import { LAYOUT } from '../src/renderer/app'
import {
  DialogMemo,
  type DialogShown,
  type DriveShown,
  type FolderRow,
  dialogShown,
} from '../src/renderer/dialog'
import { tocPanelProps } from '../src/renderer/panel/toc'
import { type Msg, dialogOf } from '../src/renderer/type'
import { modelWith, showPlace, update } from '../src/renderer/update'
import { decodeAppUrl } from '../src/renderer/url'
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
  web: { count: 0, dead: 0, browser: null },
  devices: null,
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
    // The Cloud Library shows the books of the web, and points to a
    // computer of the key for Drive
    expect(container.textContent).toContain('Cloud Library')
    expect(container.textContent).toContain(
      'Google Drive comes with your sync key, from a computer',
    )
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
          browser: null,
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
    // The notice tells more: no toast over it
    expect(moved.toast.toast).toBeNull()
  })
})

describe('a large book of Google Drive on the iPhone', () => {
  // The library with two books of Drive not read here: one over the limit
  // of a phone, one under it
  const listed = () => {
    const asked = update({ _tag: 'Rescan' }, modelWith())[0]
    const file = (id: string, size: number) => ({
      id,
      fileName: `${id.slice('drive:'.length)}.epub`,
      folder: '',
      subfolder: '',
      modifiedAt: 0,
      source: 'drive' as const,
      cached: false,
      imported: false,
      size,
    })
    return update(
      {
        _tag: 'Scanned',
        state: {
          settings: {
            folders: ['/Documents'],
            addTo: '/Documents',
            addToDrive: true,
          },
          files: [
            file('drive:Return of Kings 2018', 329_000_000),
            file('drive:Small', 2_000_000),
          ],
          browser: null,
          drive: ON_PHONE_STATUS,
        },
        seq: asked.scanSeq,
      },
      asked,
    )[0]
  }

  it('asks before downloading it, with its size', () => {
    const id = 'drive:Return of Kings 2018'
    const asking = update({ _tag: 'OpenBook', id }, listed())[0]
    expect(dialogOf(asking)).toEqual({ _tag: 'BigDownload', id, at: null })
    expect(asking.downloads).toEqual({})
    expect(asking.opening).toEqual({ _tag: 'None' })
    const shown = dialogShown(asking)
    expect(shown).toMatchObject({
      title: 'Return of Kings 2018',
      size: 329_000_000,
    })
    show(shown as DialogShown)
    expect(container.textContent).toContain('Return of Kings 2018 is 329 MB')
    buttonNamed('Download')?.click()
    expect(sent).toEqual([{ _tag: 'DownloadBook', id, at: null }])
    // Said yes: it downloads, without asking again
    const yes = update(sent[0] as Msg, asking)[0]
    expect(dialogOf(yes)).toBeNull()
    expect(yes.downloads[id]).toEqual({
      _tag: 'Downloading',
      received: 0,
      total: 329_000_000,
    })
  })

  it('asks for a large book the URL named on start once found, then leaves it to the user', () => {
    const id = 'drive:Return of Kings 2018'
    const [wanted] = showPlace(
      modelWith(),
      decodeAppUrl(`?book=${encodeURIComponent(id)}&chapter=1`),
    )
    expect(wanted.opening._tag).toBe('Wanted')
    const library = listed().library
    if (library === null) {
      throw new Error('no library')
    }
    const scan = (model: typeof wanted) => {
      const asked = update({ _tag: 'Rescan' }, model)[0]
      return update(
        { _tag: 'Scanned', state: library, seq: asked.scanSeq },
        asked,
      )[0]
    }
    const found = scan(wanted)
    expect(dialogOf(found)).toEqual({
      _tag: 'BigDownload',
      id,
      at: { chapter: 1, target: { _tag: 'Top' } },
    })
    // The library shows behind the question, and a later scan, once the
    // user said Not now, asks nothing more
    expect(found.opening).toEqual({ _tag: 'None' })
    const notNow = update({ _tag: 'CloseDialog' }, found)[0]
    expect(dialogOf(scan(notNow))).toBeNull()
  })

  it('asks nothing more for a book tapped again while it downloads', () => {
    const id = 'drive:Return of Kings 2018'
    const asking = update({ _tag: 'OpenBook', id }, listed())[0]
    const downloading = update(
      { _tag: 'DownloadBook', id, at: null },
      asking,
    )[0]
    const again = update({ _tag: 'OpenBook', id }, downloading)[0]
    expect(dialogOf(again)).toBeNull()
    expect(again.opening).toEqual({ _tag: 'Opening', id, at: null })
    expect(again.downloads[id]?._tag).toBe('Downloading')
  })

  it('keeps the book open behind the question, and gives up one being opened', () => {
    const id = 'drive:Return of Kings 2018'
    // Small, so it downloads at once and is being opened
    const opening = update({ _tag: 'OpenBook', id: 'drive:Small' }, listed())[0]
    const asked = update({ _tag: 'OpenBook', id }, opening)[0]
    expect(dialogOf(asked)?._tag).toBe('BigDownload')
    expect(asked.opening).toEqual({ _tag: 'None' })
    // Downloaded and open, then the large one is asked about
    const open = update(
      {
        _tag: 'BookOpened',
        id: 'drive:Small',
        epub: {
          title: 'Small',
          author: null,
          chapters: ['c0.xhtml'],
          toc: [],
          names: ['c0.xhtml'],
          mediaTypes: {},
        },
      },
      update({ _tag: 'Downloaded', id: 'drive:Small' }, opening)[0],
    )[0]
    expect(open.opening._tag).toBe('Open')
    const behind = update({ _tag: 'OpenBook', id }, open)[0]
    expect(dialogOf(behind)?._tag).toBe('BigDownload')
    expect(behind.opening).toBe(open.opening)
  })

  it('asks first again when Retry of a chapter would download a large book', () => {
    const id = 'drive:Return of Kings 2018'
    const asking = update({ _tag: 'OpenBook', id }, listed())[0]
    const downloading = update(
      { _tag: 'DownloadBook', id, at: null },
      asking,
    )[0]
    const open = update(
      {
        _tag: 'BookOpened',
        id,
        epub: {
          title: 'Return of Kings',
          author: null,
          chapters: ['c0.xhtml'],
          toc: [],
          names: ['c0.xhtml'],
          mediaTypes: {},
        },
      },
      update({ _tag: 'Downloaded', id }, downloading)[0],
    )[0]
    // Its copy gone, as a scan tells
    const library = open.library
    if (library === null) {
      throw new Error('no library')
    }
    const asked = update({ _tag: 'Rescan' }, open)[0]
    const gone = update(
      {
        _tag: 'Scanned',
        state: {
          ...library,
          files: library.files.map((file) => ({ ...file, cached: false })),
        },
        seq: asked.scanSeq,
      },
      asked,
    )[0]
    const failed = update(
      { _tag: 'ChapterFailed', id, chapter: 0, error: 'not downloaded yet' },
      gone,
    )[0]
    const retried = update({ _tag: 'RetryChapter' }, failed)[0]
    expect(dialogOf(retried)).toEqual({
      _tag: 'BigDownload',
      id,
      at: { chapter: 0, target: { _tag: 'Progress', progress: 0 } },
    })
  })

  it('slides the contents in only once the download is asked for, showing it', () => {
    const id = 'drive:Return of Kings 2018'
    const phone = update(
      {
        _tag: 'Layout',
        msg: {
          _tag: 'ScreenChanged',
          screen: { phone: true, reducedMotion: false },
        },
      },
      listed(),
    )[0]
    // The question as a sheet over the library: nothing slid in behind it
    const asking = update({ _tag: 'OpenBook', id }, phone)[0]
    expect(dialogOf(asking)?._tag).toBe('BigDownload')
    expect(phonePanelOf(asking.layout, LAYOUT)).toBe('books')
    // Not now leaves the library as it was
    const notNow = update({ _tag: 'CloseDialog' }, asking)[0]
    expect(phonePanelOf(notNow.layout, LAYOUT)).toBe('books')
    // Download: the contents slide in, with the download in them
    const yes = update({ _tag: 'DownloadBook', id, at: null }, asking)[0]
    expect(phonePanelOf(yes.layout, LAYOUT)).toBe('toc')
    const toc = tocPanelProps(yes, { draggable: false }, () => undefined)
    expect(toc.download).toMatchObject({
      id,
      title: 'Return of Kings 2018',
      download: { _tag: 'Downloading', received: 0, total: 329_000_000 },
    })
    // A small book downloads at once, its contents sliding in
    const small = update({ _tag: 'OpenBook', id: 'drive:Small' }, phone)[0]
    expect(phonePanelOf(small.layout, LAYOUT)).toBe('toc')
    expect(
      tocPanelProps(small, { draggable: false }, () => undefined).download?.id,
    ).toBe('drive:Small')
    // A cancel goes back to the library
    const cancelled = update(
      {
        _tag: 'DownloadStopped',
        id: 'drive:Small',
        error: 'The download was cancelled',
      },
      small,
    )[0]
    expect(phonePanelOf(cancelled.layout, LAYOUT)).toBe('books')
  })

  it('slides the contents in again for Retry on the row of a failed download', () => {
    const phone = update(
      {
        _tag: 'Layout',
        msg: {
          _tag: 'ScreenChanged',
          screen: { phone: true, reducedMotion: false },
        },
      },
      listed(),
    )[0]
    const small = update({ _tag: 'OpenBook', id: 'drive:Small' }, phone)[0]
    const failed = update(
      { _tag: 'DownloadStopped', id: 'drive:Small', error: 'Lost' },
      small,
    )[0]
    // Back to the library, where its row offers Retry
    const back = update(
      { _tag: 'Layout', msg: { _tag: 'PhoneBack' } },
      failed,
    )[0]
    expect(phonePanelOf(back.layout, LAYOUT)).toBe('books')
    expect(back.downloads['drive:Small']?._tag).toBe('Failed')
    const retried = update(
      { _tag: 'RetryDownload', id: 'drive:Small' },
      back,
    )[0]
    expect(retried.opening._tag).toBe('Opening')
    expect(phonePanelOf(retried.layout, LAYOUT)).toBe('toc')

    // Opened at a place (a chapter of a book whose copy is gone), Retry of
    // its failed download slides its reader in
    const atPlace = update(
      {
        _tag: 'DownloadStopped',
        id: 'drive:Small',
        error: 'Lost',
      },
      update(
        {
          _tag: 'DownloadBook',
          id: 'drive:Small',
          at: { chapter: 1, target: { _tag: 'Top' } },
        },
        retried,
      )[0],
    )[0]
    expect(
      phonePanelOf(
        update({ _tag: 'RetryDownload', id: 'drive:Small' }, atPlace)[0].layout,
        LAYOUT,
      ),
    ).toBe('content')
  })

  it('downloads a small book at once', () => {
    const opened = update({ _tag: 'OpenBook', id: 'drive:Small' }, listed())[0]
    expect(dialogOf(opened)).toBeNull()
    expect(opened.downloads['drive:Small']?._tag).toBe('Downloading')
  })
})
