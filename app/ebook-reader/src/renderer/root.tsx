/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import '@rinn7e/tea-cup-drawer/drawer.css'
import { createRoot } from 'react-dom/client'
import { followKeyboard } from 'reader-ui/keyboard'
import { loadProfile, pageTitle } from 'reader-ui/profile/profile'
import { bootScreenView } from 'reader-ui/storage/boot-screen'
import { prepareStorage, storedAsJson } from 'reader-ui/storage/schema'
import { initSync } from 'reader-ui/sync/sync'
import {
  followSystemScheme,
  injectTheme,
  loadTheme,
} from 'reader-ui/theme/theme'
import { openFileStore } from 'reader-ui/web/files'
import { askPersistentStorage } from 'reader-ui/web/shell'

import { APP_NAME, ON_WEB, PROFILE_ENV, STORE } from './app'
import './asset/index.css'
import { books } from './books'
import { browserBooks } from './browser/books'
import { AppProgram } from './program'
import { EBOOK_SCHEMA } from './storage/schema'
import { SYNC_ENV } from './sync/sync'

// The app behind the window, or the browser in the web release, which
// keeps the books in a database of its own and downloads them through the
// Worker
window.books = ON_WEB
  ? browserBooks({
      files: openFileStore('ebook-reader-books'),
      worker: import.meta.env.VITE_WORKER_URL,
      fetch: (input, init) => fetch(input, init),
      persist: askPersistentStorage,
    })
  : books

// The stored data first: brought to the format of this build, before
// anything reads it
const check = prepareStorage(localStorage, EBOOK_SCHEMA)

// The theme next, so the window never shows another one
injectTheme(loadTheme(STORE))
followSystemScheme(STORE)

// The on-screen keyboard of iOS never scrolls the page away
followKeyboard()

const container = document.getElementById('root')
if (container) {
  const root = createRoot(container)
  if (check._tag === 'Newer' || check._tag === 'Failed') {
    root.render(
      bootScreenView(check, {
        storedJson: () => storedAsJson(localStorage, EBOOK_SCHEMA),
        fileName: 'ebook-reader-settings.json',
        reportUrl: 'https://github.com/rinn7e/reading-app/issues/new',
      }),
    )
  } else {
    // The name of this reader in the title of the window, which follows
    // the title of the page (`on_document_title_changed`), with an account
    document.title = pageTitle(
      loadProfile(PROFILE_ENV, initSync(SYNC_ENV)._tag === 'KeyOn'),
      APP_NAME,
    )
    root.render(<AppProgram />)
  }
}
