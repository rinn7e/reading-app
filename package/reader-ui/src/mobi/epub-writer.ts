/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type Zippable, zipSync } from 'fflate'

import { xmlAttr, xmlText } from './xhtml'

// Writes an EPUB 3 book, the same bytes for the same content: the files in
// the order given, every one dated the same, no random id. With the same
// release of fflate, deflate gives the same bytes on every device (a test
// pins the bytes a fixture converts to, so a change of fflate shows)

// One file of the book, by its path inside the folder of the package
// (`OEBPS/`)
export interface EpubItem {
  id: string
  href: string
  mediaType: string
  properties: string[]
  bytes: Uint8Array
}

// An entry of the table of contents: its label, and its file and place from
// the folder of the package, or none for a heading
export interface EpubTocEntry {
  label: string
  href: string | null
  children: EpubTocEntry[]
}

export interface EpubMetadata {
  identifier: string
  title: string
  authors: string[]
  language: string | null
  publisher: string | null
  published: string | null
  description: string | null
  subjects: string[]
  rights: string | null
}

export interface EpubBook {
  metadata: EpubMetadata
  // Every file of the book but the nav page, in the order written
  items: EpubItem[]
  // The pages, in reading order; one that is not read in turn (an empty
  // page at the end of a Kindle book) is left out of the turns
  spine: { id: string; linear: boolean }[]
  toc: EpubTocEntry[]
  // `rtl` for a book read from right to left
  direction: string | null
  // What made the book, kept in its package: the version of the converter
  // that wrote it (`r7e:converter`)
  generator: string
}

const PACKAGE = 'OEBPS'

// Every file is dated this: a date of the local time, which the zip keeps
// (fflate reads it in local time), so the same in every time zone; the
// earliest a zip can keep
const ZIP_TIME = new Date(1980, 0, 1, 0, 0, 0)

// The EPUB 3 package asks when the book was last changed: the converted
// book says the same on every device
const MODIFIED = '2000-01-01T00:00:00Z'

const encoder = new TextEncoder()

const navPage = (
  title: string,
  language: string | null,
  toc: EpubTocEntry[],
) => {
  const list = (entries: EpubTocEntry[]): string =>
    `<ol>${entries
      .map((entry) => {
        const label = xmlText(entry.label === '' ? '*' : entry.label)
        const head =
          entry.href === null
            ? `<span>${label}</span>`
            : `<a href="${xmlAttr(entry.href)}">${label}</a>`
        return `<li>${head}${entry.children.length === 0 ? '' : list(entry.children)}</li>`
      })
      .join('')}</ol>`
  const lang =
    language === null
      ? ''
      : ` lang="${xmlAttr(language)}" xml:lang="${xmlAttr(language)}"`
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<!DOCTYPE html>',
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"${lang}>`,
    `<head><meta charset="utf-8"/><title>${xmlText(title)}</title></head>`,
    '<body>',
    `<nav epub:type="toc" id="toc"><h1>${xmlText(title)}</h1>${list(toc)}</nav>`,
    '</body>',
    '</html>',
    '',
  ].join('\n')
}

const packageDocument = (book: EpubBook): string => {
  const { metadata } = book
  const optional = (tag: string, value: string | null) =>
    value === null || value.trim() === ''
      ? []
      : [`<dc:${tag}>${xmlText(value)}</dc:${tag}>`]
  const cover = book.items.find((item) =>
    item.properties.includes('cover-image'),
  )
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" prefix="r7e: https://reader.rinn7e.com/ns/epub#">`,
    '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">',
    `<dc:identifier id="book-id">${xmlText(metadata.identifier)}</dc:identifier>`,
    `<dc:title>${xmlText(metadata.title)}</dc:title>`,
    ...metadata.authors.map(
      (author) => `<dc:creator>${xmlText(author)}</dc:creator>`,
    ),
    `<dc:language>${xmlText(metadata.language ?? 'und')}</dc:language>`,
    ...optional('publisher', metadata.publisher),
    ...optional('date', metadata.published),
    ...optional('description', metadata.description),
    ...metadata.subjects.map(
      (subject) => `<dc:subject>${xmlText(subject)}</dc:subject>`,
    ),
    ...optional('rights', metadata.rights),
    `<meta property="dcterms:modified">${MODIFIED}</meta>`,
    `<meta property="r7e:converter">${xmlText(book.generator)}</meta>`,
    ...(cover === undefined
      ? []
      : [`<meta name="cover" content="${xmlAttr(cover.id)}"/>`]),
    '</metadata>',
    '<manifest>',
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    ...book.items.map(
      (item) =>
        `<item id="${xmlAttr(item.id)}" href="${xmlAttr(item.href)}" media-type="${xmlAttr(item.mediaType)}"${
          item.properties.length === 0
            ? ''
            : ` properties="${xmlAttr(item.properties.join(' '))}"`
        }/>`,
    ),
    '</manifest>',
    `<spine${book.direction === null ? '' : ` page-progression-direction="${xmlAttr(book.direction)}"`}>`,
    ...book.spine.map(
      ({ id, linear }) =>
        `<itemref idref="${xmlAttr(id)}"${linear ? '' : ' linear="no"'}/>`,
    ),
    '</spine>',
    '</package>',
    '',
  ].join('\n')
}

const CONTAINER = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">',
  '<rootfiles>',
  `<rootfile full-path="${PACKAGE}/content.opf" media-type="application/oebps-package+xml"/>`,
  '</rootfiles>',
  '</container>',
  '',
].join('\n')

// The book as one zip: `mimetype` first and stored, as EPUB asks, then the
// container, the package, the nav page and the files in their order
export const writeEpub = (book: EpubBook): Uint8Array => {
  const files: Zippable = {
    mimetype: [encoder.encode('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': encoder.encode(CONTAINER),
    [`${PACKAGE}/content.opf`]: encoder.encode(packageDocument(book)),
    [`${PACKAGE}/nav.xhtml`]: encoder.encode(
      navPage(book.metadata.title, book.metadata.language, book.toc),
    ),
  }
  for (const item of book.items) {
    files[`${PACKAGE}/${item.href}`] = item.bytes
  }
  return zipSync(files, { level: 6, mtime: ZIP_TIME })
}
