/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { type SyncKey, readKey } from '../src/sync/sync'

// A sync key made by its owner (`readKey`), as a test needs one
export const keyOf = (typed: string): SyncKey => {
  const key = readKey(typed)
  if (typeof key !== 'string') {
    throw new Error(key.error)
  }
  return key
}
