import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { type handleBook as HandleBook } from 'rss-reader-worker/book'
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

// The dev server streams books to the web release under `/book?url=`, with
// the handler of the Worker, as the Worker does once deployed: a page
// cannot read most EPUB files of other sites. Local only
const devBook = (): Plugin => ({
  name: 'dev-book',
  configureServer(server) {
    server.middlewares.use('/book', async (req, res) => {
      // Loaded through Vite, as the module imports its neighbours with no
      // extension, which the config loader of Node does not resolve
      const loaded = await server
        .ssrLoadModule('rss-reader-worker/book')
        .catch((error: unknown) => {
          res.statusCode = 500
          res.end(error instanceof Error ? error.message : String(error))
          return null
        })
      if (loaded === null) {
        return
      }
      const handleBook: typeof HandleBook = loaded['handleBook']
      const response = await handleBook(
        new URL(req.url ?? '', 'http://localhost').searchParams.get('url'),
        (url, init) => fetch(url, init),
      )
      res.statusCode = response.status
      response.headers.forEach((value, name) => res.setHeader(name, value))
      const reader = response.body?.getReader()
      // The page went away before the end: the server of the book stops too
      res.on('close', () => {
        if (!res.writableEnded) {
          void reader?.cancel().catch(() => undefined)
        }
      })
      try {
        for (;;) {
          const next = await reader?.read()
          if (next === undefined || next.done) {
            break
          }
          res.write(next.value)
        }
        res.end()
      } catch {
        // Cut off past the limit, or the server of the book dropped
        res.destroy()
      }
    })
  },
})

// The Worker of the web release, for its sync and its books: the deployed
// one in a build (or `VITE_PROXY_URL`, as the RSS reader takes it), the
// dev server while developing
const PROD_WORKER_URL = 'https://reader-api.rinn7e.com'
const webWorkerOf = (command: 'build' | 'serve'): string => {
  const set = process.env['VITE_PROXY_URL']
  return set !== undefined && set !== ''
    ? set.replace(/\/$/, '')
    : command === 'build'
      ? PROD_WORKER_URL
      : ''
}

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
// once built. With `--mode web`, the web release instead: a site of its own
// (`dist/web/`, published at `/ebook/` by the Pages workflow), on relative
// paths so it works under any folder, with no Tauri around it (no content
// security policy of the window to check the sync server against)
export default defineConfig(({ command, mode }) => {
  const web = mode === 'web'
  const worker = webWorkerOf(command)
  return {
    root: 'src/renderer',
    ...(web ? { base: './' } : {}),
    plugins: [
      react(),
      tailwindcss(),
      devSync(),
      devVersion(),
      // Only the web release reads books through it
      ...(web ? [devBook()] : []),
    ],
    define: {
      'import.meta.env.VITE_SYNC_URL': JSON.stringify(
        web
          ? process.env['VITE_SYNC_URL'] || `${worker}/sync`
          : syncUrlChecked(command),
      ),
      'import.meta.env.VITE_WORKER_URL': JSON.stringify(web ? worker : ''),
      __APP_VERSION__: JSON.stringify(APP_VERSION),
      __APP_COMMIT__: JSON.stringify(APP_COMMIT),
      __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
    },
    // The errors of Rust stay on the terminal next to the ones of Vite
    clearScreen: false,
    server: {
      port: Number(process.env['EBOOK_READER_PORT'] ?? (web ? 5315 : 5311)),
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
      outDir: web ? '../../dist/web' : '../../out',
      emptyOutDir: true,
      // The webview of macOS 13 and later, and the browsers of the web
      // release since Safari 16
      target: 'safari16',
    },
  }
})
