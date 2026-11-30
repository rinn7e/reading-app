/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { sanitizeHtml } from '../src/html/sanitize'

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

describe('the chapter of a book', () => {
  const base = 'https://book.invalid/OEBPS/c1.xhtml'

  it('keeps its images from the book and the anchors of its contents', () => {
    const clean = sanitizeHtml(
      '<h2 id="part-2">Part 2</h2><img src="blob:file:///abc">',
      base,
      { book: true },
    )
    expect(clean).toContain('id="user-content-part-2"')
    expect(clean).toContain('src="blob:file:///abc"')
  })

  it('resolves its links to other chapters inside the book', () => {
    expect(
      sanitizeHtml('<a href="c2.xhtml#x">next</a>', base, { book: true }),
    ).toContain('href="https://book.invalid/OEBPS/c2.xhtml#x"')
  })

  it('stays as strict as ever for a feed', () => {
    const clean = sanitizeHtml('<h2 id="a">A</h2><img src="blob:x">', base)
    expect(clean).not.toContain('id=')
    expect(clean).not.toContain('blob:')
  })
})

describe('keeping a published page off the device and its network', () => {
  const PUBLIC = { allowLocal: false }

  it('drops images, posters and backgrounds at a private address', () => {
    const clean = sanitizeHtml(
      '<img src="http://localhost:8080/a.png" alt="A"><video poster="http://192.168.1.2/p.jpg" src="http://[::1]/v.mp4"></video><table background="http://printer.local/b.png"><tr><td>x</td></tr></table><img src="https://cdn.example/b.png">',
      BASE,
      PUBLIC,
    )
    expect(clean).not.toContain('localhost')
    expect(clean).not.toContain('192.168')
    expect(clean).not.toContain('::1')
    expect(clean).not.toContain('printer.local')
    expect(clean).toContain('alt="A"')
    expect(clean).toContain('src="https://cdn.example/b.png"')
  })

  it('drops a relative image of an article at a private address', () => {
    const clean = sanitizeHtml(
      '<img src="pic.png">',
      'http://10.0.0.2/post',
      PUBLIC,
    )
    expect(clean).toBe('<img loading="lazy" referrerpolicy="no-referrer">')
  })

  it('turns a link to a private address into plain text', () => {
    const clean = sanitizeHtml(
      '<p>See <a href="http://192.168.0.1/admin"><b>the router</b> <img src="http://192.168.0.1/i.png"></a> or <a href="https://example.com/">this</a>.</p>',
      BASE,
      PUBLIC,
    )
    expect(clean).toBe(
      '<p>See <b>the router</b> <img loading="lazy" referrerpolicy="no-referrer"> or <a href="https://example.com/" target="_blank" rel="noopener noreferrer">this</a>.</p>',
    )
  })

  it('drops them by default only on a published page', () => {
    const image = '<img src="http://192.168.0.1/i.png">'
    vi.stubGlobal('location', {
      protocol: 'https:',
      hostname: 'reader.example',
    })
    expect(sanitizeHtml(image, BASE)).not.toContain('192.168')
    vi.stubGlobal('location', { protocol: 'http:', hostname: 'localhost' })
    expect(sanitizeHtml(image, BASE)).toContain('192.168')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps local addresses on a page served locally', () => {
    const clean = sanitizeHtml(
      '<a href="http://localhost:5310/a">a</a><img src="http://localhost:5310/a.png">',
      BASE,
      { allowLocal: true },
    )
    expect(clean).toContain('href="http://localhost:5310/a"')
    expect(clean).toContain('src="http://localhost:5310/a.png"')
  })

  it('keeps the blob: images of a book, and refuses them elsewhere', () => {
    const image = '<img src="blob:http://localhost:5173/0b1c">'
    expect(
      sanitizeHtml(image, 'https://book.invalid/', {
        book: true,
        allowLocal: false,
      }),
    ).toContain('src="blob:http://localhost:5173/0b1c"')
    expect(sanitizeHtml(image, BASE, PUBLIC)).not.toContain('blob:')
    expect(
      sanitizeHtml('<a href="blob:http://localhost/1">x</a>', BASE, {
        book: true,
      }),
    ).not.toContain('blob:')
  })
})
