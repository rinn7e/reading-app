/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// Which release runs, stamped on the build by `electron.vite.config.ts`,
// shown in the About tab of the settings

export const APP_VERSION: string = __APP_VERSION__
export const APP_COMMIT: string | null = __APP_COMMIT__
export const BUILD_DATE: string = __BUILD_DATE__

// `v0.1.0 (a1b2c3d)`, the commit when known
export const versionText = (version: string, commit: string | null) =>
  commit === null ? `v${version}` : `v${version} (${commit})`
