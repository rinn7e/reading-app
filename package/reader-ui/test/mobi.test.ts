/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { strFromU8, unzipSync } from 'fflate'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

import { CONVERTER_VERSION, mobiToEpub } from '../src/mobi/convert'
import { KINDLE_DRM, KindleDrmError, isMobi, openMobi } from '../src/mobi/mobi'
import { parseMarkup, serializeXhtml, xhtmlPage } from '../src/mobi/xhtml'

// The Kindle books of `fixture/kindle/` (made for these tests, see its
// README): two MOBI 6 books, one compressed with PalmDOC and one not, a KF8
// book (AZW3) and a MOBI that holds both
const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(`${__dirname}/fixture/kindle/${name}`))

const sha256 = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex')

// The converted book read back: its files, and its package
const readBack = (epub: Uint8Array) => {
  const files = unzipSync(epub)
  const text = (name: string) => {
    const bytes = files[name]
    if (bytes === undefined) {
      throw new Error(`no ${name}`)
    }
    return strFromU8(bytes)
  }
  const xml = (name: string) =>
    new DOMParser().parseFromString(text(name), 'application/xml')
  const opf = xml('OEBPS/content.opf')
  const nav = xml('OEBPS/nav.xhtml')
  const spine = Array.from(opf.getElementsByTagName('itemref'))
    .filter((ref) => ref.getAttribute('linear') !== 'no')
    .map((ref) => {
      const id = ref.getAttribute('idref')
      const item = Array.from(opf.getElementsByTagName('item')).find(
        (each) => each.getAttribute('id') === id,
      )
      return `OEBPS/${item?.getAttribute('href') ?? ''}`
    })
  const tocOf = (ol: Element | undefined): unknown[] =>
    ol === undefined
      ? []
      : Array.from(ol.children).map((li) => {
          const link = li.getElementsByTagName('a')[0]
          const sub = Array.from(li.children).find((c) => c.localName === 'ol')
          return sub === undefined
            ? [link?.textContent, link?.getAttribute('href')]
            : [link?.textContent, link?.getAttribute('href'), tocOf(sub)]
        })
  return {
    names: Object.keys(files),
    text,
    xml,
    title: opf.getElementsByTagName('dc:title')[0]?.textContent,
    authors: Array.from(opf.getElementsByTagName('dc:creator')).map(
      (each) => each.textContent,
    ),
    converter: Array.from(opf.getElementsByTagName('meta')).find(
      (meta) => meta.getAttribute('property') === 'r7e:converter',
    )?.textContent,
    cover: Array.from(opf.getElementsByTagName('item')).find((item) =>
      (item.getAttribute('properties') ?? '').includes('cover-image'),
    ),
    spine,
    toc: tocOf(nav.getElementsByTagName('ol')[0]),
    pageText: (name: string) =>
      xml(name).getElementsByTagName('body')[0]?.textContent ?? '',
  }
}

// The encryption field of the PalmDOC header of a record, set as a Kindle
// purchase sets it
const encrypted = (bytes: Uint8Array, record: number): Uint8Array => {
  const out = bytes.slice()
  const view = new DataView(out.buffer)
  const at = view.getUint32(78 + record * 8)
  view.setUint16(at + 12, 2)
  return out
}

const KEEPER_TOC = (anchors: [string, string, string, string]) => [
  ['The Harbour', anchors[0], [['The Tide Table', anchors[1]]]],
  ['The Storm', anchors[2]],
  ['The Letter', anchors[3]],
]

