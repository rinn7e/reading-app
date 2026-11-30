/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { readFileSync } from 'node:fs'

// The sync server the window of a build talks to, and the check that the
// content security policy of the window lets it: the window refuses a
// `fetch` to an origin `connect-src` does not name
// (`src-tauri/tauri.conf.json`), so a build for another server fails here
// rather than in the hands of a user

export const PROD_SYNC_URL = 'https://reader-api.rinn7e.com/sync'

// `VITE_SYNC_URL`, else the deployed Worker in a build and the dev server
// (`/sync`, the origin of the page) while developing
export const syncUrlOf = (
  command: 'build' | 'serve',
  env: string | undefined,
): string =>
  env !== undefined && env !== ''
    ? env
    : command === 'build'
      ? PROD_SYNC_URL
      : '/sync'

// The sources `connect-src` of the window allows
export const connectSources = (tauriConf: string): string[] => {
  const conf = JSON.parse(tauriConf) as {
    app?: { security?: { csp?: Record<string, string> } }
  }
  return (conf.app?.security?.csp?.['connect-src'] ?? '')
    .split(/\s+/)
    .filter((source) => source !== '')
}

// Why the window could not reach `url`, or null when it can: an address of
// the origin of the page needs `'self'`, any other its origin
export const syncBlockedBy = (
  url: string,
  sources: string[],
): string | null => {
  const origin = /^https?:\/\//.test(url) ? new URL(url).origin : "'self'"
  return sources.includes(origin)
    ? null
    : `The window cannot reach the sync server ${url}: add ${origin} to connect-src in src-tauri/tauri.conf.json`
}

export const readTauriConf = (): string =>
  readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8')
