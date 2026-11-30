/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import DOMPurify from 'dompurify'

// The content of an article is HTML written by strangers. It is shown only
// through here: DOMPurify keeps the text, links, images, lists, quotes,
// code and tables, and drops scripts, styles, frames, forms and every event
// handler. Links and images are made absolute from the address of the
// article (`base`), links open in a new tab with no opener, and only http,
// https and mailto addresses stay. A book (`book`) also keeps its images
// as `blob:` addresses, made by the app from the bytes of the book, and the
// ids its table of contents points at, prefixed (`user-content-`) so they
// cannot clash with the page

const SAFE_URL = /^(https?:|mailto:)/i

export interface SanitizeOptions {
  book?: boolean
}

let currentBase = 'https://invalid/'
let currentOptions: SanitizeOptions = {}

const absolute = (raw: string, attribute: 'href' | 'src'): string | null => {
  if (currentOptions.book === true && attribute === 'src') {
    if (raw.startsWith('blob:')) {
      return raw
    }
  }
  try {
    const url = new URL(raw, currentBase)
    return SAFE_URL.test(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  for (const attribute of ['href', 'src'] as const) {
    const raw = node.getAttribute(attribute)
    if (raw !== null) {
      const url = absolute(raw, attribute)
      if (url === null) {
        node.removeAttribute(attribute)
      } else {
        node.setAttribute(attribute, url)
      }
    }
  }
  if (node.tagName === 'A') {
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
  return DOMPurify.sanitize(html, {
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
}
