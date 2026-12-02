/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
  type EpubBook,
  type EpubItem,
  type EpubTocEntry,
  writeEpub,
} from './epub-writer'
import {
  KINDLE_POS,
  KINDLE_RESOURCE,
  type Kf8Book,
  type KindleMetadata,
  type Mobi,
  type Mobi6Book,
  type NcxEntry,
  kf8SectionText,
  kf8Target,
  mobi6SectionOf,
  mobi6SectionText,
  openMobi,
  readKf8,
  readMobi6,
  unescapeHtml,
} from './mobi'
import { parseMarkup, serializeXhtml, xhtmlPage } from './xhtml'

// Converts a Kindle book (MOBI 6, KF8, or a MOBI that holds both) into a
// standard EPUB 3 book, which the apps then read as any EPUB: one XHTML page
// per section, the images and fonts as files with their addresses
// rewritten, the table of contents as a nav page, the metadata and the
// cover in the package. The same Kindle book gives the same EPUB bytes on
// every device, so the chapters places and marks are counted in match

// The version of the converter, kept in the package of each book it
// writes; a copy converted by an earlier version is converted again. Raise
// it whenever the EPUB written for a book changes, with `CONVERTER_VERSION`
// of `src-tauri/src/kindle.rs` of the ebook reader
export const CONVERTER_VERSION = 1

// The pages give the event loop a turn between them, so the window stays
// responsive while a large book converts
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

const pad = (n: number, width: number) => String(n).padStart(width, '0')

const pageHref = (index: number) => `text/part${pad(index, 4)}.xhtml`
const pageId = (index: number) => `part${pad(index, 4)}`

interface Kind {
  mediaType: string
  extension: string
  folder: 'images' | 'fonts' | 'misc'
}

const startsWith = (bytes: Uint8Array, ...magic: number[]) =>
  magic.every((byte, i) => bytes[i] === byte)

const asciiAt = (bytes: Uint8Array, at: number, value: string) =>
  value.split('').every((char, i) => bytes[at + i] === char.charCodeAt(0))

// What a resource is, by its first bytes, or by the type a KF8 address
// names
const kindOf = (bytes: Uint8Array, named: string | null): Kind => {
  if (startsWith(bytes, 0xff, 0xd8, 0xff)) {
    return { mediaType: 'image/jpeg', extension: 'jpg', folder: 'images' }
  }
  if (startsWith(bytes, 0x89, 0x50, 0x4e, 0x47)) {
    return { mediaType: 'image/png', extension: 'png', folder: 'images' }
  }
  if (asciiAt(bytes, 0, 'GIF8')) {
    return { mediaType: 'image/gif', extension: 'gif', folder: 'images' }
  }
  if (asciiAt(bytes, 0, 'RIFF') && asciiAt(bytes, 8, 'WEBP')) {
    return { mediaType: 'image/webp', extension: 'webp', folder: 'images' }
  }
  if (asciiAt(bytes, 0, 'BM')) {
    return { mediaType: 'image/bmp', extension: 'bmp', folder: 'images' }
  }
  if (asciiAt(bytes, 0, 'OTTO')) {
    return { mediaType: 'font/otf', extension: 'otf', folder: 'fonts' }
  }
  if (startsWith(bytes, 0, 1, 0, 0) || asciiAt(bytes, 0, 'true')) {
    return { mediaType: 'font/ttf', extension: 'ttf', folder: 'fonts' }
  }
  if (asciiAt(bytes, 0, 'wOFF')) {
    return { mediaType: 'font/woff', extension: 'woff', folder: 'fonts' }
  }
  if (asciiAt(bytes, 0, 'wOF2')) {
    return { mediaType: 'font/woff2', extension: 'woff2', folder: 'fonts' }
  }
  if (named === 'image/svg+xml') {
    return { mediaType: named, extension: 'svg', folder: 'images' }
  }
  return {
    mediaType: named ?? 'application/octet-stream',
    extension: 'bin',
    folder: 'misc',
  }
}

const encoder = new TextEncoder()

// The files of the book other than its pages, each written once, by the
// record or flow it comes from, in the order first asked for
class Files {
  readonly items = new Map<string, EpubItem>()

