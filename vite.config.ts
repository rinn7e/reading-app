/// <reference types="node" />
/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { type Plugin, defineConfig } from 'vite'

// While developing, the dev server answers `/proxy?url=...` itself, the way
// the Cloudflare Worker of `worker/` does once deployed: most feeds send no
// CORS header, so a page cannot read them directly. Local only
const devProxy = (): Plugin => ({
  name: 'dev-feed-proxy',
  configureServer(server) {
    server.middlewares.use('/proxy', async (req, res) => {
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

export default defineConfig({
  // Relative paths, so the build works under the subpath of a GitHub Pages
  // site (`<owner>.github.io/<repo>/`)
  base: './',
  plugins: [react(), tailwindcss(), devProxy()],
  define: {
    // The proxy for the feeds a page cannot read directly: the deployed
    // Worker in a build (`VITE_PROXY_URL`), the dev server while developing
    'import.meta.env.VITE_PROXY_URL': JSON.stringify(
      process.env.VITE_PROXY_URL ?? '/proxy',
    ),
  },
  test: {
    exclude: ['**/node_modules/**', '**/dist/**', '.claude/**'],
    environment: 'jsdom',
    server: { deps: { inline: ['fp-ts'] } },
  },
})
