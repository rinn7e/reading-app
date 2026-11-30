/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isPrivateHost } from 'reader-ui/html/address'

// What the feed proxy agrees to fetch and to pass back. A public "fetch any
// address" service gets abused, so it fetches only public http or https
// addresses and passes back only feeds, or pages that point to a feed (for
// adding a site by its address). Which hosts are private is decided by the
// rules the page uses too (`isPrivateHost` of the shared reader)

// The address to fetch, or why not: http or https on its usual port, to a
// public host
export const targetOf = (raw: string | null): URL | string => {
  if (raw === null) {
    return 'A url parameter is needed'
  }
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return 'The url cannot be read'
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return 'Only http and https addresses'
  }
  if (url.port !== '' && url.port !== '80' && url.port !== '443') {
    return 'Only the usual ports'
  }
  if (url.username !== '' || url.password !== '') {
    return 'No credentials in the url'
  }
  if (isPrivateHost(url.hostname)) {
    return 'Only public addresses'
  }
  return url
}

const FEED_LINK = /application\/(rss\+xml|atom\+xml|feed\+json)/i

// Whether a fetched text is a feed (RSS, Atom, RSS 1.0, JSON Feed), or a
// page that points to one
export const isFeedLike = (text: string): boolean => {
  const start = text
    .replace(/^\uFEFF/, '')
    .trimStart()
    .slice(0, 2048)
  if (start.startsWith('{')) {
    return /jsonfeed\.org/i.test(start) || /"items"\s*:/.test(text)
  }
  if (!start.startsWith('<')) {
    return false
  }
  if (/<(rss|feed|rdf:RDF)[\s>]/i.test(text.slice(0, 8192))) {
    return true
  }
  return /<html[\s>]/i.test(start) && FEED_LINK.test(text)
}

// The origins that may use the proxy, from the comma separated setting
export const allowedOrigins = (setting: string | undefined): string[] =>
  (setting ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin !== '')
