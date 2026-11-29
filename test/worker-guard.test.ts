/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { describe, expect, it } from 'vitest'

import { allowedOrigins, isFeedLike, targetOf } from '../worker/guard'

describe('the feed proxy', () => {
  it('fetches only public http and https addresses on the usual ports', () => {
    expect(targetOf('https://example.com/feed.xml')).toBeInstanceOf(URL)
    expect(targetOf(null)).toBe('A url parameter is needed')
    expect(targetOf('file:///etc/passwd')).toBe('Only http and https addresses')
    expect(targetOf('http://example.com:8080/')).toBe('Only the usual ports')
    expect(targetOf('https://user:pw@example.com/')).toBe(
      'No credentials in the url',
    )
    for (const host of [
      'localhost',
      '127.0.0.1',
      '10.0.0.5',
      '192.168.1.1',
      '172.20.0.1',
      '169.254.169.254',
      '[::1]',
      'printer.local',
    ]) {
      expect(targetOf(`http://${host}/`)).toBe('Only public addresses')
    }
  })

  it('passes back feeds, and pages that point to one, nothing else', () => {
    expect(isFeedLike('<?xml version="1.0"?><rss version="2.0">')).toBe(true)
    expect(isFeedLike('\uFEFF<feed xmlns="http://www.w3.org/2005/Atom">')).toBe(
      true,
    )
    expect(isFeedLike('{"version":"https://jsonfeed.org/version/1.1"}')).toBe(
      true,
    )
    expect(
      isFeedLike(
        '<!doctype html><html><link rel="alternate" type="application/rss+xml" href="/f">',
      ),
    ).toBe(true)
    expect(isFeedLike('<!doctype html><html><body>a page</body></html>')).toBe(
      false,
    )
    expect(isFeedLike('GIF89a binary')).toBe(false)
  })

  it('reads the allowed origins of its setting', () => {
    expect(
      allowedOrigins(' https://a.example , http://localhost:5310,'),
    ).toEqual(['https://a.example', 'http://localhost:5310'])
    expect(allowedOrigins(undefined)).toEqual([])
  })
})
