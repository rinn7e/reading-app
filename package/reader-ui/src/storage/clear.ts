/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type Schema, type StorageLike, clearStored, schemaKey } from './schema'

// Log out and Delete account, and a device whose account was deleted on
// another one: everything an app keeps on
// this device is cleared, and the page starts again as on a first visit
// (the storage migration finds nothing and writes the current format, and
// there is no profile, which comes with an account). The sync server is
// not touched

export interface DeviceClearing {
  // The keys of the app (every key of its prefix)
  schema: Schema
  // What the app keeps elsewhere (its database, the files of the app),
  // cleared first: when it fails, the keys stay, and the user can try again
  clearOthers: () => Promise<void>
  storage?: StorageLike
  // Starts the page again; by default at its own address with no place in
  // it, as the place named there was cleared too
  restart?: () => void
  // What the fresh start says once (`takeStartNotice`), written last
  notice?: string | null
  // Where the notice waits: the session of the tab, which the restart
  // keeps, apart from the keys of the app, whose format must stay gone
  noticeStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
}

const noticeKey = (schema: Schema) => `${schema.prefix}notice`

// The notice the clearing left for this start, once: read, then forgotten
export const takeStartNotice = (
  schema: Schema,
  storage: Pick<Storage, 'getItem' | 'removeItem'> = sessionStorage,
): string | null => {
  try {
    const notice = storage.getItem(noticeKey(schema))
    if (notice !== null) {
      storage.removeItem(noticeKey(schema))
    }
    return notice
  } catch {
    return null
  }
}

const restartPage = () => {
  window.location.replace(window.location.pathname)
}

export const clearDevice = async ({
  schema,
  clearOthers,
  storage = localStorage,
  restart = restartPage,
  notice = null,
  noticeStorage = sessionStorage,
}: DeviceClearing): Promise<void> => {
  // The format gone: another tab of this device cleared it already (and
  // may have started fresh since), so this page only starts again
  if (storage.getItem(schemaKey(schema)) === null) {
    restart()
    return
  }
  await clearOthers()
  clearStored(schema, storage)
  if (notice !== null) {
    try {
      noticeStorage.setItem(noticeKey(schema), notice)
    } catch {
      // Storage refused: the fresh start says nothing, and still comes
    }
  }
  restart()
}