  // A resource (image, font) by its index, its path from the package
  resource(
    mobi: Mobi,
    index: number,
    named: string | null = null,
  ): string | null {
    const key = `res${pad(index, 5)}`
    const known = this.items.get(key)
    if (known !== undefined) {
      return known.href
    }
    let bytes: Uint8Array
    try {
      bytes = mobi.resource(index)
    } catch {
      return null
    }
    if (bytes.length === 0) {
      return null
    }
    const kind = kindOf(bytes, named)
    const href = `${kind.folder}/${key}.${kind.extension}`
    this.items.set(key, {
      id: key,
      href,
      mediaType: kind.mediaType,
      properties: [],
      bytes: bytes.slice(),
    })
    return href
  }

  text(key: string, href: string, mediaType: string, content: string): string {
    if (!this.items.has(key)) {
      this.items.set(key, {
        id: key,
        href,
        mediaType,
        properties: [],
        bytes: encoder.encode(content),
      })
    }
    return href
  }

  cover(mobi: Mobi): void {
    const index = mobi.coverIndex()
    const href = index === null ? null : this.resource(mobi, index)
    const item =
      index === null ? undefined : this.items.get(`res${pad(index, 5)}`)
    if (
      href !== null &&
      item !== undefined &&
      item.mediaType.startsWith('image/')
    ) {
      item.properties = ['cover-image']
    }
  }
}

const cleanLabel = (value: string | null | undefined): string =>
  (value ?? '').replace(/\s+/g, ' ').trim()

// The identifier of the package: the ISBN or the ASIN the book names, else
// its MOBI id
const identifierOf = (mobi: Mobi, metadata: KindleMetadata): string => {
  const exth = mobi.headers.exth
  const isbn = cleanLabel(exth?.isbn)
  const asin = cleanLabel(exth?.asin)
  return isbn !== ''
    ? `urn:isbn:${isbn}`
    : asin !== ''
      ? `urn:asin:${asin}`
      : `urn:mobi:${metadata.identifier}`
}

interface PageOut {
  index: number
  xhtml: string
  svg: boolean
  // Whether it is read in turn: a page with no text and no picture is not
  linear: boolean
}

const MEDIA = ['img', 'image', 'svg', 'video', 'audio', 'object']

const pageOut = (index: number, body: Element, xhtml: string): PageOut => ({
  index,
  xhtml,
  svg: hasSvg(body),
  linear:
    (body.textContent ?? '').trim() !== '' ||
    MEDIA.some((name) => body.getElementsByTagNameNS('*', name).length > 0),
})

const bookOf = (
  mobi: Mobi,
  files: Files,
  pages: PageOut[],
  toc: EpubTocEntry[],
): EpubBook => {
  const metadata = mobi.metadata()
  files.cover(mobi)
  const title = cleanLabel(metadata.title)
  const pageItems: EpubItem[] = pages.map(({ index, xhtml, svg }) => ({
    id: pageId(index),
    href: pageHref(index),
    mediaType: 'application/xhtml+xml',
    properties: svg ? ['svg'] : [],
    bytes: encoder.encode(xhtml),
  }))
  const first = pages.find((page) => page.linear) ?? pages[0]
  return {
    metadata: {
      identifier: identifierOf(mobi, metadata),
      title: title === '' ? 'Untitled' : title,
      authors: metadata.authors.map(cleanLabel).filter((each) => each !== ''),
      language: metadata.language,
      publisher: metadata.publisher,
      published: metadata.published,
      description: metadata.description,
      subjects: metadata.subjects.map(cleanLabel).filter((each) => each !== ''),
      rights: metadata.rights,
    },
    items: [
      ...pageItems,
      ...[...files.items.values()].sort((a, b) =>
        a.href < b.href ? -1 : a.href > b.href ? 1 : 0,
      ),
    ],
    spine: pages.map(({ index, linear }) => ({ id: pageId(index), linear })),
    // A book that names no contents gets one entry, its start
    toc:
      toc.length > 0 || first === undefined
        ? toc
        : [
            {
              label: title === '' ? 'Untitled' : title,
              href: pageHref(first.index),
              children: [],
            },
          ],
    direction:
      mobi.headers.exth?.pageProgressionDirection === 'rtl' ? 'rtl' : null,
    generator: `mobi-${CONVERTER_VERSION}`,
  }
}

const hasSvg = (body: Element): boolean =>
  body.getElementsByTagNameNS('http://www.w3.org/2000/svg', 'svg').length > 0

const bodyOf = (doc: Document): Element =>
  doc.getElementsByTagName('body')[0] ?? doc.documentElement

// --- MOBI 6

