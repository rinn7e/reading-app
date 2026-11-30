/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { createRoot } from 'react-dom/client'

import './asset/index.css'
import { loadProfile, pageTitle } from './profile/profile'
import { AppProgram } from './program'
import { followSystemScheme, injectTheme, loadTheme } from './theme/theme'

// The theme first, so the page never shows another one
injectTheme(loadTheme())
// The name of this reader in the title of the page
document.title = pageTitle(loadProfile())
followSystemScheme()

const container = document.getElementById('root')
if (container) {
  createRoot(container).render(<AppProgram />)
}
