/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'

import {
  type DeviceEntry,
  DeviceEntryCodec,
  type SettingsBox,
  type SettingsSyncModel,
} from './settings'
import { type SnapshotFormat, readSnapshotValue } from './snapshot'

// A backup file, the offline way to what the box of a sync key carries
// (`doc/account-model.md`, Backup): the snapshot of the app as its box
// holds it, with no other device, plus what a box leaves out because it
// stays on one device: the settings of this device (its layout and the
// settings it keeps for itself) and what each app keeps here alone
// (`local`, the library folders of the ebook reader). It never holds the
// sync key, the connection of a storage (each app leaves it out of the
// snapshot) or a book. Read back, it merges with this device as a join
// of a key does, with Merge or Replace
//
// The file has a format of its own (`format`), apart from the format of
// the snapshot inside it (`v`), which goes through the steps of the
// snapshot of the app: a file of a newer format of either is refused. An
// older file goes through `BACKUP_STEPS`

export const BACKUP_FORMAT = 2

// A step of the format of the file, on the file as JSON: format 2 gives
// the device of the file its kind (`DeviceKind`), which format 1 had not,
// from the name the release of format 1 gave it from its browser
// (`guessDeviceName`): an iPhone or an Android, a phone (that release
// named an Android tablet Android too, taken as a phone here); any other,
// also one the user renamed, a computer
export const BACKUP_STEPS: {
  to: number
  migrate: (file: Record<string, unknown>) => Record<string, unknown>
}[] = [
  {
    to: 2,
    migrate: (file) => {
      const device = file.device
      return t.UnknownRecord.is(device)
        ? {
            ...file,
            device: {
              ...device,
              kind:
                device.name === 'iPhone' || device.name === 'Android'
                  ? 'phone'
                  : 'computer',
            },
          }
        : file
    },
  },
]

export interface Backup<S, L> {
  // Which app made it: a file of another app is refused
  app: string
  exportedAt: number
  snapshot: S
  // The device it was made on, none when it had no id yet
  device: DeviceEntry | null
  local: L
}

// How an app reads its backups: its id, the format of its snapshot, and
// the codec of what it keeps on the device alone
export interface BackupFormat<S, L> {
  app: string
  snapshot: SnapshotFormat<S>
  local: t.Decoder<unknown, L>
}

export type BackupRead<S, L> =
  | { _tag: 'Read'; backup: Backup<S, L> }
  // Made by a newer release, which this one cannot read
  | { _tag: 'Newer' }
  // A backup of another app
  | { _tag: 'OtherApp' }
  | { _tag: 'Broken' }

// The file, as JSON with its keys in a fixed order, so it reads well
export const backupText = <S, L>(backup: Backup<S, L>): string =>
  JSON.stringify(
    {
      backup: backup.app,
      format: BACKUP_FORMAT,
      exportedAt: new Date(backup.exportedAt).toISOString(),
      snapshot: backup.snapshot,
      device: backup.device,
      local: backup.local,
    },
    null,
    2,
  )

const EnvelopeCodec = t.type({
  backup: t.string,
  format: t.number,
  exportedAt: t.string,
  snapshot: t.unknown,
  device: t.union([DeviceEntryCodec, t.null]),
  local: t.unknown,
})

export const readBackup = <S, L>(
  format: BackupFormat<S, L>,
  text: string,
): BackupRead<S, L> => {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { _tag: 'Broken' }
  }
  if (!t.UnknownRecord.is(raw) || !('backup' in raw)) {
    return { _tag: 'Broken' }
  }
  if (raw.backup !== format.app) {
    return typeof raw.backup === 'string'
      ? { _tag: 'OtherApp' }
      : { _tag: 'Broken' }
  }
  if (
    'format' in raw &&
    typeof raw.format === 'number' &&
    raw.format > BACKUP_FORMAT
  ) {
    return { _tag: 'Newer' }
  }
  const stored =
    'format' in raw && typeof raw.format === 'number' ? raw.format : 0
  // Format 1 is the first: no release wrote one before it
  if (!Number.isInteger(stored) || stored < 1) {
    return { _tag: 'Broken' }
  }
  const file = BACKUP_STEPS.filter((step) => step.to > stored).reduce(
    (each, step) => ({ ...step.migrate(each), format: step.to }),
    raw,
  )
  const envelope = EnvelopeCodec.decode(file)
  if (!isRight(envelope)) {
    return { _tag: 'Broken' }
  }
  const snapshot = readSnapshotValue(format.snapshot, envelope.right.snapshot)
  if (snapshot._tag !== 'Read') {
    return snapshot._tag === 'Newer' ? { _tag: 'Newer' } : { _tag: 'Broken' }
  }
  const local = format.local.decode(envelope.right.local)
  const exportedAt = Date.parse(envelope.right.exportedAt)
  return isRight(local) && !Number.isNaN(exportedAt)
    ? {
        _tag: 'Read',
        backup: {
          app: format.app,
          exportedAt,
          snapshot: snapshot.snapshot,
          device: envelope.right.device,
          local: local.right,
        },
      }
    : { _tag: 'Broken' }
}