// The default style of a MOBI 6 book: its blockquotes have only a small
// margin, which many books rely on, as MOBI 6 has no CSS
const MOBI6_CSS = `blockquote {
  margin-block-start: 0;
  margin-block-end: 0;
  margin-inline-start: 1em;
  margin-inline-end: 0;
}
`

// How deep an entry of a MOBI 6 contents page is, from the paragraphs and
// quotes around its link (as `mobi.js` reads it)
const indentOf = (element: Element): number => {
  let indent = 0
  for (let at = element.parentElement; at !== null; at = at.parentElement) {
    const tag = at.localName.toLowerCase()
    indent += tag === 'p' ? 1.5 : tag === 'blockquote' ? 2 : 0
  }
  return indent
}

interface Mobi6Entry {
  label: string
  filepos: number
  children: Mobi6Entry[]
}

// The contents page the guide names, its links nested by their indent
const mobi6Toc = (book: Mobi6Book): Mobi6Entry[] => {
  const first = book.sections[0]
  if (first === undefined) {
    return []
  }
  const guide = parseMarkup(mobi6SectionText(book, first))
  const reference = Array.from(guide.getElementsByTagName('reference')).find(
    (ref) => (ref.getAttribute('type') ?? '').split(/\s+/).includes('toc'),
  )
  const filepos = Number(reference?.getAttribute('filepos') ?? NaN)
  const section = Number.isFinite(filepos)
    ? book.sections[mobi6SectionOf(book, filepos)]
    : undefined
  if (section === undefined) {
    return []
  }
  const doc = parseMarkup(mobi6SectionText(book, section))
  const toc: Mobi6Entry[] = []
  let lastItem: Mobi6Entry | null = null
  let lastLevel = 0
  let lastIndent = 0
  const levelOfIndent = new Map<number, number>()
  const parentOfLevel = new Map<number, Mobi6Entry>()
  for (const link of Array.from(doc.querySelectorAll('a[filepos]'))) {
    const indent = indentOf(link)
    const item: Mobi6Entry = {
      label: cleanLabel(link.textContent),
      filepos: Number(link.getAttribute('filepos')),
      children: [],
    }
    const level =
      indent > lastIndent
        ? lastLevel + 1
        : indent === lastIndent
          ? lastLevel
          : (levelOfIndent.get(indent) ?? Math.max(0, lastLevel - 1))
    if (level > lastLevel) {
      if (lastItem !== null) {
        lastItem.children.push(item)
        parentOfLevel.set(level, lastItem)
      } else {
        toc.push(item)
      }
    } else {
      const parent = parentOfLevel.get(level)
      if (parent !== undefined && level > 0) {
        parent.children.push(item)
      } else {
        toc.push(item)
      }
    }
    lastItem = item
    lastLevel = level
    lastIndent = indent
    levelOfIndent.set(indent, level)
  }
  return toc
}

const mobi6Href = (book: Mobi6Book, filepos: number): string | null => {
  const index = mobi6SectionOf(book, filepos)
  return index < 0 ? null : `${pageHref(index)}#filepos${filepos}`
}

