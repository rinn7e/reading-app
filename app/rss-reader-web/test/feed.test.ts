/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import {
  type FetchDeps,
  PROXY_HEADER,
  PROXY_UNREACHABLE,
  fetchText,
  loadFeed,
  normalizeAddress,
} from '../src/common/feed/fetch'
import { parseOpml, toOpml } from '../src/common/feed/opml'
import { discoverFeeds, parseFeed } from '../src/common/feed/parse'

const RSS = `<?xml version="1.0"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>Example &amp; Co</title>
    <link>https://example.com/</link>
    <item>
      <title>First &lt;b&gt;post&lt;/b&gt;</title>
      <link>/posts/1</link>
      <guid>post-1</guid>
      <pubDate>Tue, 10 Nov 2026 08:00:00 GMT</pubDate>
      <description>&lt;p&gt;Hello &lt;script&gt;alert(1)&lt;/script&gt;world&lt;/p&gt;</description>
    </item>
    <item>
      <title>Bad link</title>
      <link>javascript:alert(1)</link>
    </item>
  </channel>
</rss>`

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Atom blog</title>
  <link rel="self" href="https://blog.example/feed.xml"/>
  <link rel="alternate" href="https://blog.example/"/>
  <entry>
    <title type="html">An &amp;amp; entry</title>
    <id>urn:uuid:1</id>
    <link rel="alternate" href="https://blog.example/entry"/>
    <published>2026-11-01T10:00:00Z</published>
    <summary>Short summary</summary>
  </entry>
</feed>`

const RDF = `<?xml version="1.0"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel><title>RDF feed</title><link>https://rdf.example/</link></channel>
  <item><title>RDF item</title><link>https://rdf.example/1</link><dc:date>2026-10-01T00:00:00Z</dc:date></item>
