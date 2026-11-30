import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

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

// The window of the app (`src/renderer/`), which Tauri loads from the dev
// server while developing (`devUrl` of `src-tauri/tauri.conf.json`, the same
// port, or `EBOOK_READER_PORT` as `script/dev.ts` passes it) and from `out/`
// once built
export default defineConfig({
  root: 'src/renderer',
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __APP_COMMIT__: JSON.stringify(commitOf()),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
  },
  // The errors of Rust stay on the terminal next to the ones of Vite
  clearScreen: false,
  server: {
    port: Number(process.env['EBOOK_READER_PORT'] ?? 5180),
    strictPort: true,
    // The Rust side rebuilds by itself
    watch: { ignored: ['**/src-tauri/**'] },
  },
  build: {
    outDir: '../../out',
    emptyOutDir: true,
    // The webview of macOS 13 and later
    target: 'safari16',
  },
})
