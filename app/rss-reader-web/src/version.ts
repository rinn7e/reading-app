/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
  type DeployedVersion,
  fetchWorkerVersion,
  workerVersionUrl,
} from 'reader-ui/settings/version'

// Which release runs: this build (stamped by `vite.config.ts`) and the
// Worker it talks to (its `/version`, `reader-ui/settings/version`), shown
// in the Profile tab of the settings, with the formats of the stored data

export const APP_VERSION: string = __APP_VERSION__
export const APP_COMMIT: string | null = __APP_COMMIT__
export const BUILD_DATE: string = __BUILD_DATE__

// The Worker answers at the root of the address of its proxy
export const deployedWorkerVersion = (): Promise<DeployedVersion> =>
  fetchWorkerVersion(
    workerVersionUrl(import.meta.env.VITE_PROXY_URL, window.location.href),
  )
