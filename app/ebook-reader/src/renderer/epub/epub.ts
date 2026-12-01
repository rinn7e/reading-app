/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as S from 'fp-ts/string'

import { type BooksApi } from '../../shared/api'

// An EPUB book, read in the page: a zip whose `META-INF/container.xml`
// names its package file (the OPF: title, author, the files and the order
// of the chapters, the spine), and whose table of contents is a nav page
// (EPUB 3) or an NCX file (EPUB 2). Chapters are XHTML pages, shown through
// the sanitizer of the shared reader like an article, so every reading
// setting applies. The page never holds the whole book: it reads the files
// it needs from the app one by one (`BookSource`), the package and the
// contents on opening, a chapter and its images when it shows them

// The made-up site a book lives on: a link inside a book resolves to it, and
// the reader goes to that chapter instead of opening it
export const BOOK_ORIGIN = 'https://book.invalid/'

// A piece of the label of an entry, with the emphasis the book gives it
export interface LabelRun {
  text: string
  bold: boolean
  italic: boolean
}

export const LabelRunEq: EqClass.Eq<LabelRun> = EqClass.struct<LabelRun>({
  text: S.Eq,
  bold: B.Eq,
  italic: B.Eq,
})

export interface TocEntry {
  label: string
  // The label in pieces, keeping only bold and italic (`<b>`, `<strong>`,
  // `<i>`, `<em>`) of the nav page, so the contents can show them without
  // taking any HTML of the book; one plain piece from an NCX file, whose
  // labels are text only
  runs: LabelRun[]
  // The file of the chapter, from the root of the zip, and the place in it;
  // none for a heading that only groups its entries (`January 2018`)
  path: string | null
  fragment: string | null
  children: TocEntry[]
}

// Reads one file of a book by its name from the root of the zip
export type ReadFile = (path: string) => Promise<Uint8Array>

// Where the files of a book come from: the names of its files and one file
// read when asked (`book_entries` and `book_entry` of the app, `sourceOf`)
export interface BookSource {
  names: string[]
  read: ReadFile
}

// The files of a book of the library, read from the app one by one when
// asked
export const sourceOf = async (
  books: Pick<BooksApi, 'entries' | 'entry'>,
  id: string,
): Promise<BookSource> => ({
  names: await books.entries(id),
  read: (path) => books.entry(id, path),
})

export interface Epub {
  title: string
  author: string | null
  // The chapters in reading order (the spine): their files
  chapters: string[]
  toc: TocEntry[]
  // The names of its files, from the root of the zip: its chapters and
  // images are read by name when shown, from the book of its id
  names: string[]
  // The media type of each file the package lists
  mediaTypes: Record<string, string>
}

const decoder = new TextDecoder()

const textOf = async (
  { names, read }: BookSource,
  path: string,
): Promise<string> => {
  if (!names.includes(path)) {
    throw new Error(`The book has no file ${path}`)
  }
  return decoder.decode(await read(path))
}

const xmlOf = (text: string): Document =>
  new DOMParser().parseFromString(text, 'application/xml')

// The elements of a name, whatever their namespace
const byTag = (root: Document | Element, name: string): Element[] =>
  Array.from(root.getElementsByTagNameNS('*', name))