const convertMobi6 = async (book: Mobi6Book): Promise<EpubBook> => {
  const { mobi } = book
  const files = new Files()
  const metadata = mobi.metadata()
  const title = cleanLabel(metadata.title)
  const style = files.text('style', 'styles/mobi.css', 'text/css', MOBI6_CSS)
  const pages: PageOut[] = []
  for (const [index, section] of book.sections.entries()) {
    const doc = parseMarkup(mobi6SectionText(book, section))
    const body = bodyOf(doc)
    for (const element of Array.from(body.querySelectorAll('[filepos]'))) {
      const href = mobi6Href(book, Number(element.getAttribute('filepos')))
      if (element.localName === 'a' && href !== null) {
        // From the folder of the pages
        element.setAttribute('href', href.replace(/^text\//, ''))
      }
      element.removeAttribute('filepos')
    }
    for (const element of Array.from(
      body.querySelectorAll('[recindex], [mediarecindex]'),
    )) {
      const media = element.getAttribute('mediarecindex')
      const recindex = element.getAttribute('recindex')
      const src = media ?? recindex
      const href = src === null ? null : files.resource(mobi, Number(src) - 1)
      if (href === null) {
        element.removeAttribute('src')
      } else {
        element.setAttribute('src', `../${href}`)
      }
      if (media !== null && recindex !== null) {
        const poster = files.resource(mobi, Number(recindex) - 1)
        if (poster !== null) {
          element.setAttribute('poster', `../${poster}`)
        }
      }
      for (const name of [
        'recindex',
        'hirecindex',
        'lorecindex',
        'mediarecindex',
      ]) {
        element.removeAttribute(name)
      }
    }
    pages.push(
      pageOut(
        index,
        body,
        xhtmlPage({
          title: title === '' ? 'Untitled' : title,
          language: metadata.language,
          dir: null,
          styles: [`../${style}`],
          css: '',
          body: serializeXhtml(body),
        }),
      ),
    )
    await pause()
  }
  const tocOf = (entries: Mobi6Entry[]): EpubTocEntry[] =>
    entries.map((entry) => ({
      label: entry.label,
      href: mobi6Href(book, entry.filepos),
      children: tocOf(entry.children),
    }))
  let toc: EpubTocEntry[] = []
  try {
    toc = tocOf(mobi6Toc(book))
  } catch {
    // A broken contents page leaves the book readable, page by page
    toc = []
  }
  return bookOf(mobi, files, pages, toc)
}

// --- KF8

const flowKey = (index: number) => `flow${pad(index, 4)}`

const posKey = (fid: number, off: number) => `${fid}:${off}`

const parsePos = (fid: string, off: string) => ({
  fid: parseInt(fid, 32),
  off: parseInt(off, 32),
})

const convertKf8 = async (book: Kf8Book): Promise<EpubBook> => {
  const { mobi } = book
  const files = new Files()
  const metadata = mobi.metadata()
  const title = cleanLabel(metadata.title)

  // A `kindle:embed` or `kindle:flow` address made the path of its file,
  // from the package; the addresses inside a flow made paths too
  const resourceHref = (
    type: string,
    id: number,
    named: string | null,
  ): string | null => {
    if (type === 'embed') {
      return files.resource(mobi, id - 1, named)
    }
    const bytes = book.flow(id)
    if (bytes === null) {
      return null
    }
    const key = flowKey(id)
    const known = files.items.get(key)
    if (known !== undefined) {
      return known.href
    }
    const kind =
      named === 'text/css'
        ? { mediaType: 'text/css', href: `styles/${key}.css` }
        : named === 'image/svg+xml'
          ? { mediaType: named, href: `images/${key}.svg` }
          : null
    if (kind === null) {
      return files.text(
        key,
        `misc/${key}.bin`,
        named ?? 'application/octet-stream',
        mobi.decode(bytes),
      )
    }
    // Set first, so a flow that names itself does not loop
    files.text(key, kind.href, kind.mediaType, '')
    const content = withPaths(mobi.decode(bytes))
    files.items.set(key, {
      id: key,
      href: kind.href,
      mediaType: kind.mediaType,
      properties: [],
      bytes: encoder.encode(content),
    })
    return kind.href
  }
  // Every file of the package is one folder deep, so `../` reaches the
  // package from any of them
  const withPaths = (markup: string): string =>
    markup.replace(
      new RegExp(KINDLE_RESOURCE.source, 'g'),
      (whole, type: string, id: string, named: string | undefined) => {
        const href = resourceHref(type, parseInt(id, 32), named ?? null)
        return href === null ? '' : `../${href}`
      },
    )

  const sections = book.sections.map((section, index) => ({
    index,
    markup:
      section.fragments.length === 0
        ? null
        : withPaths(kf8SectionText(book, section)),
  }))

  // The elements `kindle:pos` addresses point to, found before the pages
  // are written, so each gets an id to link to
  const ncx = (() => {
    try {
      return mobi.ncx() ?? []
    } catch {
      return []
    }
  })()
  const positions = new Map<string, { fid: number; off: number }>()
  for (const { markup } of sections) {
    for (const match of (markup ?? '').matchAll(
      new RegExp(KINDLE_POS.source, 'g'),
    )) {
      const pos = parsePos(match[1] ?? '', match[2] ?? '')
      positions.set(posKey(pos.fid, pos.off), pos)
    }
  }
  const visit = (entries: NcxEntry[]) => {
    for (const entry of entries) {
      if (entry.pos !== null) {
        positions.set(posKey(...entry.pos), {
          fid: entry.pos[0],
          off: entry.pos[1],
        })
      }
      visit(entry.children)
    }
  }
  visit(ncx)
  const targets = new Map<
    string,
    { section: number; attr: string; value: string }
  >()
  for (const [key, { fid, off }] of [...positions].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    const target = kf8Target(book, fid, off)
    if (
      target !== null &&
      (book.sections[target.section]?.fragments.length ?? 0) > 0
    ) {
      targets.set(key, target)
    }
  }
  // The id given to each element pointed to, by its section, attribute and
  // value
  const ids = new Map<string, string>()
  const targetKey = (section: number, attr: string, value: string) =>
    `${section}\u0000${attr}\u0000${value}`

  const pages: PageOut[] = []
  for (const { index, markup } of sections) {
    if (markup === null) {
      continue
    }
    const doc = parseMarkup(markup)
    const body = bodyOf(doc)
    const wanted = [...targets.values()].filter(
      (target) => target.section === index && target.attr !== '',
    )
    if (wanted.length > 0) {
      const elements = Array.from(doc.getElementsByTagName('*'))
      const taken = new Set(
        elements.map((element) => element.getAttribute('id')),
      )
      for (const { attr, value } of wanted) {
        const key = targetKey(index, attr, value)
        if (ids.has(key)) {
          continue
        }
        const element = elements.find(
          (each) => each.getAttribute(attr) === value,
        )
        if (element === undefined) {
          continue
        }
        const known = element.getAttribute('id')
        if (known !== null && known !== '') {
          ids.set(key, known)
          continue
        }
        let id = `${attr}-${value}`.replace(/[^A-Za-z0-9._-]/g, '_')
        for (let n = 2; taken.has(id); n++) {
          id = `${attr}-${value}-${n}`.replace(/[^A-Za-z0-9._-]/g, '_')
        }
        taken.add(id)
        element.setAttribute('id', id)
        ids.set(key, id)
      }
    }
    const html = doc.documentElement
    const head = doc.getElementsByTagName('head')[0]
    const styles =
      head === undefined
        ? []
        : Array.from(head.getElementsByTagName('link'))
            .filter((link) =>
              (link.getAttribute('rel') ?? '')
                .toLowerCase()
                .split(/\s+/)
                .includes('stylesheet'),
            )
            .map((link) => link.getAttribute('href') ?? '')
            .filter((href) => href !== '')
    const css =
      head === undefined
        ? ''
        : Array.from(head.getElementsByTagName('style'))
            .map((style) => style.textContent ?? '')
            .join('\n')
    // The ids of Kindle (`aid`) mean nothing outside it, once the ones
    // pointed to got an id
    for (const element of Array.from(doc.getElementsByTagName('*'))) {
      element.removeAttribute('aid')
    }
    pages.push(
      pageOut(
        index,
        body,
        xhtmlPage({
          title: title === '' ? 'Untitled' : title,
          language:
            html.getAttribute('lang') ??
            html.getAttribute('xml:lang') ??
            metadata.language,
          dir: html.getAttribute('dir'),
          styles,
          css,
          body: serializeXhtml(body),
        }),
      ),
    )
    await pause()
  }

  // A `kindle:pos` address as the file and the id it points to, from the
  // folder of the pages (`folder` '') or of the package (`text/`)
  const hrefOf = (fid: number, off: number, folder: string): string | null => {
    const target = targets.get(posKey(fid, off))
    if (target === undefined) {
      return null
    }
    const id = ids.get(targetKey(target.section, target.attr, target.value))
    const file = `${folder}part${pad(target.section, 4)}.xhtml`
    return id === undefined ? file : `${file}#${id}`
  }
  const linked = pages.map((page) => ({
    ...page,
    xhtml: page.xhtml.replace(
      new RegExp(KINDLE_POS.source, 'g'),
      (whole, fid: string, off: string) => {
        const pos = parsePos(fid, off)
        return hrefOf(pos.fid, pos.off, '') ?? '#'
      },
    ),
  }))
  const tocOf = (entries: NcxEntry[]): EpubTocEntry[] =>
    entries.map((entry) => ({
      label: cleanLabel(unescapeHtml(entry.label)),
      href:
        entry.pos === null ? null : hrefOf(entry.pos[0], entry.pos[1], 'text/'),
      children: tocOf(entry.children),
    }))
  return bookOf(mobi, files, linked, tocOf(ncx))
}

// Converts a Kindle book into an EPUB book; refuses one with DRM
// (`KindleDrmError`), and a file that is not a Kindle book
export const mobiToEpub = async (bytes: Uint8Array): Promise<Uint8Array> => {
  const mobi = openMobi(bytes)
  const book = mobi.kf8
    ? await convertKf8(readKf8(mobi))
    : await convertMobi6(readMobi6(mobi))
  return writeEpub(book)
}
