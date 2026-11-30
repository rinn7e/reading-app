/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import DOMPurify from 'dompurify'

import { isPrivateUrl, servedLocally } from './address'

// The content of an article is HTML written by strangers. It is shown only
// through here: DOMPurify keeps the text, links, images, lists, quotes,
// code and tables, and drops scripts, styles, frames, forms and every event
// handler. Links and images are made absolute from the address of the
// article (`base`), links open in a new tab with no opener, and only http,
// https and mailto addresses stay. A book (`book`) also keeps its images
// as `blob:` addresses, made by the app from the bytes of the book, and the
// ids its table of contents points at, prefixed (`user-content-`) so they
// cannot clash with the page.
//
// Served from a public host, the page also does not reach the device or its
// network through an address of an article that names them
// (`isPrivateUrl`): an image, a video poster or a background at such an
// address is dropped, and a link to one becomes
// plain text. Served locally (the dev server, `servedLocally`), they stay

const SAFE_URL = /^(https?:|mailto:)/i

// The attributes that make the browser load an address (`srcset` is
// forbidden below), and the one that links to an address
const RESOURCE_ATTRIBUTES = ['src', 'poster', 'background'] as const
type UrlAttribute = (typeof RESOURCE_ATTRIBUTES)[number] | 'href'

export interface SanitizeOptions {
  book?: boolean
  // Whether addresses of the device or its network may stay; by default,
  // only when the page itself is served locally
  allowLocal?: boolean
}

let currentBase = 'https://invalid/'
let currentOptions: SanitizeOptions = {}
let allowLocal = false
// The links to a private host of the content being sanitized, turned into
// plain text once DOMPurify has walked their children too
let privateLinks: Element[] = []

const absolute = (raw: string, attribute: UrlAttribute): URL | null => {
  try {
    const url = new URL(raw, currentBase)
    if (url.protocol === 'blob:') {
      return currentOptions.book === true && attribute === 'src' ? url : null
    }
    return SAFE_URL.test(url.protocol) ? url : null
  } catch {
    return null
  }
}

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  for (const attribute of [...RESOURCE_ATTRIBUTES, 'href'] as const) {
    const raw = node.getAttribute(attribute)
    if (raw !== null) {
      const url = absolute(raw, attribute)
      if (url === null || (!allowLocal && isPrivateUrl(url))) {
        node.removeAttribute(attribute)
        if (url !== null && attribute === 'href' && node.tagName === 'A') {
          privateLinks.push(node)
        }
      } else {
        node.setAttribute(attribute, url.href)
      }
    }
  }
  if (node.tagName === 'A' && node.hasAttribute('href')) {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  }
  if (node.tagName === 'IMG') {
    node.setAttribute('loading', 'lazy')
    node.setAttribute('referrerpolicy', 'no-referrer')
  }
})

export const sanitizeHtml = (
  html: string,
  base: string,
  options: SanitizeOptions = {},
): string => {
  currentBase = base
  currentOptions = options
  allowLocal = options.allowLocal ?? servedLocally()
  privateLinks = []
  const body = DOMPurify.sanitize(html, {
    RETURN_DOM: true,
    ...(options.book === true
      ? {
          SANITIZE_NAMED_PROPS: true,
          // The schemes DOMPurify lets through, and `blob:`; the hook above
          // keeps it on images only
          ALLOWED_URI_REGEXP:
            /^(?:(?:https?|mailto|blob):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
        }
      : {}),
    FORBID_TAGS: [
      'style',
      'form',
      'input',
      'button',
      'select',
      'textarea',
      'iframe',
      'object',
      'embed',
      'svg',
      'math',
    ],
    FORBID_ATTR: [
      'style',
      'srcset',
      'class',
      ...(options.book === true ? [] : ['id']),
    ],
  })
  for (const link of privateLinks) {
    link.replaceWith(...link.childNodes)
  }
  privateLinks = []
  return body.innerHTML
}
