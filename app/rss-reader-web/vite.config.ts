/// <reference types="node" />
/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { handleSync, memoryStore } from 'rss-reader-worker/sync'
import { type Plugin, defineConfig } from 'vite'

// While developing, the dev server answers `/proxy?url=...` itself, the way
// the Cloudflare Worker of `worker/` does once deployed: most feeds send no
// CORS header, so a page cannot read them directly. Local only
const devProxy = (): Plugin => ({
  name: 'dev-feed-proxy',
  configureServer(server) {
    server.middlewares.use('/proxy', async (req, res) => {
      // The mark of an answer of the proxy, as the Worker sets it
      res.setHeader('X-Feed-Proxy', '1')
      const target = new URL(
        req.url ?? '',
        'http://localhost',
      ).searchParams.get('url')
      if (target === null || !/^https?:\/\//.test(target)) {
        res.statusCode = 400
        res.end('A url of http or https is needed')
        return
      }
      try {
        const upstream = await fetch(target, {
          headers: { 'User-Agent': 'rss-reader-dev' },
          redirect: 'follow',
        })
        res.statusCode = upstream.status
        // An error of the feed says so in words, as the Worker does, rather
        // than passing on the error page of the feed
        if (!upstream.ok) {
          res.end(`The feed answered ${upstream.status}`)
          return
        }
        res.setHeader(
          'Content-Type',
          upstream.headers.get('content-type') ?? 'text/plain',
        )
        res.end(Buffer.from(await upstream.arrayBuffer()))
      } catch (error) {
        res.statusCode = 502
        res.end(error instanceof Error ? error.message : String(error))
      }
    })
  },
})

// While developing, the dev server is the sync server too, under `/sync/`,
// with the handler of the Worker and its boxes kept in memory (gone on a
// restart). Local only
const devSync = (): Plugin => ({
  name: 'dev-sync',
  configureServer(server) {
    const store = memoryStore()
    server.middlewares.use('/sync', async (req, res) => {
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

// A build setting from the environment, none when unset or empty (a CI
// variable that is not set comes in empty)
const envOf = (name: string): string | undefined =>
  process.env[name] === '' ? undefined : process.env[name]

// Which Worker the page talks to while developing, for the feed proxy and
// sync: `WORKER=local` (the default: the dev server plays it, its sync
// boxes in memory) or `WORKER=prod` (the deployed one, which allows
// `http://localhost:5310`), as `pnpm dev` and `pnpm dev:prod` set it.
// `VITE_PROXY_URL`, set by a build, wins over both
const PROD_WORKER_URL = 'https://reader-api.rinn7e.com'
const workerUrlOf = (worker: string | undefined): string | undefined => {
  switch (worker) {
    case undefined:
    case 'local':
      return undefined
    case 'prod':
      return PROD_WORKER_URL
    default:
      throw new Error(`WORKER is local or prod, not ${worker}`)
  }
}

const PROXY_URL = envOf('VITE_PROXY_URL') ?? workerUrlOf(envOf('WORKER'))

// The release of this build (`package.json`) and its commit
const APP_VERSION = (
  JSON.parse(
    readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
  ) as {
    version: string
  }
).version
const commitOf = (): string | null => {
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}
const APP_COMMIT = commitOf()

// While developing, the dev server plays the Worker, so it says which
// release it is too, as the Worker does under `/version`. Local only
const devVersion = (): Plugin => ({
  name: 'dev-version',
  configureServer(server) {
    server.middlewares.use('/version', (_req, res) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(
        JSON.stringify({ version: `${APP_VERSION}-dev`, commit: APP_COMMIT }),
      )
    })
  },
})

export default defineConfig({
  // Relative paths, so the build works under the subpath of a GitHub Pages
  // site (`<owner>.github.io/<repo>/`)
  base: './',
  plugins: [react(), tailwindcss(), devProxy(), devSync(), devVersion()],
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __APP_COMMIT__: JSON.stringify(APP_COMMIT),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
    // The proxy for the feeds a page cannot read directly: the deployed
    // Worker in a build (`VITE_PROXY_URL`), the dev server while developing
    'import.meta.env.VITE_PROXY_URL': JSON.stringify(PROXY_URL ?? '/proxy'),
    // The sync server: `/sync` of the deployed Worker in a build, or
    // `VITE_SYNC_URL`; the dev server while developing
    'import.meta.env.VITE_SYNC_URL': JSON.stringify(
      envOf('VITE_SYNC_URL') ??
        (PROXY_URL === undefined
          ? '/sync'
          : `${PROXY_URL.replace(/\/$/, '')}/sync`),
    ),
  },
  test: {
    exclude: ['**/node_modules/**', '**/dist/**', '.claude/**'],
    environment: 'jsdom',
    // The prelude imports `fp-ts/lib/*` with no extension, which Node
    // cannot resolve outside Vite; the drawer of the overlays of the shared
    // layout imports the prelude, and its CSS
    server: {
      deps: {
        inline: ['fp-ts', '@rinn7e/tea-cup-prelude', '@rinn7e/tea-cup-drawer'],
      },
    },
  },
})