describe('mobiToEpub', () => {
  test('a MOBI 6 book becomes an EPUB with its title, author, cover, contents, images and text', async () => {
    const book = readBack(await mobiToEpub(fixture('keeper-mobi6.mobi')))
    expect(book.names.slice(0, 4)).toEqual([
      'mimetype',
      'META-INF/container.xml',
      'OEBPS/content.opf',
      'OEBPS/nav.xhtml',
    ])
    expect(book.title).toBe('The Keeper of the Light')
    expect(book.authors).toEqual(['Ada Tester'])
    expect(book.converter).toBe(`mobi-${CONVERTER_VERSION}`)
    expect(book.cover?.getAttribute('media-type')).toBe('image/jpeg')
    expect(book.toc).toEqual(
      KEEPER_TOC([
        'text/part0000.xhtml#filepos109',
        'text/part0000.xhtml#filepos554',
        'text/part0001.xhtml#filepos771',
        'text/part0002.xhtml#filepos1136',
      ]),
    )
    const first = book.text('OEBPS/text/part0000.xhtml')
    expect(first).toContain('id="filepos554"')
    expect(first).toContain('src="../images/res00002.jpg"')
    expect(book.names).toContain('OEBPS/images/res00002.jpg')
    expect(book.pageText('OEBPS/text/part0000.xhtml')).toContain(
      'the keeper of the lighthouse counted the gulls',
    )
    // A link of the book points to the page and the place it names
    expect(book.text('OEBPS/text/part0001.xhtml')).toContain(
      '<a href="part0000.xhtml#filepos554">the tide table</a>',
    )
    // Text of Windows-1252 read as such
    expect(book.pageText('OEBPS/text/part0002.xhtml')).toContain('Café')
  })

  test('an empty page at the end of a MOBI 6 book is not read in turn', async () => {
    const book = readBack(await mobiToEpub(fixture('keeper-mobi6.mobi')))
    expect(book.names).toContain('OEBPS/text/part0004.xhtml')
    expect(book.spine).not.toContain('OEBPS/text/part0004.xhtml')
  })

  test('a MOBI 6 book stored with no compression reads the same way', async () => {
    const book = readBack(await mobiToEpub(fixture('quarry-mobi6.mobi')))
    expect(book.title).toBe('Notes from the Quarry')
    expect(book.authors).toEqual(['Bo Sample'])
    expect(book.toc).toEqual([
      [
        'Stone',
        'text/part0000.xhtml#filepos109',
        [['The Foreman', 'text/part0000.xhtml#filepos320']],
      ],
      ['Water', 'text/part0001.xhtml#filepos511'],
      ['Dust', 'text/part0002.xhtml#filepos728'],
    ])
    expect(book.pageText('OEBPS/text/part0001.xhtml')).toContain(
      'the inland sea',
    )
  })

  test.each(['keeper-kf8.azw3', 'keeper-both.mobi'])(
    'a KF8 book (%s) keeps its pages, styles, ids, links and contents',
    async (name) => {
      const book = readBack(await mobiToEpub(fixture(name)))
      expect(book.title).toBe('The Keeper of the Light')
      expect(book.authors).toEqual(['Ada Tester'])
      expect(book.cover).toBeDefined()
      expect(book.toc).toEqual(
        KEEPER_TOC([
          'text/part0000.xhtml#harbour',
          'text/part0000.xhtml#tide',
          'text/part0001.xhtml#storm',
          'text/part0002.xhtml#letter',
        ]),
      )
      expect(book.spine).toEqual([
        'OEBPS/text/part0000.xhtml',
        'OEBPS/text/part0001.xhtml',
        'OEBPS/text/part0002.xhtml',
        'OEBPS/text/part0003.xhtml',
      ])
      const first = book.text('OEBPS/text/part0000.xhtml')
      expect(first).toMatch(/<img src="\.\.\/images\/res00002\.(png|jpg)"/)
      expect(first).toMatch(/href="\.\.\/styles\/flow000\d\.css"/)
      expect(first).not.toContain('kindle:')
      expect(first).not.toContain(' aid=')
      expect(book.text('OEBPS/text/part0001.xhtml')).toContain(
        '<a href="part0000.xhtml#tide">the tide table</a>',
      )
      expect(book.pageText('OEBPS/text/part0002.xhtml')).toContain(
        'by the northern road',
      )
      // Every page is well formed XML
      for (const page of book.spine) {
        expect(book.xml(page).getElementsByTagName('parsererror')).toHaveLength(
          0,
        )
      }
    },
  )

  // The same book gives the same bytes, here and on every device: the
  // hashes pin them, so a change of the converter (or of fflate) that
  // changes them must raise `CONVERTER_VERSION`, and these with it
  test.each([
    [
      'keeper-mobi6.mobi',
      'dfa1f2170145574b8562b7a0988c68ccd265c7c88320ad6c9d84ed593c3a70f2',
    ],
    [
      'quarry-mobi6.mobi',
      '27a75068c255096383dc1e6dee8e72e404f5bbb167094de646d5a5f255182bf8',
    ],
    [
      'keeper-kf8.azw3',
      'bbe1a82e8cb795f050d118ae4efd64a281f71a57556d29230d0cfde408721237',
    ],
    [
      'keeper-both.mobi',
      'f9c366519c86d7c2ceda01d688368ecbcc55256b119b343c6fff9b5d11d19117',
    ],
  ])('%s converts to the same bytes every time', async (name, hash) => {
    const once = await mobiToEpub(fixture(name))
    const again = await mobiToEpub(fixture(name))
    expect(again).toEqual(once)
    expect(sha256(once)).toBe(hash)
  })

  // The EPUB the apps read in their own tests (the Rust search, the reader
  // of the window) is the one the converter writes
  test.each([
    ['keeper-mobi6.mobi', 'keeper-mobi6.epub'],
    ['keeper-kf8.azw3', 'keeper-kf8.epub'],
  ])('%s converts to the EPUB kept as %s', async (from, to) => {
    expect(await mobiToEpub(fixture(from))).toEqual(fixture(to))
  })

  test('a book with DRM is refused, never converted', async () => {
    await expect(
      mobiToEpub(encrypted(fixture('keeper-mobi6.mobi'), 0)),
    ).rejects.toThrow(KindleDrmError)
    await expect(
      mobiToEpub(encrypted(fixture('keeper-kf8.azw3'), 0)),
    ).rejects.toThrow(KINDLE_DRM)
  })

  test('a book that holds both is refused when only its KF8 part is encrypted', async () => {
    const both = fixture('keeper-both.mobi')
    const boundary = openMobi(both).start
    expect(boundary).toBeGreaterThan(0)
    await expect(mobiToEpub(encrypted(both, boundary))).rejects.toThrow(
      KindleDrmError,
    )
  })

  test('a file that is not a Kindle book is refused', async () => {
    await expect(mobiToEpub(new Uint8Array(100))).rejects.toThrow(
      'not a Kindle book',
    )
  })
})

