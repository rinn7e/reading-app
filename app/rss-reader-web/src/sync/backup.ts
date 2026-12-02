/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as t from 'io-ts'
import {
  type Backup,
  type BackupFormat,
  type BackupRead,
  readBackup,
} from 'reader-ui/sync/backup'
import { type BackupTexts } from 'reader-ui/sync/backup-view'

import { safeUrl } from '../common/feed/parse'
import {
  SNAPSHOT_STEPS,
  SNAPSHOT_VERSION,
  type Snapshot,
  SnapshotCodec,
  isFollowed,
} from './snapshot'

// The backup file of the RSS reader (`reader-ui/sync/backup`): the
// snapshot of its box (the feeds followed and removed, the folders, the
// read marks, the profile, the account settings and the reading settings
// of the kind of this device) and the settings of
// this device. The reader keeps nothing else on one device alone, so its
// `local` is empty. The OPML export stays apart, to move feeds to and
// from other readers

export const BACKUP_APP = 'rss-reader'

const LocalCodec = t.type({})
export type BackupLocal = t.TypeOf<typeof LocalCodec>

export type RssBackup = Backup<Snapshot, BackupLocal>

export const BACKUP: BackupFormat<Snapshot, BackupLocal> = {
  app: BACKUP_APP,
  snapshot: {
    codec: SnapshotCodec,
    version: SNAPSHOT_VERSION,
    steps: SNAPSHOT_STEPS,
  },
  local: LocalCodec,
}

// A file read, with only the feeds of an http or https address, as an OPML
// import keeps them: a file is less trusted than the box of a sync key
export const readRssBackup = (
  text: string,
): BackupRead<Snapshot, BackupLocal> => {
  const read = readBackup(BACKUP, text)
  return read._tag !== 'Read'
    ? read
    : {
        ...read,
        backup: {
          ...read.backup,
          snapshot: {
            ...read.backup.snapshot,
            feeds: Object.fromEntries(
              Object.entries(read.backup.snapshot.feeds).filter(
                ([url]) => safeUrl(url, url) !== null,
              ),
            ),
          },
        },
      }
}

// What the section of the settings says the file holds, matching
// `backupOf` of `update.ts`
export const BACKUP_TEXTS: BackupTexts = {
  includes: [
    'Your feeds and folders, with the folder of each feed',
    'What you have read, and the feeds and folders you removed',
    'The settings of the account: theme and font size, and the reader settings of this kind of device, phone or computer',
    'The settings of this device: its name, its layout, and the settings it keeps for itself',
    'Your profile, when you have a sync account',
  ],
  leavesOut: [
    'The articles, read again from the feeds',
    'Your sync key, so a lost file never opens your account',
    'The other devices of your sync account',
  ],
  // Not sealed with the key as a box is: whoever has the file reads it
  note: 'The file is not encrypted: keep it where you keep your own files.',
}

const counted = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`

// What a file holds, in a few words for its dialog
export const backupSummary = (backup: RssBackup): string[] => {
  const feeds = Object.values(backup.snapshot.feeds).filter(isFollowed).length
  const folders = Object.values(backup.snapshot.folders).filter(
    (folder) => folder.removedAt === null || folder.at > folder.removedAt,
  ).length
  const read = Object.values(backup.snapshot.read).filter(
    ([mark]) => mark === 1,
  ).length
  return [
    counted(feeds, 'feed', 'feeds'),
    counted(folders, 'folder', 'folders'),
    counted(read, 'article read', 'articles read'),
    ...(Object.keys(backup.snapshot.settings.account).length > 0 ||
    backup.device !== null
      ? ['the settings']
      : []),
    ...(backup.snapshot.profile === null
      ? []
      : [`the profile ${backup.snapshot.profile.name}`]),
  ]
}
