/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'

// Which release runs: this build (stamped by `vite.config.ts`) and the
// Worker it talks to (its `/version`), shown in the Profile tab of the
// settings, with the formats of the stored data, after the version line of
// Damn Center

export const APP_VERSION: string = __APP_VERSION__
export const APP_COMMIT: string | null = __APP_COMMIT__
export const BUILD_DATE: string = __BUILD_DATE__

export interface DeployedVersion {
  version: string | null
  commit: string | null
}

export type WorkerVersion =
  | { _tag: 'Unknown' }
  | { _tag: 'Loading' }
  | { _tag: 'Known'; deployed: DeployedVersion }
  | { _tag: 'Unreachable' }

const DeployedVersionCodec = t.type({
  version: t.union([t.string, t.null]),
  commit: t.union([t.string, t.null]),
})

// The Worker answers `/version` at the root of the address of its proxy:
// `https://reader-api.rinn7e.com/version`, or `/version` of the dev server
export const workerVersionUrl = (proxyUrl: string, page: string): string =>
  new URL('/version', new URL(proxyUrl, page)).href

export const fetchWorkerVersion = async (): Promise<DeployedVersion> => {
  const response = await window.fetch(
    workerVersionUrl(import.meta.env.VITE_PROXY_URL, window.location.href),
    { credentials: 'omit' },
  )
  if (!response.ok) {
    throw new Error(`The Worker answered ${response.status}`)
  }
  const decoded = DeployedVersionCodec.decode(await response.json())
  if (!isRight(decoded)) {
    throw new Error('The Worker answered something else than its version')
  }
  return decoded.right
}

// `v0.1.0 (a1b2c3d)`, the commit when known
export const versionText = (version: string | null, commit: string | null) =>
  version === null
    ? 'version unknown'
    : commit === null
      ? `v${version}`
      : `v${version} (${commit})`