describe('isMobi', () => {
  test('tells a Kindle book by the type of its Palm database', () => {
    expect(isMobi(fixture('keeper-mobi6.mobi'))).toBe(true)
    expect(isMobi(fixture('keeper-kf8.azw3'))).toBe(true)
    expect(isMobi(new TextEncoder().encode('PK\u0003\u0004mimetype'))).toBe(
      false,
    )
    expect(isMobi(new Uint8Array(67))).toBe(false)
  })
})

describe('serializeXhtml', () => {
  const bodyOf = (markup: string) => {
    const body = parseMarkup(markup).getElementsByTagName('body')[0]
    if (body === undefined) {
      throw new Error('no body')
    }
    return serializeXhtml(body)
  }

  test('makes the tag soup of a MOBI 6 book well formed XHTML', () => {
    expect(
      bodyOf(
        '<html><body><mbp:nu>a<br>b</mbp:nu><p filepos=12 onclick="x()" class=c>1 < 2 & "3"\u0001</p><img src=x></body></html>',
      ),
    ).toBe(
      '<body>a<br/>b<p filepos="12" class="c">1 &lt; 2 &amp; "3"</p><img src="x"/></body>',
    )
  })

  test('keeps the namespace and the case of SVG', () => {
    expect(
      bodyOf(
        '<html><body><svg viewBox="0 0 1 1"><image xlink:href="a.png"/></svg></body></html>',
      ),
    ).toBe(
      '<body><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><image xlink:href="a.png"/></svg></body>',
    )
  })

  test('reads an element closed as XML closes it as closed, also in HTML', () => {
    expect(
      bodyOf('<html><body><a id="x"/>text &nbsp;<br/></body></html>'),
    ).toBe('<body><a id="x"></a>text  <br/></body>')
  })

  test('a page is a whole XHTML document that parses as XML', () => {
    const page = xhtmlPage({
      title: 'A & B',
      language: 'en',
      dir: null,
      styles: ['../styles/a.css'],
      css: 'p > b {}',
      body: '<body><p>x</p></body>',
    })
    const doc = new DOMParser().parseFromString(page, 'application/xml')
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0)
    expect(doc.getElementsByTagName('title')[0]?.textContent).toBe('A & B')
    expect(doc.getElementsByTagName('style')[0]?.textContent).toBe('p > b {}')
  })
})
