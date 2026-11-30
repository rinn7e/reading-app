/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type BooksApi } from '../shared/api'

declare global {
  interface Window {
    // Set by src/preload/index.ts
    books: BooksApi
  }
  // Stamped on the build by `electron.vite.config.ts` (`version.ts`)
  const __APP_VERSION__: string
  const __APP_COMMIT__: string | null
  const __BUILD_DATE__: string
}
