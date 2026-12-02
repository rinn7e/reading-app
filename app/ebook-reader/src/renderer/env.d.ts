/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type BooksApi } from '../shared/api'

declare global {
  interface Window {
    // Set by `root.tsx`, from `books.ts`
    books: BooksApi
  }
  // Stamped on the build by `vite.config.ts` (`version.ts`)
  const __APP_VERSION__: string
  const __APP_COMMIT__: string | null
  const __BUILD_DATE__: string
  interface ImportMetaEnv {
    // The routes of the sync server, `<origin>/sync` (`vite.config.ts`)
    readonly VITE_SYNC_URL: string
    // The origin of the Worker the web release downloads books through,
    // empty for the dev server (`vite.config.ts`)
    readonly VITE_WORKER_URL: string
  }
}
