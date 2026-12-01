/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type Schema, type StorageLike, clearStored, schemaKey } from './schema'

// Log out and Delete account: everything an app keeps on
// this device is cleared, and the page starts again as on a first visit
// (the storage migration finds nothing and writes the current format, the
// profile is made at random). The sync server is not touched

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
}

const restartPage = () => {
  window.location.replace(window.location.pathname)
}

export const clearDevice = async ({
  schema,
  clearOthers,
  storage = localStorage,
  restart = restartPage,
}: DeviceClearing): Promise<void> => {
  // The format gone: another tab of this device cleared it already (and
  // may have started fresh since), so this page only starts again
  if (storage.getItem(schemaKey(schema)) === null) {
    restart()
    return
  }
  await clearOthers()
  clearStored(schema, storage)
  restart()
}
