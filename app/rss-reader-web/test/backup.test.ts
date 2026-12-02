/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { layoutWith } from 'reader-ui/layout/layout'
import { backupText } from 'reader-ui/sync/backup'
import { EMPTY_SETTINGS_SYNC } from 'reader-ui/sync/settings'
import { type Cmd } from 'tea-cup-fp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { LAYOUT } from '../src/app'
import { type Article, type Feed, articleIdOf } from '../src/common/type/feed'
import { CURRENT_SCHEMA_VERSION, SCHEMA_KEY } from '../src/storage/schema'
import { type RssBackup, readRssBackup } from '../src/sync/backup'
import { type Library, type Model, type Msg, dialogOf } from '../src/type'
import { backupOf, libraryOf, modelWith, update } from '../src/update'
import { keyOf } from './sync-key'

// The backup file of the RSS reader: written from this device, read back
// into a cleared one, merged with or replacing what is there, and refused
// when a newer release or another app made it

beforeEach(() => {
  localStorage.setItem(SCHEMA_KEY, String(CURRENT_SCHEMA_VERSION))
})
afterEach(() => {
  localStorage.clear()
})

const FEED = 'https://a.example/feed.xml'
const OTHER = 'https://b.example/feed.xml'
const NOW = Date.UTC(2026, 11, 2)
const KEY = keyOf('acid-acorn-abacus-agent-alarm-album')
const KEY_ON: Model['sync'] = {
  _tag: 'KeyOn',
  key: KEY,
  showKey: false,
  copied: false,
  status: { _tag: 'Idle' },
  replacing: false,
  joining: false,
  leaving: { _tag: 'None' },
}

const feed = (url: string, title: string, addedAt = 1): Feed => ({
  url,
  title,
  siteUrl: null,
  addedAt,
  lastFetchedAt: 0,
  error: null,
})

const article = (feedUrl: string, n: number, read = false): Article => ({
  id: articleIdOf(feedUrl, `g${n}`),
  feedUrl,
  title: `Item ${n}`,
  link: null,
  summary: '',
  published: n * 1000,
  fetchedAt: 0,
  read,
})

const EMPTY: Library = {
  feeds: [],
  articles: [],
  readMarks: {},
  feedRemovals: {},
  folders: [],
  folderRemovals: {},
}

const withLibrary = (model: Model, library: Library): Model => ({
  ...model,
  load: { _tag: 'Ready', library },
})

const fresh: Model = withLibrary(
  {
    ...modelWith(layoutWith(null, LAYOUT)),
    settingsSync: {
      ...EMPTY_SETTINGS_SYNC,
      device: { id: 'new-id', name: 'Mac', kind: 'computer' },
    },
  },
  EMPTY,
)

const READ = articleIdOf(FEED, 'g1')

// A reader with a feed in a folder, an article read, a theme chosen and a
// locked layout
const used: Model = withLibrary(
  {
    ...fresh,
    layout: { ...layoutWith(null, LAYOUT), locked: true },
    theme: { ...fresh.theme, theme: 'cream' },
    settingsSync: {
      ...EMPTY_SETTINGS_SYNC,
      device: { id: 'old-id', name: 'Old Mac', kind: 'computer' },
      account: { theme: ['cream', NOW - 10] },
      at: NOW - 5,
    },
  },
  {
    ...EMPTY,
    feeds: [{ ...feed(FEED, 'A'), folder: { id: 'f1', at: 2 } }],
    articles: [article(FEED, 1, true), article(FEED, 2)],
    readMarks: { [READ]: { id: READ, read: true, at: NOW - 100 } },
    folders: [{ id: 'f1', name: 'News', at: 2 }],
  },
)

// The messages a command sends back, once its tasks have run
const messagesOf = async (cmd: Cmd<Msg>): Promise<Msg[]> => {
  const sent: Msg[] = []
  cmd.execute((msg) => sent.push(msg))
  await new Promise((done) => setTimeout(done, 0))
  return sent
}

// A step, and every step its command stamps for the settings or the
// backup, in order
const settle = async (model: Model, msg: Msg): Promise<Model> => {
  const [next, cmd] = update(msg, model)
  let settled = next
  for (const each of await messagesOf(cmd)) {
    if (
      each._tag === 'BackupRestoredAt' ||
      (each._tag === 'SettingsSync' && each.msg._tag !== 'Saved') ||
      each._tag === 'Theme'
    ) {
      settled = await settle(settled, each)
    }
  }
  return settled
}

// A file read on a device, then taken with Merge or Replace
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

const fileOf = (model: Model): string =>
  backupText(backupOf(model, libraryOf(model), NOW))