// A path inside the zip, from the file it is written in: `../Text/c1.xhtml`
// from `OEBPS/nav/toc.xhtml` is `OEBPS/Text/c1.xhtml`. The fragment apart
export const resolvePath = (
  from: string,
  href: string,
): { path: string; fragment: string | null } => {
  const url = new URL(href, `${BOOK_ORIGIN}${from}`)
  return {
    path: decodeURIComponent(url.pathname.replace(/^\//, '')),
    fragment: url.hash === '' ? null : decodeURIComponent(url.hash.slice(1)),
  }
}

const cleanText = (text: string | null | undefined): string =>
  (text ?? '').replace(/\s+/g, ' ').trim()

const BOLD = new Set(['b', 'strong'])
const ITALIC = new Set(['i', 'em'])

// The text of an element in pieces by emphasis, spaces collapsed as in
// `cleanText`, so the pieces joined are its label
export const labelRuns = (element: Element | undefined): LabelRun[] => {
  const raw: LabelRun[] = []
  const walk = (node: Node, bold: boolean, italic: boolean) => {
    if (node.nodeType === 3) {
      raw.push({ text: node.textContent ?? '', bold, italic })
    } else if (node.nodeType === 1) {
      const name = (node as Element).localName
      for (const child of Array.from(node.childNodes)) {
        walk(child, bold || BOLD.has(name), italic || ITALIC.has(name))
      }
    }
  }
  if (element !== undefined) {
    walk(element, false, false)
  }
  const runs: LabelRun[] = []
  for (const run of raw) {
    const last = runs.at(-1)
    let text = run.text.replace(/\s+/g, ' ')
    if ((last?.text.endsWith(' ') ?? true) && text.startsWith(' ')) {
      text = text.slice(1)
    }
    if (text === '') {
      continue
    }
    if (
      last !== undefined &&
      last.bold === run.bold &&
      last.italic === run.italic
    ) {
      last.text += text
    } else {
      runs.push({ ...run, text })
    }
  }
  const last = runs.at(-1)
  if (last !== undefined) {
    last.text = last.text.trimEnd()
    if (last.text === '') {
      runs.pop()
    }
  }
  return runs
}

const plainRuns = (label: string): LabelRun[] =>
  label === '' ? [] : [{ text: label, bold: false, italic: false }]

// EPUB 3: the `<nav epub:type="toc">` of the nav page, its nested lists
const navToc = (text: string, navPath: string) => {
  const doc = new DOMParser().parseFromString(text, 'application/xhtml+xml')
  const navs = byTag(doc, 'nav')
  const toc =
    navs.find(
      (nav) =>
        nav.getAttributeNS('http://www.idpf.org/2007/ops', 'type') === 'toc' ||
        nav.getAttribute('epub:type') === 'toc',
    ) ?? navs[0]
  const list = toc === undefined ? undefined : byTag(toc, 'ol')[0]
  const entriesOf = (ol: Element): TocEntry[] =>
    Array.from(ol.children)
      .filter((li) => li.localName === 'li')
      .flatMap((li): TocEntry[] => {
        const link = Array.from(li.children).find((c) => c.localName === 'a')
        const sub = Array.from(li.children).find((c) => c.localName === 'ol')
        const children = sub === undefined ? [] : entriesOf(sub)
        const href = link?.getAttribute('href')
        if (link === undefined || href === null || href === undefined) {
          // A heading with no link of its own groups its entries under its
          // label (`<span>January 2018</span>` before them)
          const heading = Array.from(li.children).find(
            (c) => c.localName !== 'ol',
          )
          const label = cleanText(heading?.textContent)
          return label === ''
            ? children
            : [
                {
                  label,
                  runs: labelRuns(heading),
                  path: null,
                  fragment: null,
                  children,
                },
              ]
        }
        return [
          {
            label: cleanText(link.textContent),
            runs: labelRuns(link),
            ...resolvePath(navPath, href),
            children,
          },
        ]
      })
  return list === undefined ? [] : entriesOf(list)
}

// EPUB 2: the `navMap` of the NCX file, its nested `navPoint`s
const ncxToc = (text: string, ncxPath: string): TocEntry[] => {
  const doc = xmlOf(text)
  const map = byTag(doc, 'navMap')[0]
  const entriesOf = (parent: Element): TocEntry[] =>
    Array.from(parent.children)
      .filter((child) => child.localName === 'navPoint')
      .flatMap((point): TocEntry[] => {
        const label = byTag(point, 'text')[0]?.textContent
        const src = byTag(point, 'content')[0]?.getAttribute('src')
        const children = entriesOf(point)
        if (src === null || src === undefined) {
          return cleanText(label) === ''
            ? children
            : [
                {
                  label: cleanText(label),
                  runs: plainRuns(cleanText(label)),
                  path: null,
                  fragment: null,
                  children,
                },
              ]
        }
        return [
          {
            label: cleanText(label),
            runs: plainRuns(cleanText(label)),
            ...resolvePath(ncxPath, src),
            children,
          },
        ]
      })
  return map === undefined ? [] : entriesOf(map)
}

// Reads a book from its files, only the package and the contents, or says
// why it cannot
export const openEpub = async (source: BookSource): Promise<Epub> => {
  const files = new Set(source.names)
  const container = xmlOf(await textOf(source, 'META-INF/container.xml'))
  const opfPath = byTag(container, 'rootfile')[0]?.getAttribute('full-path')
  if (opfPath === null || opfPath === undefined) {
    throw new Error('The book names no package file')
  }
  const opf = xmlOf(await textOf(source, opfPath))
  const manifest = new Map<
    string,
    { path: string; mediaType: string; properties: string }
  >()
  const mediaTypes: Record<string, string> = {}
  for (const item of byTag(opf, 'item')) {
    const id = item.getAttribute('id')
    const href = item.getAttribute('href')
    if (id === null || href === null) {
      continue
    }
    const { path } = resolvePath(opfPath, href)
    const mediaType = item.getAttribute('media-type') ?? ''
    manifest.set(id, {
      path,
      mediaType,
      properties: item.getAttribute('properties') ?? '',
    })
    mediaTypes[path] = mediaType
  }
  const spine = byTag(opf, 'spine')[0]
  const chapters = byTag(opf, 'itemref')
    .filter((ref) => ref.getAttribute('linear') !== 'no')
    .map((ref) => manifest.get(ref.getAttribute('idref') ?? '')?.path)
    .filter((path): path is string => path !== undefined && files.has(path))
  if (chapters.length === 0) {
    throw new Error('The book has no chapter to read')
  }
  const nav = [...manifest.values()].find((item) =>
    item.properties.split(/\s+/).includes('nav'),
  )
  const ncxId = spine?.getAttribute('toc')
  const ncx =
    (ncxId === null || ncxId === undefined ? undefined : manifest.get(ncxId)) ??
    [...manifest.values()].find(
      (item) => item.mediaType === 'application/x-dtbncx+xml',
    )
  let toc: TocEntry[] = []
  try {
    toc =
      nav !== undefined && files.has(nav.path)
        ? navToc(await textOf(source, nav.path), nav.path)
        : ncx !== undefined && files.has(ncx.path)
          ? ncxToc(await textOf(source, ncx.path), ncx.path)
          : []
  } catch {
    // A broken table of contents leaves the book readable, chapter by
    // chapter
    toc = []
  }
  const title = cleanText(byTag(opf, 'title')[0]?.textContent)
  const author = cleanText(byTag(opf, 'creator')[0]?.textContent)
  return {
    title: title === '' ? 'Untitled' : title,
    author: author === '' ? null : author,
    chapters,
    toc,
    names: source.names,
    mediaTypes,
  }
}

// The chapter a place of the table of contents is in
export const chapterOf = (epub: Epub, path: string): number =>
  epub.chapters.indexOf(path)

// How many images of a chapter are asked of the app at the same time: a
// picture book with hundreds of them does not start hundreds of reads
const IMAGES_AT_ONCE = 4

// Makes the address of an image of a chapter from its bytes and its media
// type, freed with `URL.revokeObjectURL` when the chapter is left
export type ImageUrl = (bytes: Uint8Array, type: string) => string

export const blobUrl: ImageUrl = (bytes, type) =>
  URL.createObjectURL(new Blob([bytes as BlobPart], { type }))

// The content of a chapter, for the sanitizer: the HTML of its body, its
// images read from the book and turned into `blob:` addresses (`images`,
// one per file, to free when the chapter is left), and the address its
// links resolve from
export const chapterContent = async (
  epub: Epub,
  index: number,
  read: ReadFile,
  imageUrl: ImageUrl = blobUrl,
): Promise<{ html: string; base: string; images: string[] }> => {
  const path = epub.chapters[index]
  if (path === undefined) {
    return { html: '', base: BOOK_ORIGIN, images: [] }
  }
  const text = await textOf({ names: epub.names, read }, path)
  let doc = new DOMParser().parseFromString(text, 'application/xhtml+xml')
  // Not well formed XHTML: read it as HTML, which forgives
  if (doc.getElementsByTagName('parsererror').length > 0) {
    doc = new DOMParser().parseFromString(text, 'text/html')
  }
  const body = byTag(doc, 'body')[0]
  if (body === undefined) {
    return { html: '', base: `${BOOK_ORIGIN}${path}`, images: [] }
  }
  const imagesOf = byTag(body, 'img').map((image) => {
    const src = image.getAttribute('src')
    return { image, path: src === null ? null : resolvePath(path, src).path }
  })
  // Each image file once, a few asked at the same time; one the book does
  // not have, or cannot give, is left out
  const paths = [
    ...new Set(
      imagesOf.flatMap(({ path: each }) =>
        each !== null && epub.names.includes(each) ? [each] : [],
      ),
    ),
  ]
  const files: (Uint8Array | null)[] = []
  for (let at = 0; at < paths.length; at += IMAGES_AT_ONCE) {
    files.push(
      ...(await Promise.all(
        paths
          .slice(at, at + IMAGES_AT_ONCE)
          .map((each) => read(each).catch(() => null)),
      )),
    )
  }
  const made = new Map<string, string>()
  paths.forEach((each, index) => {
    const bytes = files[index]
    if (bytes !== null && bytes !== undefined) {
      made.set(each, imageUrl(bytes, epub.mediaTypes[each] ?? ''))
    }
  })
  for (const { image, path: each } of imagesOf) {
    const url = each === null ? undefined : made.get(each)
    if (url === undefined) {
      image.removeAttribute('src')
    } else {
      image.setAttribute('src', url)
    }
  }
  return {
    html: new XMLSerializer()
      .serializeToString(body)
      .replace(/^<body[^>]*>|<\/body>$/g, ''),
    base: `${BOOK_ORIGIN}${path}`,
    images: [...made.values()],
  }
}

// Frees the images of a chapter left
export const freeImages = (images: string[]): void => {
  for (const url of images) URL.revokeObjectURL(url)
}
