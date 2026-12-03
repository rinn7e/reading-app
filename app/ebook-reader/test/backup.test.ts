/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { layoutWith } from 'reader-ui/layout/layout'
import { backupText } from 'reader-ui/sync/backup'
import { EMPTY_SETTINGS_SYNC } from 'reader-ui/sync/settings'
import { type SyncModel, readKey } from 'reader-ui/sync/sync'
import { type Cmd } from 'tea-cup-fp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LAYOUT } from '../src/renderer/app'
import { type Book } from '../src/renderer/library'
import {
  CURRENT_SCHEMA_VERSION,
  STORAGE_PREFIX,
} from '../src/renderer/storage/schema'
import { backupSummary, readEbookBackup } from '../src/renderer/sync/backup'
import { type Model, type Msg, dialogOf } from '../src/renderer/type'
import { backupOf, modelWith, update } from '../src/renderer/update'
import { type BooksApi, type LibraryState } from '../src/shared/api'

// The backup file of the ebook reader: written from this device with
// Google Drive connected (its token never in the file), read back into a
// cleared device, merged with or replacing the books there, and refused
// when a newer release or another app made it

const LIBRARY: LibraryState = {
  settings: {
    folders: ['/Users/reader/Books', '/Users/reader/Novels'],
    addTo: '/Users/reader/Novels',
    addToDrive: false,
  },
  files: [],
  browser: null,
  drive: { available: true, connected: true, canImport: false, error: null },
}

// The app, which takes the library folders of the file picked itself
const restoreLibrary = vi.fn((_replace: boolean) => Promise.resolve(LIBRARY))

beforeEach(() => {
  localStorage.setItem(
    `${STORAGE_PREFIX}schema`,
    String(CURRENT_SCHEMA_VERSION),
  )
  restoreLibrary.mockClear()
  window.books = { restoreLibrary } as Partial<BooksApi> as BooksApi
})
afterEach(() => {
  localStorage.clear()
})

const NOW = Date.UTC(2026, 11, 2)

const KEY = readKey('acid acorn abacus agent alarm album')
if (typeof KEY !== 'string') {
  throw new Error('not a key')
}
const KEY_ON: SyncModel = {
  _tag: 'KeyOn',
  key: KEY,
  showKey: false,
  copied: false,
  status: { _tag: 'Idle' },
  replacing: false,
  joining: false,
  leaving: { _tag: 'None' },
}
const TOKEN = 'refresh-token-of-drive'
const LOCAL = 'a1b2c3d4e5f6a7b8'
const DRIVE = 'drive:file-1'

const book = (
  id: string,
  chapter: number,
  at: number,
  read: number[],
): Book => ({
  id,
  title: `Book ${id}`,
  author: null,
  addedAt: 1,
  chapters: [0, 1, 2, 3],
  position: { chapter, progress: 0.5, at },
  read,
  marks: Object.fromEntries(read.map((each) => [each, at])),
  // How far its contents were scrolled, when the book was last read
  contentsScroll: { progress: chapter / 10, at },
  bookmarks: { kept: {}, removed: {} },
})

// A reader with a book of a library folder and one of Drive, Drive
// connected, a theme chosen, the contents of the books alone and a locked
// layout
const used: Model = {
  ...modelWith(
    [book(LOCAL, 2, NOW - 100, [0, 1]), book(DRIVE, 1, NOW - 100, [0])],
    undefined,
    { token: TOKEN, at: 5, email: 'reader@example.com' },
  ),
  library: LIBRARY,
  layout: { ...layoutWith(null, LAYOUT), locked: true },
  theme: { ...modelWith().theme, theme: 'cream', addMissingChapters: false },
  settingsSync: {
    ...EMPTY_SETTINGS_SYNC,
    device: { id: 'old-id', name: 'Old Mac', kind: 'computer' },
    account: {
      theme: ['cream', NOW - 10],
      addMissingChapters: [false, NOW - 10],
    },
    at: NOW - 5,
  },
}

const fresh: Model = {
  ...modelWith(),
  settingsSync: {
    ...EMPTY_SETTINGS_SYNC,
    device: { id: 'new', name: 'Mac', kind: 'computer' },
  },
}

const messagesOf = async (cmd: Cmd<Msg>): Promise<Msg[]> => {
  const sent: Msg[] = []
  cmd.execute((msg) => sent.push(msg))
  await new Promise((done) => setTimeout(done, 0))
  return sent
}

// A step, and every step its command stamps for the settings, in order
const settle = async (model: Model, msg: Msg): Promise<Model> => {
  const [next, cmd] = update(msg, model)
  let settled = next
  for (const each of await messagesOf(cmd)) {
    if (each._tag === 'SettingsSync' && each.msg._tag !== 'Saved') {
      settled = await settle(settled, each)
    }
  }
  return settled
}

const imported = async (
  model: Model,
  text: string,
  replace: boolean,
): Promise<Model> => {
  const asked = await settle(model, { _tag: 'BackupRead', text })
  expect(dialogOf(asked)?._tag).toBe('ImportBackup')
  const confirmed = replace
    ? await settle(asked, { _tag: 'ReplaceBackupAsked' })
    : asked
  return settle(confirmed, { _tag: 'RestoreBackup', replace })
}

const fileOf = (model: Model): string => backupText(backupOf(model, NOW))

const placeOf = (model: Model, id: string) =>
  model.books.find((each) => each.id === id)

