/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { safeUrl } from './parse'

// OPML, the file every reader exports its subscriptions as (NetNewsWire:
// File, Export Subscriptions), to move feeds in and out

export interface Subscription {
  url: string
  title: string
}

// The feeds of an OPML file, folders included (flattened), each once; or
// why the file cannot be read
export const parseOpml = (text: string): Subscription[] | string => {
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (
    doc.getElementsByTagName('parsererror').length > 0 ||
    doc.documentElement.localName !== 'opml'
  ) {
    return 'This file is not an OPML file'
  }
  const seen = new Set<string>()
  return Array.from(doc.querySelectorAll('outline[xmlUrl]')).flatMap(
    (outline): Subscription[] => {
      const url = safeUrl(outline.getAttribute('xmlUrl'), 'https://invalid/')
      if (url === null || seen.has(url)) {
        return []
      }
      seen.add(url)
      const title =
        outline.getAttribute('title') ?? outline.getAttribute('text') ?? url
      return [{ url, title: title.trim() || url }]
    },
  )
}

const escapeXml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

// An OPML file of the feeds, which any reader can import
export const toOpml = (
  subscriptions: Subscription[],
  title = 'RSS Reader subscriptions',
): string =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    `  <head><title>${escapeXml(title)}</title></head>`,
    '  <body>',
    ...subscriptions.map(
      ({ url, title }) =>
        `    <outline type="rss" text="${escapeXml(title)}" title="${escapeXml(title)}" xmlUrl="${escapeXml(url)}"/>`,
    ),
    '  </body>',
    '</opml>',
    '',
  ].join('\n')
