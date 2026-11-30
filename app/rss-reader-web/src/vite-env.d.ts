/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
/// <reference types="vite/client" />

// Stamped on the build by `vite.config.ts` (`src/version.ts`)
declare const __APP_VERSION__: string
declare const __APP_COMMIT__: string | null
declare const __BUILD_DATE__: string

interface ImportMetaEnv {
  // The proxy for the feeds a page cannot read directly (`vite.config.ts`)
  readonly VITE_PROXY_URL: string
  readonly VITE_SYNC_URL: string
}
