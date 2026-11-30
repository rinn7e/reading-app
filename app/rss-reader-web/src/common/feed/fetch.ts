/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { type ParsedFeed, discoverFeeds, parseFeed } from './parse'

// Fetching a feed. A page may read a feed of another site only when that
// site sends a CORS header, which most feeds do not: a feed is fetched
// directly first, and through the proxy (the Worker of `worker/`, or the dev
// server) when the browser blocks it. The proxy sees the address of the
// feed, nothing else

export interface FetchDeps {
  fetch: typeof fetch
  // `<proxy>?url=<feed>` fetches a feed for the page
  proxyUrl: string
}

export const defaultDeps = (): FetchDeps => ({
  fetch: (input, init) => window.fetch(input, init),
  proxyUrl: import.meta.env.VITE_PROXY_URL,
})

const textOf = async (response: Response, url: string): Promise<string> => {
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`)
  }
  return response.text()
}

// The text at an address. A blocked request (CORS) throws a `TypeError`
// before any answer, and goes through the proxy; an answer that is an error
// (404) is the answer
export const fetchText = async (
  url: string,
  deps: FetchDeps,
): Promise<string> => {
  let direct: Response
  try {
    direct = await deps.fetch(url, { credentials: 'omit' })
  } catch {
    const proxied = await deps.fetch(
      `${deps.proxyUrl}?url=${encodeURIComponent(url)}`,
      { credentials: 'omit' },
    )
    return textOf(proxied, url)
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
  const found = discoverFeeds(text, url)[0]
  if (found === undefined) {
    throw new Error('No feed found at this address')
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
