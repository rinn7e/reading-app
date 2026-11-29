/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */

// Reading a feed: RSS 2.0, RSS 1.0 (RDF), Atom and JSON Feed, with the XML
// parser of the browser, no library. Everything read is text written by
// strangers: titles and summaries come out as plain text (never HTML), and a
// link is kept only when it is http or https

export interface ParsedItem {
  // What tells this item apart within its feed, the same on every fetch
  guid: string
  title: string
  link: string | null
  // Plain text, short
  summary: string
  // The whole text the feed gives, as HTML written by strangers: it is
  // shown only once sanitized (`sanitizeHtml`), never as it is
  content: string
  // Milliseconds since the epoch, when the feed says
  published: number | null
}

export interface ParsedFeed {
  title: string
  siteUrl: string | null
  items: ParsedItem[]
}

const SUMMARY_LENGTH = 280
// The most content kept for one item, in characters
const CONTENT_LENGTH = 200_000

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// Plain text as HTML, one paragraph per blank line
const textToHtml = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '')
    .map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`)
    .join('')

// The plain text of a piece of HTML (or of plain text), on one line
export const htmlToText = (html: string): string => {
  const text = new DOMParser().parseFromString(html, 'text/html').body
    .textContent
  return (text ?? '').replace(/\s+/g, ' ').trim()
}

const shorten = (text: string, length: number) =>
  text.length <= length ? text : `${text.slice(0, length - 1).trimEnd()}…`

// An absolute http or https address, or none: a relative link is read from
// the address of the feed, and any other scheme (`javascript:`, `data:`) is
// dropped
export const safeUrl = (raw: string | null, base: string): string | null => {
  if (raw === null || raw.trim() === '') {
    return null
  }
  try {
    const url = new URL(raw.trim(), base)
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.href
      : null
  } catch {
    return null
  }
}

// The name of a feed with no title: the host of its site, else of the feed,
// without `www.`
const fallbackTitle = (siteUrl: string | null, feedUrl: string): string => {
  try {
    return new URL(siteUrl ?? feedUrl).hostname.replace(/^www\./, '')
  } catch {
    return feedUrl
  }
}

const dateOf = (raw: string | null): number | null => {
  if (raw === null) {
    return null
  }
  const time = Date.parse(raw.trim())
  return Number.isNaN(time) ? null : time
}

// The children of an element with a local name, whatever their namespace
// (`content:encoded` is `encoded`, `dc:date` is `date`)
const childrenNamed = (parent: Element, name: string): Element[] =>
  Array.from(parent.children).filter((child) => child.localName === name)

const childText = (parent: Element, ...names: string[]): string | null => {
  for (const name of names) {
    const text = childrenNamed(parent, name)[0]?.textContent?.trim()
    if (text !== undefined && text !== '') {
      return text
    }
  }
  return null
}

// The content of an item as HTML: `content:encoded`, else Atom `content`
// (inline XHTML, HTML or text), else its description or summary
const contentOf = (element: Element): string => {
  const atom = childrenNamed(element, 'content')[0]
  const html =
    childText(element, 'encoded') ??
    (atom === undefined
      ? null
      : atom.getAttribute('type') === 'xhtml'
        ? Array.from(atom.children)
            .map((child) => new XMLSerializer().serializeToString(child))
            .join('')
        : atom.getAttribute('type') === 'text'
          ? textToHtml(atom.textContent ?? '')
          : (atom.textContent ?? null)) ??
    childText(element, 'description', 'summary') ??
    ''
  return html.slice(0, CONTENT_LENGTH)
}

const itemOf = (element: Element, link: string | null): ParsedItem => {
  const title = htmlToText(childText(element, 'title') ?? '')
  const summary = shorten(
    htmlToText(
      childText(element, 'description', 'summary', 'encoded', 'content') ?? '',
    ),
    SUMMARY_LENGTH,
  )
  return {
    guid: childText(element, 'guid', 'id') ?? link ?? title,
    title: title === '' ? (link ?? 'Untitled') : title,
    link,
    summary,
    content: contentOf(element),
    published: dateOf(
      childText(element, 'pubDate', 'published', 'updated', 'date'),
    ),
  }
}

// The address an Atom element points to: its alternate link, else its first
const atomLink = (element: Element, base: string): string | null => {
  const links = childrenNamed(element, 'link')
  const alternate =
    links.find(
      (link) => (link.getAttribute('rel') ?? 'alternate') === 'alternate',
    ) ?? links[0]
  return safeUrl(alternate?.getAttribute('href') ?? null, base)
}

const parseXmlFeed = (text: string, feedUrl: string): ParsedFeed | string => {
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length > 0) {
    return 'This address is not a feed'
  }
  const root = doc.documentElement
  if (root.localName === 'feed') {
    const siteUrl = atomLink(root, feedUrl)
    return {
      title:
        htmlToText(childText(root, 'title') ?? '') ||
        fallbackTitle(siteUrl, feedUrl),
      siteUrl,
      items: childrenNamed(root, 'entry').map((entry) =>
        itemOf(entry, atomLink(entry, feedUrl)),
      ),
    }
  }
  // RSS 2.0 keeps its items in the channel, RSS 1.0 next to it
  const channel =
    root.localName === 'rss' || root.localName === 'RDF'
      ? childrenNamed(root, 'channel')[0]
      : undefined
  if (channel === undefined) {
    return 'This address is not a feed'
  }
  const items = [
    ...childrenNamed(channel, 'item'),
    ...childrenNamed(root, 'item'),
  ]
  const siteUrl = safeUrl(childText(channel, 'link'), feedUrl)
  return {
    title:
      htmlToText(childText(channel, 'title') ?? '') ||
      fallbackTitle(siteUrl, feedUrl),
    siteUrl,
    items: items.map((item) =>
      itemOf(item, safeUrl(childText(item, 'link'), feedUrl)),
    ),
  }
}

const stringOf = (value: unknown): string | null =>
  typeof value === 'string' ? value : null

// JSON Feed (jsonfeed.org), read field by field: anything missing or of the
// wrong type is left out
const parseJsonFeed = (text: string, feedUrl: string): ParsedFeed | string => {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return 'This address is not a feed'
  }
  if (
    typeof json !== 'object' ||
    json === null ||
    !Array.isArray((json as { items?: unknown }).items)
  ) {
    return 'This address is not a feed'
  }
  const feed = json as Record<string, unknown> & { items: unknown[] }
  return {
    title:
      stringOf(feed.title)?.trim() ||
      fallbackTitle(safeUrl(stringOf(feed.home_page_url), feedUrl), feedUrl),
    siteUrl: safeUrl(stringOf(feed.home_page_url), feedUrl),
    items: feed.items.flatMap((raw): ParsedItem[] => {
      if (typeof raw !== 'object' || raw === null) {
        return []
      }
      const item = raw as Record<string, unknown>
      const link = safeUrl(stringOf(item.url), feedUrl)
      const title = htmlToText(stringOf(item.title) ?? '')
      return [
        {
          guid: stringOf(item.id) ?? link ?? title,
          title: title === '' ? (link ?? 'Untitled') : title,
          link,
          summary: shorten(
            htmlToText(
              stringOf(item.summary) ??
                stringOf(item.content_text) ??
                stringOf(item.content_html) ??
                '',
            ),
            SUMMARY_LENGTH,
          ),
          content: (
            stringOf(item.content_html) ??
            textToHtml(stringOf(item.content_text) ?? '')
          ).slice(0, CONTENT_LENGTH),
          published: dateOf(stringOf(item.date_published)),
        },
      ]
    }),
  }
}

// A feed from the text at `feedUrl`, or why it is not one
export const parseFeed = (
  text: string,
  feedUrl: string,
): ParsedFeed | string =>
  text.trimStart().startsWith('{')
    ? parseJsonFeed(text, feedUrl)
    : parseXmlFeed(text, feedUrl)

const FEED_TYPES = [
  'application/rss+xml',
  'application/atom+xml',
  'application/feed+json',
  'application/json',
  'application/xml',
  'text/xml',
]

// The feeds a web page points to (`<link rel="alternate" type=...>`), so a
// site address can be added as well as the address of its feed
export const discoverFeeds = (html: string, pageUrl: string): string[] =>
  Array.from(
    new DOMParser()
      .parseFromString(html, 'text/html')
      .querySelectorAll('link[rel~="alternate"][href]'),
  )
    .filter((link) =>
      FEED_TYPES.includes((link.getAttribute('type') ?? '').toLowerCase()),
    )
    .flatMap((link) => {
      const url = safeUrl(link.getAttribute('href'), pageUrl)
      return url === null ? [] : [url]
    })
