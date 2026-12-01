/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'
import { type Store } from 'reader-ui/store'

// The connection of Google Drive on this device: the refresh token the app
// uses (`drive.rs`), none when Drive is not connected, when it was
// connected or disconnected, and the email of its account (shown so the
// user knows which Drive is connected; none in a connection kept before it
// was asked, until the app reads it from Drive). It syncs in the box of the
// sync key, so a device given the key uses the same Drive with no Google
// step and shows the same account, and a disconnect on one device reaches
// the others: the later change wins

export const DriveConnectionCodec = t.intersection([
  t.type({
    token: t.union([t.string, t.null]),
    at: t.number,
  }),
  t.partial({ email: t.union([t.string, t.null]) }),
])
export type DriveConnection = t.TypeOf<typeof DriveConnectionCodec>

export const NO_DRIVE: DriveConnection = { token: null, at: 0 }

const DRIVE_KEY = 'drive:v1'

export const decodeDrive = (raw: string | null): DriveConnection => {
  if (raw === null) {
    return NO_DRIVE
  }
  try {
    const decoded = DriveConnectionCodec.decode(JSON.parse(raw))
    return isRight(decoded) ? decoded.right : NO_DRIVE
  } catch {
    return NO_DRIVE
  }
}

export const loadDrive = (store: Store): DriveConnection =>
  decodeDrive(store.read(DRIVE_KEY))

export const saveDrive = (store: Store, drive: DriveConnection): void =>
  store.write(DRIVE_KEY, drive)

export const emailOf = (drive: DriveConnection): string | null =>
  drive.email ?? null

// The later connection; on a tie the same one whichever device merges, the
// one that knows the email of the account first
export const laterDrive = (
  a: DriveConnection,
  b: DriveConnection,
): DriveConnection =>
  a.at !== b.at
    ? a.at > b.at
      ? a
      : b
    : a.token !== b.token
      ? (a.token ?? '') > (b.token ?? '')
        ? a
        : b
      : (emailOf(a) ?? '') >= (emailOf(b) ?? '')
        ? a
        : b

export const sameDrive = (a: DriveConnection, b: DriveConnection): boolean =>
  a.token === b.token && a.at === b.at && emailOf(a) === emailOf(b)

// The connection with the email of the account of `token`, as the app read
// it from Drive, when it is that connection and has none yet (kept before
// the email was asked); an email of another token is never taken
export const withEmail = (
  drive: DriveConnection,
  token: string,
  email: string | null,
): DriveConnection =>
  drive.token === token && emailOf(drive) === null && email !== null
    ? { ...drive, email }
    : drive
