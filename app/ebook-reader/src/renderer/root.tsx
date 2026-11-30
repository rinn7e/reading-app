/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { createRoot } from 'react-dom/client'
import { bootScreenView } from 'reader-ui/storage/boot-screen'
import { prepareStorage, storedAsJson } from 'reader-ui/storage/schema'
import {
  followSystemScheme,
  injectTheme,
  loadTheme,
} from 'reader-ui/theme/theme'

import { STORE } from './app'
import './asset/index.css'
import { books } from './books'
import { AppProgram } from './program'
import { EBOOK_SCHEMA } from './storage/schema'

// The app behind the window
window.books = books

// The stored data first: brought to the format of this build, before
// anything reads it
const check = prepareStorage(localStorage, EBOOK_SCHEMA)

// The theme next, so the window never shows another one
injectTheme(loadTheme(STORE))
followSystemScheme(STORE)

const container = document.getElementById('root')
if (container) {
  const root = createRoot(container)
  root.render(
    check._tag === 'Newer' || check._tag === 'Failed' ? (
      bootScreenView(check, {
        storedJson: () => storedAsJson(localStorage, EBOOK_SCHEMA),
        fileName: 'ebook-reader-settings.json',
        reportUrl: 'https://github.com/rinn7e/reading-app/issues/new',
      })
    ) : (
      <AppProgram />
    ),
  )
}
