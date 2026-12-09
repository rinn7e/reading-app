/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { createRoot } from 'react-dom/client'
import { followKeyboard } from 'reader-ui/keyboard'
import { loadProfile, pageTitle } from 'reader-ui/profile/profile'
import { bootScreenView } from 'reader-ui/storage/boot-screen'
import {
  followSystemScheme,
  injectTheme,
  loadTheme,
} from 'reader-ui/theme/theme'

import { APP_NAME, PROFILE_ENV, STORE } from './app'
import './asset/index.css'
import { AppProgram } from './program'
import { prepareStorage, storedAsJson } from './storage/schema'
import { initSync } from './sync/sync'

// The stored data first: brought to the format of this build, before
// anything reads it (`doc/storage-migration.md`)
const check = prepareStorage(localStorage)

// The theme next, so the page never shows another one (reading it writes
// nothing, so it is safe whatever the format)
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
        storedJson: () => storedAsJson(localStorage),
        fileName: 'rss-reader-settings.json',
        reportUrl: 'https://github.com/rinn7e/reading-app/issues/new',
      }),
    )
  } else {
    // The name of this reader in the title of the page, with an account
    document.title = pageTitle(
      loadProfile(PROFILE_ENV, initSync()._tag === 'KeyOn'),
      APP_NAME,
    )
    root.render(<AppProgram />)
  }
}