describe('the backup file of the RSS reader', () => {
  it('brings the feeds, read marks, folders and settings back to a cleared device', async () => {
    const restored = await imported(fresh, fileOf(used), true)
    const library = libraryOf(restored)
    expect(library.feeds).toMatchObject([
      { url: FEED, title: 'A', folder: { id: 'f1', at: 2 } },
    ])
    expect(library.folders).toEqual([{ id: 'f1', name: 'News', at: 2 }])
    expect(library.readMarks[READ]).toMatchObject({ read: true })
    expect(restored.theme.theme).toBe('cream')
    // The layout of the device the file was made on
    expect(restored.layout.locked).toBe(true)
    expect(restored.settingsSync.device?.id).toBe('new-id')
    expect(dialogOf(restored)).toBeNull()
  })

  it('merges with the feeds here, the later read mark winning', async () => {
    const here = withLibrary(fresh, {
      ...EMPTY,
      feeds: [feed(OTHER, 'B')],
      readMarks: { [READ]: { id: READ, read: false, at: NOW - 50 } },
    })
    const mergedModel = await imported(here, fileOf(used), false)
    expect(mergedModel.toast.toast?.text).toBe(
      'Backup imported: merged with what was here',
    )
    expect(mergedModel.notice).toBeNull()
    const merged = libraryOf(mergedModel)
    expect(merged.feeds.map((each) => each.url).sort()).toEqual([FEED, OTHER])
    // Marked not read here after the file marked it read
    expect(merged.readMarks[READ]).toMatchObject({ read: false })
  })

  it('replaces the feeds here with the file alone', async () => {
    const here = withLibrary(fresh, {
      ...EMPTY,
      feeds: [feed(OTHER, 'B')],
      articles: [article(OTHER, 3)],
    })
    const replacedModel = await imported(here, fileOf(used), true)
    expect(replacedModel.toast.toast?.text).toBe(
      'Backup imported: it replaced what was here',
    )
    const replaced = libraryOf(replacedModel)
    expect(replaced.feeds.map((each) => each.url)).toEqual([FEED])
    expect(replaced.articles).toEqual([])
  })

  it('keeps the layout here on a merge when it changed later', async () => {
    const here = {
      ...fresh,
      settingsSync: { ...fresh.settingsSync, at: NOW },
    }
    const merged = await imported(here, fileOf(used), false)
    expect(merged.layout.locked).toBe(false)
  })

  it('says a backup was exported only once it was saved', () => {
    expect(
      update({ _tag: 'BackupExported', saved: true }, fresh)[0].toast.toast
        ?.text,
    ).toBe('Backup exported')
    // The share sheet closed with no choice
    expect(
      update({ _tag: 'BackupExported', saved: false }, fresh)[0].toast.toast,
    ).toBeNull()
  })

  it('never holds the sync key, nor another device of the key', () => {
    const synced: Model = {
      ...used,
      sync: KEY_ON,
      settingsSync: {
        ...used.settingsSync,
        devices: {
          phone: {
            name: 'iPhone',
            kind: 'phone',
            at: 1,
            layout: null,
            own: {},
          },
        },
      },
    }
    const text = fileOf(synced)
    expect(text).not.toContain('acid')
    expect(text).not.toContain('iPhone')
    expect(JSON.parse(text)).toMatchObject({
      backup: 'rss-reader',
      format: 2,
      device: { name: 'Old Mac' },
    })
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

  it('keeps only the feeds of an http or https address', () => {
    const file = JSON.parse(fileOf(used)) as {
      snapshot: { feeds: Record<string, unknown> }
    }
    const entry = file.snapshot.feeds[FEED]
    file.snapshot.feeds['data:text/xml,<rss/>'] = entry
    file.snapshot.feeds['relative/feed.xml'] = entry
    const read = readRssBackup(JSON.stringify(file))
    expect(
      read._tag === 'Read' && Object.keys(read.backup.snapshot.feeds),
    ).toEqual([FEED])
  })

  it('refuses a file larger than a backup', async () => {
    const [, cmd] = update(
      {
        _tag: 'ImportBackup',
        file: {
          size: 21 * 1024 * 1024,
          text: () => Promise.resolve('{}'),
        } as Blob,
      },
      fresh,
    )
    expect(await messagesOf(cmd)).toEqual([
      { _tag: 'Failed', error: 'This file is too large to be a backup' },
    ])
  })

  it('says why a restore waits for the feeds to be read', async () => {
    const loading = { ...fresh, load: { _tag: 'Loading' as const } }
    const asked = await settle(loading, {
      _tag: 'BackupRead',
      text: fileOf(used),
    })
    const restored = await settle(asked, {
      _tag: 'RestoreBackup',
      replace: false,
    })
    expect(restored.notice).toBe('Your feeds are not read yet')
  })

  it('refuses a file of a newer release or of another app', () => {
    const file = JSON.parse(fileOf(used)) as Record<string, unknown>
    const snapshot = file.snapshot as Record<string, unknown>
    const read = (changed: Record<string, unknown>) =>
      readRssBackup(JSON.stringify({ ...file, ...changed }))._tag
    expect(read({})).toBe('Read')
    expect(read({ format: 3 })).toBe('Newer')
    expect(read({ snapshot: { ...snapshot, v: 99 } })).toBe('Newer')
    expect(read({ backup: 'ebook-reader' })).toBe('OtherApp')
    expect(read({ format: 0 })).toBe('Broken')
    expect(read({ format: '1' })).toBe('Broken')
    expect(read({ local: null })).toBe('Broken')
    expect(readRssBackup('not json')._tag).toBe('Broken')
    expect(readRssBackup('{"v":4}')._tag).toBe('Broken')
  })

  it('reads a snapshot of an older format through its steps', () => {
    const file = JSON.parse(fileOf(used)) as Record<string, unknown>
    const old = {
      ...file,
      snapshot: {
        v: 1,
        feeds: {
          [FEED]: { title: 'A', siteUrl: null, addedAt: 1, removedAt: null },
        },
        read: {},
      },
    }
    const read = readRssBackup(JSON.stringify(old))
    expect(read._tag).toBe('Read')
    const backup = (read as { backup: RssBackup }).backup
    expect(backup.snapshot.feeds[FEED]).toMatchObject({ folder: null })
  })

  it('tells why a file is refused', async () => {
    const refused = await settle(fresh, { _tag: 'BackupRead', text: '{}' })
    expect(refused.notice).toBe('This file is not a backup this app can read')
    expect(dialogOf(refused)).toBeNull()
  })
})
