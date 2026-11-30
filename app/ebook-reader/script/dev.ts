/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { spawnSync } from 'node:child_process'

// `tauri dev` on the port of `EBOOK_READER_PORT` (5180 by default), for a
// checkout whose usual port is taken (another worktree): Vite reads the same
// variable (`vite.config.ts`), and the window is told where to load from
const port = process.env['EBOOK_READER_PORT'] ?? '5180'
const config = JSON.stringify({
  build: { devUrl: `http://localhost:${port}` },
})
const result = spawnSync(
  'tauri',
  ['dev', '--config', config, ...process.argv.slice(2)],
  { stdio: 'inherit' },
)
if (result.error !== undefined) {
  console.error(result.error.message)
}
process.exit(result.status ?? 1)
