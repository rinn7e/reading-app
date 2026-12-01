/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { spawnSync } from 'node:child_process'

import { runIos } from './ios-tools.ts'

// `tauri dev` on the port of `EBOOK_READER_PORT` (5311 by default), for a
// checkout whose usual port is taken (another worktree): Vite reads the same
// variable (`vite.config.ts`), and the window is told where to load from.
// `node script/dev.ts ios [device]` runs `tauri ios dev` instead, on the iOS
// Simulator or an iPhone (Tauri then points the page at the address of this
// computer on the network, `TAURI_DEV_HOST`)
const port = process.env['EBOOK_READER_PORT'] ?? '5311'
const config = JSON.stringify({
  build: { devUrl: `http://localhost:${port}` },
})
const [first, ...rest] = process.argv.slice(2)
if (first === 'ios') {
  // Checks the tools first and puts the Xcode project back after
  runIos(['ios', 'dev', '--config', config, ...rest])
}
const result = spawnSync(
  'tauri',
  ['dev', '--config', config, ...process.argv.slice(2)],
  {
    stdio: 'inherit',
  },
)
if (result.error !== undefined) {
  console.error(result.error.message)
}
process.exit(result.status ?? 1)
