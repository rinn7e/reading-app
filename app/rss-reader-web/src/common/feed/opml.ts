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
  // The name of its folder, none for a feed at the top
  folder: string | null
}

// The name of an outline: its title, else its text (NetNewsWire writes both;
// another reader may leave one empty)
const nameOf = (outline: Element): string =>
  outline.getAttribute('title')?.trim() ||
  outline.getAttribute('text')?.trim() ||
  ''

// The folder of a feed: the outline with a name at the top above it, since
// folders have one level, so a folder nested deeper goes into the one at the
// top. None for a feed at the top, or under outlines with no name
const folderOf = (outline: Element): string | null => {
  const ancestors: Element[] = []
  for (
    let parent = outline.parentElement;
    parent !== null && parent.localName === 'outline';
    parent = parent.parentElement
  ) {
    ancestors.push(parent)
  }
  // An outline of a feed is never a folder, even with outlines inside it
  const names = ancestors
    .filter((ancestor) => !ancestor.hasAttribute('xmlUrl'))
    .map(nameOf)
    .filter((name) => name !== '')
  return names[names.length - 1] ?? null
}

// The feeds of an OPML file, each once and in its folder; or why the file
// cannot be read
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
      return [{ url, title: nameOf(outline) || url, folder: folderOf(outline) }]
    },
  )
}

const escapeXml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const feedLine = (indent: string, { url, title }: Subscription) =>
  `${indent}<outline type="rss" text="${escapeXml(title)}" title="${escapeXml(title)}" xmlUrl="${escapeXml(url)}"/>`

// An OPML file of the feeds, which any reader can import: the feeds of a
// folder inside its outline, the folders first (by name, as given), then
// the feeds in none
export const toOpml = (
  subscriptions: Subscription[],
  title = 'R7E RSS Reader subscriptions',
): string => {
  const folders = [
    ...new Set(
      subscriptions.flatMap(({ folder }) => (folder === null ? [] : [folder])),
    ),
  ]
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    `  <head><title>${escapeXml(title)}</title></head>`,
    '  <body>',
    ...folders.flatMap((folder) => [
      `    <outline text="${escapeXml(folder)}" title="${escapeXml(folder)}">`,
      ...subscriptions
        .filter((subscription) => subscription.folder === folder)
        .map((subscription) => feedLine('      ', subscription)),
      '    </outline>',
    ]),
    ...subscriptions
      .filter((subscription) => subscription.folder === null)
      .map((subscription) => feedLine('    ', subscription)),
    '  </body>',
    '</opml>',
    '',
  ].join('\n')
}
