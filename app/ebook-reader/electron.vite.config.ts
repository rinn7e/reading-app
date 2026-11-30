/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

// The release of this build (`package.json`) and its commit, shown in the
// About tab of the settings
const APP_VERSION = (
  JSON.parse(
    readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
  ) as { version: string }
).version
const commitOf = (): string | null => {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}

export default defineConfig({
  // fp-ts and io-ts are bundled: their folder-style imports ('fp-ts/Either')
  // do not resolve from an ES module main at run time
  main: {
    build: { externalizeDeps: { exclude: ['fp-ts', 'io-ts'] } },
  },
  // CommonJS, so the preload can run in the sandboxed renderer
  preload: {
    build: {
      rollupOptions: {
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    plugins: [react(), tailwindcss()],
    define: {
      __APP_VERSION__: JSON.stringify(APP_VERSION),
      __APP_COMMIT__: JSON.stringify(commitOf()),
      __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
    },
  },
})
