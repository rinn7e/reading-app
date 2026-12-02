/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { DEAD_HEADER, SIZE_HEADER, handleBook, noStoreFetch } from './book'
import { allowedOrigins, isFeedLike, targetOf } from './guard'
import { type D1Like, d1Store, handleSync } from './sync'

// The feed proxy, a Cloudflare Worker: `GET /?url=<feed>` fetches a feed for
// the reader, which most feeds do not let a page read itself (CORS). It
// answers only the origins of `ALLOWED_ORIGINS`, fetches only public
// addresses, passes back only feeds, and keeps each one 10 minutes in the
// cache, so a popular feed costs one fetch for everyone. It is also the
// sync server, under `/sync/<id>` (`worker/sync.ts`), its sealed boxes kept
// in D1 (the `SYNC_DB` binding), streams EPUB books to the web release of
// the ebook reader under `/book?url=` (`worker/book.ts`), keeping none, and
// says which release it runs under `/version`. Deploy: see the README

interface Env {
  // The sites of the reader, comma separated, e.g.
  // `https://rinn7e.github.io,http://localhost:5310`
  ALLOWED_ORIGINS?: string
  // The D1 database of the sync server; without it, sync answers 503
  SYNC_DB?: D1Like
  // The release and commit deployed, set by `pnpm run deploy`
  VERSION?: string
  COMMIT?: string
}

const CACHE_SECONDS = 600
const TIMEOUT_MS = 10_000
const MAX_BYTES = 5 * 1024 * 1024
const MAX_REDIRECTS = 5

// The CORS headers of an answer to an allowed origin
const withOrigin = (response: Response, origin: string): Response => {
  const headers = new Headers(response.headers)
  headers.set('Access-Control-Allow-Origin', origin)
  headers.set('Vary', 'Origin')
  return new Response(response.body, { status: response.status, headers })
}

// Marks each answer of the proxy, so the reader tells it from the answer
// of a host where no proxy is deployed (`PROXY_HEADER` in the fetching code
// of the reader), and lets the page read the mark (CORS)
const PROXY_MARK = {
  'X-Feed-Proxy': '1',
  'Access-Control-Expose-Headers': 'X-Feed-Proxy',
}

const answer = (status: number, body: string, origin: string | null) =>
  new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      ...(origin === null
        ? {}
        : { 'Access-Control-Allow-Origin': origin, ...PROXY_MARK }),
      Vary: 'Origin',
    },
  })

// The body of an answer, refused past `MAX_BYTES`
const readCapped = async (response: Response): Promise<string> => {
  const reader = response.body?.getReader()
  if (reader === undefined) {
    return ''
  }
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    size += value.byteLength
    if (size > MAX_BYTES) {
      await reader.cancel()
      throw new Error('The feed is too big')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(bytes)
}

// Follows redirects itself, checking each address on the way
const fetchPublic = async (
  start: URL,
  signal: AbortSignal,
): Promise<Response> => {
  let url = start
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(url.href, {
      redirect: 'manual',
      signal,
      headers: {
        'User-Agent':
          'rss-reader-proxy (+https://github.com/rinn7e/reading-app)',
        Accept:
          'application/rss+xml, application/atom+xml, application/feed+json, application/xml;q=0.9, text/html;q=0.5, */*;q=0.1',
      },
    })
    const location = response.headers.get('location')
    if (response.status < 300 || response.status >= 400 || location === null) {
      return response
    }
    const next = targetOf(new URL(location, url).href)
    if (typeof next === 'string') {
      throw new Error(`Redirected to a refused address: ${next}`)
    }
    url = next
  }
  throw new Error('Too many redirects')
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin')
    const allowed =
      origin !== null && allowedOrigins(env.ALLOWED_ORIGINS).includes(origin)
    if (!allowed) {
      return answer(403, 'This proxy only serves the reader', null)
    }
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods': 'GET, PUT, DELETE',
          'Access-Control-Allow-Headers': 'Content-Type, X-Sync-Token',
          'Access-Control-Max-Age': '86400',
          Vary: 'Origin',
        },
      })
    }
    const path = new URL(request.url).pathname
    // Which release is deployed, shown in the settings of the reader
    if (path === '/version') {
      return new Response(
        JSON.stringify({
          version: env.VERSION ?? null,
          commit: env.COMMIT ?? null,
        }),
        {
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Access-Control-Allow-Origin': origin,
            Vary: 'Origin',
          },
        },
      )
    }
    if (path.startsWith('/sync/')) {
      return env.SYNC_DB === undefined
        ? answer(503, 'Sync is not set up on this server', origin)
        : withOrigin(
            await handleSync(
              request,
              path.slice('/sync/'.length),
              d1Store(env.SYNC_DB),
              Date.now(),
            ),
            origin,
          )
    }
    if (request.method !== 'GET') {
      return answer(405, 'Only GET', origin)
    }
    if (path === '/book') {
      const book = withOrigin(
        await handleBook(
          new URL(request.url).searchParams.get('url'),
          noStoreFetch,
        ),
        origin,
      )
      book.headers.set(
        'Access-Control-Expose-Headers',
        `${SIZE_HEADER}, ${DEAD_HEADER}`,
      )
      return book
    }
    const target = targetOf(new URL(request.url).searchParams.get('url'))
    if (typeof target === 'string') {
      return answer(400, target, origin)
    }

    const cache = await caches.open('feeds')
    const cacheKey = new Request(
      `https://feed-cache.invalid/?url=${encodeURIComponent(target.href)}`,
    )
    const cached = await cache.match(cacheKey)
    if (cached !== undefined) {
      const body = await cached.text()
      return new Response(body, {
        headers: {
          'Content-Type': cached.headers.get('Content-Type') ?? 'text/xml',
          'Access-Control-Allow-Origin': origin,
          ...PROXY_MARK,
          Vary: 'Origin',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
    try {
      const upstream = await fetchPublic(target, controller.signal)
      if (!upstream.ok) {
        return answer(
          upstream.status,
          `The feed answered ${upstream.status}`,
          origin,
        )
      }
      const text = await readCapped(upstream)
      if (!isFeedLike(text)) {
        return answer(422, 'This address is not a feed', origin)
      }
      const contentType = /json/i.test(
        upstream.headers.get('Content-Type') ?? '',
      )
        ? 'application/json; charset=utf-8'
        : /html/i.test(upstream.headers.get('Content-Type') ?? '')
          ? 'text/html; charset=utf-8'
          : 'text/xml; charset=utf-8'
      await cache.put(
        cacheKey,
        new Response(text, {
          headers: {
            'Content-Type': contentType,
            'Cache-Control': `public, max-age=${CACHE_SECONDS}`,
          },
        }),
      )
      return new Response(text, {
        headers: {
          'Content-Type': contentType,
          'Access-Control-Allow-Origin': origin,
          ...PROXY_MARK,
          Vary: 'Origin',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    } catch (error) {
      return answer(
        502,
        error instanceof Error ? error.message : String(error),
        origin,
      )
    } finally {
      clearTimeout(timer)
    }
  },
}
