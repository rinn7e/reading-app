/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isPrivateUrl, servedLocally } from 'reader-ui/html/address'

import { type ParsedFeed, discoverFeeds, parseFeed } from './parse'

// Fetching a feed. A page may read a feed of another site only when that
// site sends a CORS header, which most feeds do not: a feed is fetched
// directly first, and through the proxy (the Worker of `app/rss-reader-worker`,
// or the dev server) when the browser blocks it. The proxy sees the address
// of the feed, nothing else. A page served from a public host does not fetch
// a feed at an address that names the device or its network
// (`isPrivateUrl`), neither directly nor through the proxy, which refuses
// them too

// The header the proxy sets on each of its answers. Where no proxy is
// deployed (the published site before its Worker), the proxy address still
// answers, with a page of the host (a 404): without this header, that answer
// is no answer of the proxy, so it is not taken for the answer of the feed
export const PROXY_HEADER = 'X-Feed-Proxy'

export const PROXY_UNREACHABLE =
  'This feed does not let other sites read it, and the feed proxy that reads it for the app cannot be reached here'

export const LOCAL_FEED =
  'This feed is at an address of this device or its network, which the published reader does not reach. Run the reader locally to follow it'

export interface FetchDeps {
  fetch: typeof fetch
  // `<proxy>?url=<feed>` fetches a feed for the page
  proxyUrl: string
  // Whether feeds of the device or its network may be fetched: only when
  // the page itself is served locally (the dev server)
  allowLocal: boolean
}

export const defaultDeps = (): FetchDeps => ({
  fetch: (input, init) => window.fetch(input, init),
  proxyUrl: import.meta.env.VITE_PROXY_URL,
  allowLocal: servedLocally(),
})

// Whether an address may be fetched from this page: not one of the device
// or its network, unless the page is served locally. It is read as `fetch`
// reads it, against the page, so `//192.168.1.1/feed` counts too
const isReachable = (url: string, deps: FetchDeps): boolean => {
  if (deps.allowLocal) {
    return true
  }
  try {
    return !isPrivateUrl(new URL(url, globalThis.location?.href))
  } catch {
    return true
  }
}

const textOf = async (response: Response, url: string): Promise<string> => {
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`)
  }
  return response.text()
}

// The text of a feed through the proxy. An error the proxy answers says
// what went wrong (the feed answered 404, the address is not a feed); no
// answer of the proxy means there is no proxy to ask
const fetchThroughProxy = async (
  url: string,
  deps: FetchDeps,
): Promise<string> => {
  const proxied = await deps
    .fetch(`${deps.proxyUrl}?url=${encodeURIComponent(url)}`, {
      credentials: 'omit',
    })
    .catch(() => null)
  if (proxied === null || !proxied.headers.has(PROXY_HEADER)) {
    throw new Error(PROXY_UNREACHABLE)
  }
  if (!proxied.ok) {
    const reason = (await proxied.text()).trim()
    throw new Error(
      reason === '' ? `${url} answered ${proxied.status}` : reason,
    )
  }
  return proxied.text()
}

// The text at an address. A blocked request (CORS) throws a `TypeError`
// before any answer, and goes through the proxy; an answer that is an error
// (404) is the answer. An address that names the device or its network is
// refused on a public page before any request
export const fetchText = async (
  url: string,
  deps: FetchDeps,
): Promise<string> => {
  if (!isReachable(url, deps)) {
    throw new Error(LOCAL_FEED)
  }
  let direct: Response
  try {
    direct = await deps.fetch(url, { credentials: 'omit' })
  } catch {
    return fetchThroughProxy(url, deps)
  }
  return textOf(direct, url)
}

export interface LoadedFeed {
  // The address of the feed itself: the one asked, or the feed its page
  // points to
  url: string
  feed: ParsedFeed
}

// A feed from its address, or from the address of a site that points to
// its feed
export const loadFeed = async (
  url: string,
  deps: FetchDeps,
): Promise<LoadedFeed> => {
  const text = await fetchText(url, deps)
  const parsed = parseFeed(text, url)
  if (typeof parsed !== 'string') {
    return { url, feed: parsed }
  }
  // A site may point to a feed of the network it was written on: the first
  // feed this page may reach is followed
  const candidates = discoverFeeds(text, url)
  const found = candidates.find((candidate) => isReachable(candidate, deps))
  if (found === undefined) {
    throw new Error(
      candidates.length === 0 ? 'No feed found at this address' : LOCAL_FEED,
    )
  }
  const feed = parseFeed(await fetchText(found, deps), found)
  if (typeof feed === 'string') {
    throw new Error(feed)
  }
  return { url: found, feed }
}

// What the user typed as an address: `example.com` is `https://example.com`
export const normalizeAddress = (typed: string): string | null => {
  const trimmed = typed.trim()
  if (trimmed === '') {
    return null
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`
  try {
    const url = new URL(withScheme)
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.href
      : null
  } catch {
    return null
  }
}
