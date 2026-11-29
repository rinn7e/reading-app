/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import DOMPurify from 'dompurify'

// The content of an article is HTML written by strangers. It is shown only
// through here: DOMPurify keeps the text, links, images, lists, quotes,
// code and tables, and drops scripts, styles, frames, forms and every event
// handler. Links and images are made absolute from the address of the
// article (`base`), links open in a new tab with no opener, and only http,
// https and mailto addresses stay

const SAFE_URL = /^(https?:|mailto:)/i

let currentBase = 'https://invalid/'

const absolute = (raw: string): string | null => {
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
      const url = absolute(raw)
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

export const sanitizeHtml = (html: string, base: string): string => {
  currentBase = base
  return DOMPurify.sanitize(html, {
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
    FORBID_ATTR: ['style', 'srcset', 'class', 'id'],
  })
}
