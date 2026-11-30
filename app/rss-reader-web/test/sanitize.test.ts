/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { describe, expect, it } from 'vitest'

import { sanitizeHtml } from '../src/common/html/sanitize'

const BASE = 'https://blog.example/posts/1'

describe('showing the content of an article', () => {
  it('drops scripts, handlers, styles and frames, and keeps the text', () => {
    const clean = sanitizeHtml(
      '<p onclick="steal()" style="color:red">Hi <script>alert(1)</script><b>there</b></p><iframe src="https://evil.example"></iframe><style>body{}</style>',
      BASE,
    )
    expect(clean).toBe('<p>Hi <b>there</b></p>')
  })

  it('makes links and images absolute, and links open in a new tab', () => {
    const clean = sanitizeHtml(
      '<a href="/about">About</a><img src="pic.png" alt="A">',
      BASE,
    )
    expect(clean).toContain('href="https://blog.example/about"')
    expect(clean).toContain('target="_blank"')
    expect(clean).toContain('rel="noopener noreferrer"')
    expect(clean).toContain('src="https://blog.example/posts/pic.png"')
  })

  it('drops links that are not http, https or mailto', () => {
    const clean = sanitizeHtml(
      '<a href="javascript:alert(1)">x</a><a href="data:text/html,hi">y</a><a href="mailto:a@b.example">z</a>',
      BASE,
    )
    expect(clean).not.toContain('javascript:')
    expect(clean).not.toContain('data:')
    expect(clean).toContain('href="mailto:a@b.example"')
  })
})
