/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'

// What a web release does that an app gets from its system: keeping its
// files in the storage of the browser, and picking a file. A browser may
// clear the storage of a site it thinks unused (Safari after weeks with no
// visit, any browser short of space), so a release that keeps files there
// asks the browser to keep them (`navigator.storage.persist()`), and says
// what clearing the data of the site does

// The storage of the browser for this site: whether it is kept until the
// user clears it (persistent), or may be cleared by the browser
export interface BrowserStorage {
  persisted: boolean
}

export const BrowserStorageEq: EqClass.Eq<BrowserStorage> =
  EqClass.struct<BrowserStorage>({ persisted: B.Eq })

// The storage of this site as the browser keeps it now, none where the
// browser does not tell it
export const browserStorage = async (): Promise<BrowserStorage | null> => {
  if (typeof navigator.storage?.persisted !== 'function') {
    return null
  }
  return { persisted: await navigator.storage.persisted() }
}

// Asks the browser to keep the storage of this site, once a file is worth
// keeping (a book downloaded): Chrome and Safari decide by themselves,
// Firefox asks the user. Whether it is kept; a browser that cannot tell
// leaves it as it is
export const askPersistentStorage = async (): Promise<boolean> => {
  if (typeof navigator.storage?.persist !== 'function') {
    return false
  }
  if (await navigator.storage.persisted()) {
    return true
  }
  return navigator.storage.persist().catch(() => false)
}

// A file picked by the user with the file picker of the browser, none when
// it was closed with no choice (`cancel`, in every browser since 2023)
export const pickFile = (accept: string): Promise<File | null> =>
  new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null))
    input.addEventListener('cancel', () => resolve(null))
    input.click()
  })
