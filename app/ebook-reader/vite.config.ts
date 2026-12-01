import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { handleSync, memoryStore } from 'rss-reader-worker/sync'
import { type Plugin, defineConfig } from 'vite'

import {
  connectSources,
  readTauriConf,
  syncBlockedBy,
  syncUrlOf,
} from './script/sync-url'

// The release of this build (`package.json`) and its commit, shown in the
// About section of the settings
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
const APP_COMMIT = commitOf()

// While developing, the dev server is the sync server too, under `/sync/`,
// with the handler of the Worker and its boxes kept in memory (gone on a
// restart), as the dev server of the RSS reader does: every window loaded
// from it (two data folders, `EBOOK_READER_DATA_DIR`) syncs through it.
// Local only
const devSync = (): Plugin => ({
  name: 'dev-sync',
  configureServer(server) {
    const store = memoryStore()
    server.middlewares.use('/sync', async (req, res, next) => {
      // Only the address of a box: the modules of the window under
      // `src/renderer/sync/` are served from `/sync/` too
      if (!/^\/[0-9a-f]{64}(\?.*)?$/.test(req.url ?? '')) {
        next()
        return
      }
      const chunks: Buffer[] = []
      for await (const chunk of req) {
        chunks.push(chunk as Buffer)
      }
      const headers = new Headers()
      for (const [name, value] of Object.entries(req.headers)) {
        if (typeof value === 'string') {
          headers.set(name, value)
        }
      }
      const request = new Request(`http://localhost/sync${req.url ?? ''}`, {
        method: req.method ?? 'GET',
        headers,
        ...(chunks.length === 0 ? {} : { body: Buffer.concat(chunks) }),
      })
      const response = await handleSync(
        request,
        new URL(request.url).pathname.replace(/^\/sync\//, ''),
        store,
        Date.now(),
      )
      res.statusCode = response.status
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(await response.text())
    })
  },
})

// The dev server plays the Worker, so it says which release it is too, as
// the Worker does under `/version` (the About section of the settings), as
// the dev server of the RSS reader does. Local only
const devVersion = (): Plugin => ({
  name: 'dev-version',
  configureServer(server) {
    server.middlewares.use('/version', (req, res, next) => {
      // Only `/version` itself: the window has a module `version.ts` at
      // its root, which the mount of `/version` takes too
      if (req.url !== '/' && !(req.url ?? '').startsWith('/?')) {
        next()
        return
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(
        JSON.stringify({ version: `${APP_VERSION}-dev`, commit: APP_COMMIT }),
      )
    })
  },
})

// The sync server of the window, which its content security policy must
// allow (`script/sync-url.ts`): a build for a server it does not stops here
const syncUrlChecked = (command: 'build' | 'serve'): string => {
  const url = syncUrlOf(command, process.env['VITE_SYNC_URL'])
  const blocked = syncBlockedBy(url, connectSources(readTauriConf()))
  if (blocked !== null) {
    throw new Error(blocked)
  }
  return url
}

// The address of this computer an iPhone reaches the dev server at, set by
// `tauri ios dev`
const TAURI_DEV_HOST = process.env['TAURI_DEV_HOST'] || undefined

// The window of the app (`src/renderer/`), which Tauri loads from the dev
// server while developing (`devUrl` of `src-tauri/tauri.conf.json`, the same
// port, or `EBOOK_READER_PORT` as `script/dev.ts` passes it) and from `out/`
// once built
export default defineConfig(({ command }) => ({
  root: 'src/renderer',
  plugins: [react(), tailwindcss(), devSync(), devVersion()],
  define: {
    'import.meta.env.VITE_SYNC_URL': JSON.stringify(syncUrlChecked(command)),
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __APP_COMMIT__: JSON.stringify(APP_COMMIT),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
  },
  // The errors of Rust stay on the terminal next to the ones of Vite
  clearScreen: false,
  server: {
    port: Number(process.env['EBOOK_READER_PORT'] ?? 5311),
    strictPort: true,
    // An iPhone loads the page from this computer over the network: `tauri
    // ios dev` names the address to listen on (`TAURI_DEV_HOST`), and the
    // reloads of Vite go through it too. The Simulator reaches it on the
    // IPv4 loopback (`localhost` alone may listen on IPv6 only), elsewhere
    // localhost only
    host:
      TAURI_DEV_HOST ??
      (process.env['TAURI_ENV_PLATFORM'] === 'ios' ? '127.0.0.1' : false),
    hmr:
      TAURI_DEV_HOST === undefined
        ? undefined
        : {
            protocol: 'ws',
            host: TAURI_DEV_HOST,
            port: Number(process.env['EBOOK_READER_PORT'] ?? 5311) + 1,
          },
    // The Rust side rebuilds by itself
    watch: { ignored: ['**/src-tauri/**'] },
  },
  build: {
    outDir: '../../out',
    emptyOutDir: true,
    // The webview of macOS 13 and later
    target: 'safari16',
  },
}))