</rdf:RDF>`

const JSON_FEED = JSON.stringify({
  version: 'https://jsonfeed.org/version/1.1',
  title: 'JSON blog',
  home_page_url: 'https://json.example/',
  items: [
    {
      id: 'a',
      url: 'https://json.example/a',
      title: 'JSON item',
      content_html: '<p>Body</p>',
      date_published: '2026-09-01T00:00:00Z',
    },
    'not an item',
  ],
})

describe('reading a feed', () => {
  it('reads RSS 2.0, as plain text with safe absolute links', () => {
    const feed = parseFeed(RSS, 'https://example.com/feed.xml')
    if (typeof feed === 'string') throw new Error(feed)
    expect(feed.title).toBe('Example & Co')
    expect(feed.siteUrl).toBe('https://example.com/')
    expect(feed.items[0]).toEqual({
      guid: 'post-1',
      title: 'First post',
      link: 'https://example.com/posts/1',
      summary: 'Hello alert(1)world',
      // Kept as the feed gave it: it is shown only once sanitized
      content: '<p>Hello <script>alert(1)</script>world</p>',
      published: Date.parse('2026-11-10T08:00:00Z'),
    })
    // A `javascript:` link is dropped
    expect(feed.items[1]?.link).toBeNull()
  })

  it('reads Atom, with its alternate links', () => {
    const feed = parseFeed(ATOM, 'https://blog.example/feed.xml')
    if (typeof feed === 'string') throw new Error(feed)
    expect(feed.title).toBe('Atom blog')
    expect(feed.siteUrl).toBe('https://blog.example/')
    expect(feed.items[0]).toMatchObject({
      guid: 'urn:uuid:1',
      title: 'An & entry',
      link: 'https://blog.example/entry',
      summary: 'Short summary',
      published: Date.parse('2026-11-01T10:00:00Z'),
    })
  })

  it('reads RSS 1.0 and JSON Feed', () => {
    const rdf = parseFeed(RDF, 'https://rdf.example/rss')
    if (typeof rdf === 'string') throw new Error(rdf)
    expect(rdf.items.map((item) => item.title)).toEqual(['RDF item'])
    expect(rdf.items[0]?.published).toBe(Date.parse('2026-10-01T00:00:00Z'))
    const json = parseFeed(JSON_FEED, 'https://json.example/feed.json')
    if (typeof json === 'string') throw new Error(json)
    expect(json.items).toEqual([
      {
        guid: 'a',
        title: 'JSON item',
        link: 'https://json.example/a',
        summary: 'Body',
        content: '<p>Body</p>',
        published: Date.parse('2026-09-01T00:00:00Z'),
      },
    ])
  })

  it('keeps the content of Atom as HTML, inline XHTML or text', () => {
    const atom = (content: string) =>
      parseFeed(
        `<feed xmlns="http://www.w3.org/2005/Atom"><title>T</title><entry><id>1</id><title>E</title>${content}</entry></feed>`,
        'https://x.example/feed',
      )
    const contentOf = (content: string) => {
      const feed = atom(content)
      if (typeof feed === 'string') throw new Error(feed)
      return feed.items[0]?.content
    }
    expect(
      contentOf('<content type="html">&lt;b&gt;bold&lt;/b&gt;</content>'),
    ).toBe('<b>bold</b>')
    expect(
      contentOf(
        '<content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>Inline</p></div></content>',
      ),
    ).toContain('<p>Inline</p>')
    expect(contentOf('<content type="text">a &lt; b\n\nnext</content>')).toBe(
      '<p>a &lt; b</p><p>next</p>',
    )
  })

  it('names a feed with no title after its site', () => {
    const feed = parseFeed(
      '<rss version="2.0"><channel><title></title><link>https://www.site.example/</link></channel></rss>',
      'https://www.site.example/feed/',
    )
    if (typeof feed === 'string') throw new Error(feed)
    expect(feed.title).toBe('site.example')
  })

  it('says when a text is not a feed', () => {
    expect(parseFeed('<html><body>hi</body></html>', 'https://x/')).toBe(
      'This address is not a feed',
    )
    expect(parseFeed('{"oops": 1}', 'https://x/')).toBe(
      'This address is not a feed',
    )
  })

  it('finds the feeds a web page points to', () => {
    const page = `<html><head>
      <link rel="alternate" type="application/rss+xml" href="/feed.xml">
      <link rel="alternate" type="text/html" href="/fr">
      <link rel="stylesheet" href="/a.css">
    </head></html>`
    expect(discoverFeeds(page, 'https://site.example/blog/')).toEqual([
      'https://site.example/feed.xml',
    ])
  })
})

const PROXY = 'https://proxy.example/'

// A fetch that answers from a table of addresses, or fails like a request
// the browser blocks. Answers from the proxy carry its mark, unless no proxy
// is deployed (`proxyDeployed`)
const fakeFetch =
  (
    answers: Record<string, string>,
    blocked: string[] = [],
    proxyDeployed = true,
  ): typeof fetch =>
  async (input) => {
    const url = String(input)
    if (blocked.includes(url)) {
      throw new TypeError('Failed to fetch')
    }
    const body = answers[url]
    const headers: Record<string, string> =
      proxyDeployed && url.startsWith(PROXY) ? { [PROXY_HEADER]: '1' } : {}
    return body === undefined
      ? new Response(
          url.startsWith(PROXY) ? 'The feed answered 404' : 'missing',
          {
            status: 404,
            headers,
          },
        )
      : new Response(body, { status: 200, headers })
  }

const deps = (fetchFn: typeof fetch): FetchDeps => ({
  fetch: fetchFn,
  proxyUrl: PROXY,
})

describe('fetching a feed', () => {
  it('goes through the proxy only when the browser blocks the feed', async () => {
    const feed = 'https://blocked.example/feed.xml'
    const proxied = `https://proxy.example/?url=${encodeURIComponent(feed)}`
    expect(
      await fetchText(
        feed,
        deps(fakeFetch({ [proxied]: 'via proxy' }, [feed])),
      ),
    ).toBe('via proxy')
    expect(await fetchText(feed, deps(fakeFetch({ [feed]: 'direct' })))).toBe(
      'direct',
    )
    // An error answer is the answer, not a reason to use the proxy
    await expect(fetchText(feed, deps(fakeFetch({})))).rejects.toThrow('404')
  })

  it('says when the proxy is missing, rather than blaming the feed', async () => {
    const feed = 'https://blocked.example/feed.xml'
    const proxied = `${PROXY}?url=${encodeURIComponent(feed)}`
    // The host answers the proxy address with a page of its own
    await expect(
      fetchText(feed, deps(fakeFetch({}, [feed], false))),
    ).rejects.toThrow(PROXY_UNREACHABLE)
    // Or the proxy cannot be reached at all
    await expect(
      fetchText(feed, deps(fakeFetch({}, [feed, proxied]))),
    ).rejects.toThrow(PROXY_UNREACHABLE)
    // A proxy that is there says what went wrong with the feed
    await expect(fetchText(feed, deps(fakeFetch({}, [feed])))).rejects.toThrow(
      'The feed answered 404',
    )
  })

  it('follows a site address to its feed', async () => {
    const page = `<link rel="alternate" type="application/atom+xml" href="/feed.xml">`
    const loaded = await loadFeed(
      'https://blog.example/',
      deps(
        fakeFetch({
          'https://blog.example/': page,
          'https://blog.example/feed.xml': ATOM,
        }),
      ),
    )
    expect(loaded.url).toBe('https://blog.example/feed.xml')
    expect(loaded.feed.title).toBe('Atom blog')
  })

  it('reads a typed address as https, and refuses other schemes', () => {
    expect(normalizeAddress('example.com/feed')).toBe(
      'https://example.com/feed',
    )
    expect(normalizeAddress('  ')).toBeNull()
    expect(normalizeAddress('ftp://example.com')).toBeNull()
  })
})

describe('OPML', () => {
  it('reads the feeds of an export, folders flattened, each once', () => {
    const opml = `<?xml version="1.0"?><opml version="1.1"><body>
      <outline text="Tech">
        <outline text="Lobsters" xmlUrl="https://lobste.rs/rss"/>
        <outline title="HN" text="Hacker News" xmlUrl="https://news.ycombinator.com/rss"/>
      </outline>
      <outline text="Again" xmlUrl="https://lobste.rs/rss"/>
      <outline text="Bad" xmlUrl="javascript:alert(1)"/>
    </body></opml>`
    expect(parseOpml(opml)).toEqual([
      { url: 'https://lobste.rs/rss', title: 'Lobsters' },
      { url: 'https://news.ycombinator.com/rss', title: 'HN' },
    ])
    expect(parseOpml('<html/>')).toBe('This file is not an OPML file')
  })

  it('writes an export that reads back the same', () => {
    const feeds = [
      { url: 'https://a.example/rss?x=1&y=2', title: 'A "quoted" <feed>' },
    ]
    expect(parseOpml(toOpml(feeds))).toEqual(feeds)
  })

  it('titles the export with the name of the profile', () => {
    expect(toOpml([], 'Work & play feeds')).toContain(
      '<title>Work &amp; play feeds</title>',
    )
  })
})
