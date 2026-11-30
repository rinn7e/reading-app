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
// Worker it syncs with (its `/version`, `reader-ui/settings/version`), shown
// in the About section of the Profile tab of the settings

export const APP_VERSION: string = __APP_VERSION__
export const APP_COMMIT: string | null = __APP_COMMIT__
export const BUILD_DATE: string = __BUILD_DATE__

// The Worker answers at the root of the address of its sync server: the
// deployed Worker in a build, the dev server while developing
export const deployedWorkerVersion = (): Promise<DeployedVersion> =>
  fetchWorkerVersion(
    workerVersionUrl(import.meta.env.VITE_SYNC_URL, window.location.href),
  )
