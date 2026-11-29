/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { createRoot } from 'react-dom/client'

import './asset/index.css'
import { AppProgram } from './program'
import { followSystemScheme, injectTheme, loadTheme } from './theme/theme'

// The theme first, so the page never shows another one
injectTheme(loadTheme())
followSystemScheme()

const container = document.getElementById('root')
if (container) {
  createRoot(container).render(<AppProgram />)
}
