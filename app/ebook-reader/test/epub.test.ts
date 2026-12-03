/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'

import {
  type TocEntry,
  UNTITLED_SECTION,
  addedChapters,
  chapterContent,
  chapterOf,
  fillContents,
  labelRuns,
  openEpub,
  readSectionLabels,
  resolvePath,
  sectionLabelOf,
  withSectionLabels,
} from '../src/renderer/epub/epub'
import { zipSource } from './book-source'
import { skippingBook } from './skipping-book'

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
  it('reads its title, author and chapters in reading order', async () => {
    const book = await openEpub(zipSource(epub3()))
    expect(book.title).toBe('A Short Book')
    expect(book.author).toBe('Ann Author')
    expect(book.chapters).toEqual([
      'OEBPS/text/one.xhtml',
      'OEBPS/text/two b.xhtml',
    ])
  })

  it('reads the contents of an EPUB 3 nav page, a heading with no link grouping its entries', async () => {
    const { toc } = await openEpub(zipSource(epub3()))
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
        added: false,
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
            added: false,
          },
        ],
        added: false,
      },
    ])
  })

  it('reads the contents of an EPUB 2 NCX file', async () => {
    const book = await openEpub(zipSource(epub2()))
    expect(book.title).toBe('Old Book')
    expect(book.author).toBeNull()
    expect(book.toc.map((entry) => entry.label)).toEqual(['Chapter 1'])
    expect(book.toc[0]?.runs).toEqual([
      { text: 'Chapter 1', bold: false, italic: false },
    ])
    expect(chapterOf(book, book.toc[0]?.path ?? '')).toBe(0)
  })

  it('says why a zip is not a book', async () => {
    await expect(
      openEpub(zipSource(zipSync({ 'a.txt': strToU8('hello') }))),
    ).rejects.toThrow('META-INF/container.xml')
  })

  it('reads only its package and contents, no chapter or image', async () => {
    const source = zipSource(epub3())
    await openEpub(source)
    expect(source.asked).toEqual([
      'META-INF/container.xml',
      'OEBPS/content.opf',
      'OEBPS/nav.xhtml',
    ])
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
  it('gives the HTML of its body, its images read from the book when shown', async () => {
    const source = zipSource(epub3())
    const book = await openEpub(source)
    source.asked.length = 0
    const made: { bytes: number[]; type: string }[] = []
    const { html, base, images } = await chapterContent(
      book,
      0,
      source.read,
      (bytes, type) => {
        made.push({ bytes: [...bytes], type })
        return `blob:made-${made.length}`
      },
    )
    // The chapter and its image, nothing else of the book
    expect(source.asked).toEqual([
      'OEBPS/text/one.xhtml',
      'OEBPS/images/dot.png',
    ])
    expect(made).toEqual([{ bytes: [137, 80, 78, 71], type: 'image/png' }])
    expect(images).toEqual(['blob:made-1'])
    expect(html).toContain('<h1>One</h1>')
    expect(html).toContain('src="blob:made-1"')
    expect(html).not.toContain('<body')
    expect(base).toBe('https://book.invalid/OEBPS/text/one.xhtml')
  })

  it('reads two chapters one after the other, each with its own files', async () => {
    const source = zipSource(epub3())
    const book = await openEpub(source)
    source.asked.length = 0
    const one = await chapterContent(book, 0, source.read, () => 'blob:one')
    const two = await chapterContent(book, 1, source.read, () => 'blob:two')
    expect(one.html).toContain('First.')
    expect(two.html).toContain('Second.')
    expect(two.images).toEqual([])
    expect(source.asked).toEqual([
      'OEBPS/text/one.xhtml',
      'OEBPS/images/dot.png',
      'OEBPS/text/two b.xhtml',
    ])
  })

  it('reads an image named twice once, and many a few at a time', async () => {
    const images = Array.from(
      { length: 10 },
      (_, n) => `OEBPS/images/p${n}.png`,
    )
    const source = zipSource(
      zipSync({
        mimetype: strToU8('application/epub+zip'),
        'META-INF/container.xml': strToU8(CONTAINER),
        'OEBPS/content.opf': strToU8(`<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Pictures</dc:title></metadata>
  <manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest>
  <spine><itemref idref="c1"/></spine>
</package>`),
        'OEBPS/c1.xhtml': strToU8(
          chapter(
            'Pictures',
            `<img src="images/p0.png"/>${images.map((_, n) => `<img src="images/p${n}.png"/>`).join('')}`,
          ),
        ),
        ...Object.fromEntries(
          images.map((path) => [path, new Uint8Array([1])]),
        ),
      }),
    )
    const book = await openEpub(source)
    let reading = 0
    let most = 0
    const asked: string[] = []
    const { html, images: made } = await chapterContent(
      book,
      0,
      async (path) => {
        asked.push(path)
        reading += 1
        most = Math.max(most, reading)
        const bytes = await source.read(path)
        reading -= 1
        return bytes
      },
      (_bytes, type) => `blob:${type}`,
    )
    expect(asked.filter((path) => path.endsWith('p0.png'))).toHaveLength(1)
    expect(asked).toHaveLength(11)
    expect(made).toHaveLength(10)
    expect(most).toBeLessThanOrEqual(4)
    expect(html.match(/src=/g)).toHaveLength(11)
  })

  it('leaves out an image the book does not have', async () => {
    const source = zipSource(epub3())
    const book = await openEpub(source)
    const { html, images } = await chapterContent(
      { ...book, names: book.chapters },
      0,
      source.read,
      () => 'blob:never',
    )
    expect(html).not.toContain('src=')
    expect(images).toEqual([])
  })

  it('leaves out an image that cannot be read, and shows the chapter', async () => {
    const source = zipSource(epub3())
    const book = await openEpub(source)
    const { html, images } = await chapterContent(
      book,
      0,
      (path) =>
        path.endsWith('.png')
          ? Promise.reject(new Error('gone'))
          : source.read(path),
      () => 'blob:never',
    )
    expect(html).toContain('First.')
    expect(html).not.toContain('src=')
    expect(images).toEqual([])
  })

  it('says why a chapter cannot be read', async () => {
    const source = zipSource(epub3())
    const book = await openEpub(source)
    await expect(
      chapterContent(book, 0, () => Promise.reject(new Error('gone'))),
    ).rejects.toThrow('gone')
  })

  it('reads a page that is not well formed XHTML as HTML', async () => {
    const source = zipSource(epub2())
    const book = await openEpub(source)
    expect(
      (await chapterContent(book, 0, source.read, () => 'blob:x')).html,
    ).toContain('Old')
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

const entry = (
  label: string,
  path: string | null,
  children: TocEntry[] = [],
): TocEntry => ({
  label,
  runs: [{ text: label, bold: false, italic: false }],
  path,
  fragment: null,
  children,
  added: false,
})

// The labels and files of the contents, `+` before an entry added, a level
// deeper indented
const outline = (toc: TocEntry[], depth = 0): string[] =>
  toc.flatMap((each) => [
    `${'  '.repeat(depth)}${each.added ? '+' : ''}${each.label} ${each.path ?? '-'}`,
    ...outline(each.children, depth + 1),
  ])

describe('the chapters the contents skip', () => {
  it('get an entry each, after the entries of the chapter before them', async () => {
    const book = await openEpub(zipSource(skippingBook()))
    expect(outline(book.toc)).toEqual([
      `+${UNTITLED_SECTION} OEBPS/cover.xhtml`,
      'Opening OEBPS/opening.xhtml',
      `+${UNTITLED_SECTION} OEBPS/opener.xhtml`,
      'Rambling OEBPS/rambling.xhtml',
      `+${UNTITLED_SECTION} OEBPS/end.xhtml`,
    ])
    expect(addedChapters(book.toc)).toEqual([
      'OEBPS/cover.xhtml',
      'OEBPS/opener.xhtml',
      'OEBPS/end.xhtml',
    ])
  })

  it('are every chapter of a book with no contents', async () => {
    const book = await openEpub(zipSource(skippingBook(false)))
    expect(book.toc.every((each) => each.added)).toBe(true)
    expect(book.toc.map((each) => each.path)).toEqual(book.chapters)
  })

  it('go at the level of the entry before them, or first under it when it has entries under it', () => {
    const chapters = [
      'part.xhtml',
      'epigraph.xhtml',
      'one.xhtml',
      'one-b.xhtml',
      'two.xhtml',
    ]
    const toc = [
      entry('Part', 'part.xhtml', [
        entry('Group', null, [entry('One', 'one.xhtml')]),
        entry('Two', 'two.xhtml'),
      ]),
    ]
    expect(outline(fillContents(chapters, toc))).toEqual([
      'Part part.xhtml',
      `  +${UNTITLED_SECTION} epigraph.xhtml`,
      '  Group -',
      '    One one.xhtml',
      `    +${UNTITLED_SECTION} one-b.xhtml`,
      '  Two two.xhtml',
    ])
    // Entries under the chapter before it that point into its own file
    // (its sections) leave the added entry at the level of the chapter
    const sections = [
      entry('Opening', 'one.xhtml', [
        { ...entry('Section', 'one.xhtml'), fragment: 's1' },
      ]),
      entry('Rambling', 'two.xhtml'),
    ]
    expect(
      outline(
        fillContents(['one.xhtml', 'opener.xhtml', 'two.xhtml'], sections),
      ),
    ).toEqual([
      'Opening one.xhtml',
      '  Section one.xhtml',
      `+${UNTITLED_SECTION} opener.xhtml`,
      'Rambling two.xhtml',
    ])
    // Under a part with sections of its own file and later chapters: after
    // its sections, before its chapters
    const part = [
      entry('Part', 'part.xhtml', [
        { ...entry('Intro', 'part.xhtml'), fragment: 'intro' },
        entry('One', 'one.xhtml'),
      ]),
    ]
    expect(
      outline(
        fillContents(['part.xhtml', 'epigraph.xhtml', 'one.xhtml'], part),
      ),
    ).toEqual([
      'Part part.xhtml',
      '  Intro part.xhtml',
      `  +${UNTITLED_SECTION} epigraph.xhtml`,
      '  One one.xhtml',
    ])
    // A section followed by a chapter it skips, then a later chapter
    const nested = [
      entry('Part', 'part.xhtml', [
        entry('One', 'one.xhtml'),
        entry('Three', 'three.xhtml'),
      ]),
    ]
    expect(
      outline(
        fillContents(
          [
            'part.xhtml',
            'epigraph.xhtml',
            'one.xhtml',
            'two.xhtml',
            'three.xhtml',
          ],
          nested,
        ),
      ),
    ).toEqual([
      'Part part.xhtml',
      `  +${UNTITLED_SECTION} epigraph.xhtml`,
      '  One one.xhtml',
      `  +${UNTITLED_SECTION} two.xhtml`,
      '  Three three.xhtml',
    ])
    // A file the spine lists twice is named once
    expect(
      fillContents(
        ['one.xhtml', 'two.xhtml', 'one.xhtml'],
        [entry('One', 'one.xhtml'), entry('Two', 'two.xhtml')],
      ),
    ).toHaveLength(2)
    // Contents that skip nothing stay as they are
    const whole = [entry('One', 'one.xhtml')]
    expect(fillContents(['one.xhtml'], whole)).toBe(whole)
  })

  it('are labelled by their first heading, else their first line, else their title, else untitled', () => {
    const label = (title: string, body: string) =>
      sectionLabelOf(chapter(title, body), 'Book')
    // Any heading, the first with text
    expect(
      label('T', '<p>Before</p><h4></h4><h5>The  Five</h5><h1>One</h1>'),
    ).toBe('The Five')
    expect(label('T', '<p>A first line</p><h4>Four</h4>')).toBe('Four')
    // A chapter of a converted Kindle book: its title as a centred first
    // line, every file titled as the book
    expect(
      label(
        'Book',
        '<p height="2em" width="0pt" align="center"><font size="4">The Garden Gate</font></p>' +
          '<p align="justify">The gate stood open all summer. It goes on and on.</p>',
      ),
    ).toBe('The Garden Gate')
    // Plain, short and not a sentence: a title too, after images and
    // empty blocks
    expect(
      label(
        'Book',
        '<div><img src="a.png"/></div><p> </p><p>Part <i>Two</i></p>',
      ),
    ).toBe('Part Two')
    // Set apart, it may end with a stop
    expect(label('Book', '<p><b>Chapter One.</b></p><p>Text.</p>')).toBe(
      'Chapter One.',
    )
    expect(
      label(
        'Book',
        '<p class="chapter-title">A title a little longer than eighty characters, but set apart as one</p>',
      ),
    ).toBe(
      'A title a little longer than eighty characters, but set apart as one',
    )
    // A line break inside a title parts its words
    expect(
      label('Book', '<p align="center">CHAPTER 1<br/>The Garden Gate</p>'),
    ).toBe('CHAPTER 1 The Garden Gate')
    expect(label('Book', '<h1>Chapter 1<br/>Title</h1>')).toBe(
      'Chapter 1 Title',
    )
    // A running head of the book is no title of its chapter
    expect(label('Its Title', '<header>Book</header><p>Text.</p>')).toBe(
      'Its Title',
    )
    // A first line in a section of its own
    expect(label('Book', '<section>Part Three</section><p>Text.</p>')).toBe(
      'Part Three',
    )
    // A bold word or a drop cap inside a sentence sets nothing apart
    expect(label('Book', '<p>She <b>ran</b> home that night.</p>')).toBe('')
    expect(
      label('Book', '<p><font size="6">I</font>t was a dark night.</p>'),
    ).toBe('')
    // A sentence of dialogue, its stop inside the quotes
    expect(label('Book', '<p>“Come here.”</p><p>She went.</p>')).toBe('')
    // A chapter that starts with its text: a sentence, or a long line
    expect(label('Book', '<p>It was late.</p>')).toBe('')
    expect(label('Book', '<p>And so,</p>')).toBe('')
    expect(
      label(
        'Book',
        '<p>A chapter can start with a long line of its own text that no reader takes for a title</p>',
      ),
    ).toBe('')
    expect(label('Its Title', '<p>It was late.</p>')).toBe('Its Title')
    // The title of the book, which many books give every file, is no label
    expect(label('Book', '<p>It was late.</p>')).toBe('')
    // HTML that is not well formed XHTML
    expect(sectionLabelOf('<html><body><h1>Loose<br></h1>', 'Book')).toBe(
      'Loose',
    )
  })

  it('read their labels from their files only, one that cannot be read left for later', async () => {
    const source = zipSource(skippingBook())
    const book = await openEpub(source)
    source.asked.length = 0
    const paths = [...addedChapters(book.toc), 'OEBPS/gone.xhtml']
    const labels = await readSectionLabels(book, source.read, paths)
    expect(labels).toEqual({
      'OEBPS/cover.xhtml': 'Cover',
      'OEBPS/opener.xhtml': 'The Opener',
      'OEBPS/end.xhtml': '',
    })
    expect(source.asked).toEqual(addedChapters(book.toc))
    const labelled = withSectionLabels(book.toc, labels)
    expect(outline(labelled)).toEqual([
      '+Cover OEBPS/cover.xhtml',
      'Opening OEBPS/opening.xhtml',
      '+The Opener OEBPS/opener.xhtml',
      'Rambling OEBPS/rambling.xhtml',
      `+${UNTITLED_SECTION} OEBPS/end.xhtml`,
    ])
    // The same labels again change nothing
    expect(withSectionLabels(labelled, labels)).toBe(labelled)
  })
})