// Why a file was not read, as the page says it
export const backupError = (read: BackupRead<unknown, unknown>): string => {
  switch (read._tag) {
    case 'Read':
      return ''
    case 'Newer':
      return 'This backup was made by a newer release of the app: update this one to import it'
    case 'OtherApp':
      return 'This backup was made by another app'
    case 'Broken':
      return 'This file is not a backup this app can read'
  }
}

// The settings of a box split for a file: the account settings and the
// reading settings of the kind of this device (the only kind it knows),
// with no device (the other devices of a key stay in its box), and the
// entry of this device apart, none when it has no id yet
export const backupSettingsOf = (
  box: SettingsBox,
  model: SettingsSyncModel,
): { settings: SettingsBox; device: DeviceEntry | null } => ({
  settings: { account: box.account, kinds: box.kinds, devices: {} },
  device: model.device === null ? null : (box.devices[model.device.id] ?? null),
})

// The settings of the device of a file to take here: always with Replace,
// and with Merge when they changed after the ones of this device, as the
// later change wins
export const deviceToTake = (
  device: DeviceEntry | null,
  model: SettingsSyncModel,
  replace: boolean,
): DeviceEntry | null =>
  device !== null && (replace || device.at > model.at) ? device : null

const twoDigits = (value: number): string => String(value).padStart(2, '0')

// The name of the file: the app and the day, in the time of this device
// (`R7E Ebook Reader backup 2026-12-02.json`)
export const backupFileName = (appName: string, at: number): string => {
  const date = new Date(at)
  return `${appName} backup ${date.getFullYear()}-${twoDigits(
    date.getMonth() + 1,
  )}-${twoDigits(date.getDate())}.json`
}

export const BACKUP_TYPE = 'application/json'

// The largest backup file read: the places of thousands of books or the
// marks of thousands of articles fit in far less (`BACKUP_MAX_BYTES` of
// the app of the ebook reader too)
export const BACKUP_MAX_BYTES = 20 * 1024 * 1024

export const TOO_LARGE = 'This file is too large to be a backup'

// Whether the device hands a file to the share sheet rather than download
// it: a phone, told by its width and its touch screen, so a narrow window
// of a computer still downloads
export const sharesFiles = (phone: boolean): boolean =>
  phone && window.matchMedia('(pointer: coarse)').matches

// Hands a file to the user: the share sheet of the system on a phone (save
// to Files, AirDrop), where a page cannot save a file; a download
// elsewhere, which the browser saves where it saves files (`download`
// false: an app window, which cannot download, refuses instead). Answers
// whether the file was handed over (a share cancelled was not)
export const saveFile = async (
  name: string,
  text: string,
  share: boolean,
  download = true,
): Promise<boolean> => {
  const file = new File([text], name, { type: BACKUP_TYPE })
  if (
    share &&
    typeof navigator.share === 'function' &&
    navigator.canShare?.({ files: [file] }) === true
  ) {
    try {
      await navigator.share({ files: [file] })
      return true
    } catch (error) {
      // Closed with no choice
      if (error instanceof DOMException && error.name === 'AbortError') {
        return false
      }
      throw error
    }
  }
  if (!download) {
    throw new Error('this device cannot share a file')
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = name
  link.click()
  URL.revokeObjectURL(link.href)
  return true
}
