/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import {
  chapterContent,
  chapterOf,
  labelRuns,
  openEpub,
  resolvePath,
} from '../src/renderer/epub/epub'

const CONTAINER = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`

const chapter = (title: string, body: string) =>
  `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head>
<body>${body}</body></html>`

// A book of EPUB 3: a nav page, two chapters, an image
const epub3 = () =>
  zipSync({
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8(CONTAINER),
    'OEBPS/content.opf': strToU8(`<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>A Short Book</dc:title><dc:creator>Ann Author</dc:creator>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="c1" href="text/one.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="text/two%20b.xhtml" media-type="application/xhtml+xml"/>
    <item id="img" href="images/dot.png" media-type="image/png"/>
  </manifest>
  <spine><itemref idref="c1"/><itemref idref="c2"/></spine>
</package>`),
    'OEBPS/nav.xhtml': strToU8(`<?xml version="1.0"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>
  <nav epub:type="toc"><ol>
    <li><a href="text/one.xhtml">One <b>(4)</b></a></li>
    <li><span>Part two</span><ol>
      <li><a href="text/two%20b.xhtml#later">Two, later</a></li>
    </ol></li>
  </ol></nav>
</body></html>`),
    'OEBPS/text/one.xhtml': strToU8(
      chapter(
        'One',
        '<h1>One</h1><p>First.</p><img src="../images/dot.png" alt="a dot"/>',
      ),
    ),
    'OEBPS/text/two b.xhtml': strToU8(
      chapter('Two', '<h1 id="later">Two</h1><p>Second.</p>'),
    ),
    'OEBPS/images/dot.png': new Uint8Array([137, 80, 78, 71]),
  })

// A book of EPUB 2: its contents in an NCX file
const epub2 = () =>
  zipSync({
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8(CONTAINER),
    'OEBPS/content.opf': strToU8(`<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Old Book</dc:title></metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="c1" href="c1.html" media-type="application/xhtml+xml"/>
  </manifest>
  <spine toc="ncx"><itemref idref="c1"/></spine>
</package>`),
    'OEBPS/toc.ncx': strToU8(`<?xml version="1.0"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap>
  <navPoint id="p1"><navLabel><text>Chapter  1</text></navLabel><content src="c1.html"/></navPoint>
</navMap></ncx>`),
    'OEBPS/c1.html': strToU8(chapter('C1', '<p>Old & plain</p>')),
  })

describe('opening an EPUB book', () => {
  it('reads its title, author and chapters in reading order', () => {
    const book = openEpub(epub3())
    expect(book.title).toBe('A Short Book')
    expect(book.author).toBe('Ann Author')
    expect(book.chapters).toEqual([
      'OEBPS/text/one.xhtml',
      'OEBPS/text/two b.xhtml',
    ])
  })

  it('reads the contents of an EPUB 3 nav page, a heading with no link grouping its entries', () => {
    const { toc } = openEpub(epub3())
    expect(toc).toEqual([
      {
        label: 'One (4)',
        runs: [
          { text: 'One ', bold: false, italic: false },
          { text: '(4)', bold: true, italic: false },
        ],
        path: 'OEBPS/text/one.xhtml',
        fragment: null,
        children: [],
      },
      {
        label: 'Part two',
        runs: [{ text: 'Part two', bold: false, italic: false }],
        path: null,
        fragment: null,
        children: [
          {
            label: 'Two, later',
            runs: [{ text: 'Two, later', bold: false, italic: false }],
            path: 'OEBPS/text/two b.xhtml',
            fragment: 'later',
            children: [],
          },
        ],
      },
    ])
  })

  it('reads the contents of an EPUB 2 NCX file', () => {
    const book = openEpub(epub2())
    expect(book.title).toBe('Old Book')
    expect(book.author).toBeNull()
    expect(book.toc.map((entry) => entry.label)).toEqual(['Chapter 1'])
    expect(book.toc[0]?.runs).toEqual([
      { text: 'Chapter 1', bold: false, italic: false },
    ])
    expect(chapterOf(book, book.toc[0]?.path ?? '')).toBe(0)
  })

  it('says why a file is not a book', () => {
    expect(() => openEpub(new Uint8Array([1, 2, 3]))).toThrow('not a zip')
    expect(() => openEpub(zipSync({ 'a.txt': strToU8('hello') }))).toThrow(
      'META-INF/container.xml',
    )
  })
})

describe('the label of an entry of the contents', () => {
  const runsOf = (html: string) =>
    labelRuns(
      new DOMParser().parseFromString(`<a>${html}</a>`, 'text/html').body
        .firstElementChild ?? undefined,
    )

  it('keeps bold and italic, nested too, and nothing else', () => {
    expect(
      runsOf('A <strong>big <em>day</em></strong> <span class="x">out</span>'),
    ).toEqual([
      { text: 'A ', bold: false, italic: false },
      { text: 'big ', bold: true, italic: false },
      { text: 'day', bold: true, italic: true },
      { text: ' out', bold: false, italic: false },
    ])
  })

  it('collapses spaces across the pieces, as the plain label does', () => {
    expect(runsOf('  Title \n <b> (4) </b>  ')).toEqual([
      { text: 'Title ', bold: false, italic: false },
      { text: '(4)', bold: true, italic: false },
    ])
  })
})

describe('a chapter of a book', () => {
  it('gives the HTML of its body, its images from the book', () => {
    const book = openEpub(epub3())
    const asked: string[] = []
    const { html, base } = chapterContent(book, 0, (path) => {
      asked.push(path)
      return 'blob:made'
    })
    expect(asked).toEqual(['OEBPS/images/dot.png'])
    expect(html).toContain('<h1>One</h1>')
    expect(html).toContain('src="blob:made"')
    expect(html).not.toContain('<body')
    expect(base).toBe('https://book.invalid/OEBPS/text/one.xhtml')
  })

  it('reads a page that is not well formed XHTML as HTML', () => {
    const book = openEpub(epub2())
    expect(chapterContent(book, 0, () => null).html).toContain('Old')
  })
})

describe('a path inside a book', () => {
  it('resolves from the file it is written in, with its place apart', () => {
    expect(
      resolvePath('OEBPS/nav/toc.xhtml', '../Text/c%201.xhtml#p2'),
    ).toEqual({
      path: 'OEBPS/Text/c 1.xhtml',
      fragment: 'p2',
    })
  })
})
