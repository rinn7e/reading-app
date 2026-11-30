/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
/// <reference types="vite/client" />

interface ImportMetaEnv {
  // The proxy for the feeds a page cannot read directly (`vite.config.ts`)
  readonly VITE_PROXY_URL: string
  readonly VITE_SYNC_URL: string
}