describe('the bookmarks in the backup file', () => {
  const mark = {
    chapter: 1,
    progress: 0.3,
    words: 'It was a dark night',
    name: 'The night',
    at: NOW - 20,
  }
  const marked: Model = {
    ...used,
    books: used.books.map((each) => ({
      ...each,
      bookmarks: { kept: { [`m-${each.id}`]: mark }, removed: {} },
    })),
  }

  it('come back to a cleared device, of every book', async () => {
    const restored = await imported(fresh, fileOf(marked), true)
    expect(placeOf(restored, LOCAL)?.bookmarks.kept).toEqual({
      [`m-${LOCAL}`]: mark,
    })
    expect(placeOf(restored, DRIVE)?.bookmarks.kept).toEqual({
      [`m-${DRIVE}`]: mark,
    })
    expect(backupSummary(backupOf(marked, NOW))).toContain('2 bookmarks')
  })

  it('merge with the ones here, a removal here kept', async () => {
    const here: Model = {
      ...fresh,
      books: [
        {
          ...book(LOCAL, 3, NOW - 50, []),
          bookmarks: {
            kept: { own: { ...mark, at: NOW - 10 } },
            removed: { [`m-${LOCAL}`]: NOW - 5 },
          },
        },
      ],
    }
    const merged = await imported(here, fileOf(marked), false)
    expect(Object.keys(placeOf(merged, LOCAL)?.bookmarks.kept ?? {})).toEqual([
      'own',
    ])
  })
})

describe('the backup file of the ebook reader', () => {
  it('brings the places, chapters read, settings and library back to a cleared device', async () => {
    const restored = await imported(fresh, fileOf(used), true)
    expect(placeOf(restored, LOCAL)).toMatchObject({
      position: { chapter: 2, progress: 0.5 },
      read: [0, 1],
    })
    expect(placeOf(restored, DRIVE)).toMatchObject({ read: [0] })
    expect(placeOf(restored, LOCAL)?.contentsScroll).toEqual({
      progress: 0.2,
      at: NOW - 100,
    })
    expect(restored.theme.theme).toBe('cream')
    expect(restored.theme.addMissingChapters).toBe(false)
    expect(restored.layout.locked).toBe(true)
    // The library folders, taken by the app from the file picked
    expect(restoreLibrary).toHaveBeenCalledWith(true)
    // Drive is not connected by a file
    expect(restored.drive.token).toBeNull()
  })

  it('never holds the token of Drive, nor the sync key', () => {
    const text = fileOf({
      ...used,
      sync: KEY_ON,
    })
    expect(text).not.toContain(TOKEN)
    expect(text).not.toContain('reader@example.com')
    expect(text).not.toContain('acid')
    expect(JSON.parse(text)).toMatchObject({
      backup: 'ebook-reader',
      format: 2,
      snapshot: { drive: { token: null } },
      local: { library: LIBRARY.settings },
    })
  })

  it('merges with the books here, the later place winning', async () => {
    const here: Model = {
      ...fresh,
      books: [book(LOCAL, 3, NOW - 50, [0, 1, 2]), book('other', 1, 1, [])],
    }
    const merged = await imported(here, fileOf(used), false)
    expect(placeOf(merged, LOCAL)).toMatchObject({
      position: { chapter: 3 },
      read: [0, 1, 2],
      // Scrolled here after the file was made
      contentsScroll: { progress: 0.3 },
    })
    // Scrolled in the file only
    expect(placeOf(merged, DRIVE)?.contentsScroll.progress).toBe(0.1)
    expect(placeOf(merged, DRIVE)).toBeDefined()
    expect(placeOf(merged, 'other')).toBeDefined()
    expect(restoreLibrary).toHaveBeenCalledWith(false)
  })

  it('starts a book only here again with Replace, and keeps Drive connected', async () => {
    const connected = { token: 'here', at: 9, email: null }
    const here: Model = {
      ...fresh,
      drive: connected,
      books: [book('other', 3, NOW, [0, 1])],
    }
    const replaced = await imported(here, fileOf(used), true)
    expect(placeOf(replaced, 'other')).toMatchObject({
      position: { chapter: 0, progress: 0 },
      read: [],
      contentsScroll: { progress: 0, at: 0 },
    })
    expect(replaced.drive).toEqual(connected)
  })

  it('refuses a file of a newer release or of another app', () => {
    const file = JSON.parse(fileOf(used)) as Record<string, unknown>
    const snapshot = file.snapshot as Record<string, unknown>
    const read = (changed: Record<string, unknown>) =>
      readEbookBackup(JSON.stringify({ ...file, ...changed }))._tag
    expect(read({})).toBe('Read')
    expect(read({ format: 3 })).toBe('Newer')
    expect(read({ snapshot: { ...snapshot, v: 99 } })).toBe('Newer')
    expect(read({ backup: 'rss-reader' })).toBe('OtherApp')
  })

  it('takes the profile of the file only with a sync account', async () => {
    const profile = (name: string, changedAt: number) => ({
      name,
      seed: 7,
      changedAt,
    })
    const file = (changedAt: number | null) =>
      fileOf({
        ...used,
        sync: KEY_ON,
        profile: changedAt === null ? null : profile('File', changedAt),
      })
    const synced = (changedAt: number): Model => ({
      ...fresh,
      sync: KEY_ON,
      profile: profile('Here', changedAt),
    })
    const nameAfter = async (here: Model, text: string, replace: boolean) =>
      (await imported(here, text, replace)).profile?.name ?? null
    // Merge: the profile chosen later
    expect(await nameAfter(synced(10), file(20), false)).toBe('File')
    expect(await nameAfter(synced(30), file(20), false)).toBe('Here')
    // Replace: the one of the file, or the one here when it has none
    expect(await nameAfter(synced(30), file(20), true)).toBe('File')
    expect(await nameAfter(synced(30), file(null), true)).toBe('Here')
    // No account, no profile
    expect(await nameAfter(fresh, file(20), true)).toBeNull()
  })

  it('does nothing when no file was picked', async () => {
    expect(await settle(fresh, { _tag: 'BackupRead', text: null })).toBe(fresh)
  })
})
