/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { createRoot } from 'react-dom/client'

import './asset/index.css'
import { loadProfile, pageTitle } from './profile/profile'
import { AppProgram } from './program'
import { bootScreenView } from './storage/boot-screen'
import { prepareStorage } from './storage/schema'
import { followSystemScheme, injectTheme, loadTheme } from './theme/theme'

// The stored data first: brought to the format of this build, before
// anything reads it (`doc/storage-migration.md`)
const check = prepareStorage(localStorage)

// The theme next, so the page never shows another one (reading it writes
// nothing, so it is safe whatever the format)
injectTheme(loadTheme())
followSystemScheme()

const container = document.getElementById('root')
if (container) {
  const root = createRoot(container)
  if (check._tag === 'Newer' || check._tag === 'Failed') {
    root.render(bootScreenView(check))
  } else {
    // The name of this reader in the title of the page
    document.title = pageTitle(loadProfile())
    root.render(<AppProgram />)
  }
}
