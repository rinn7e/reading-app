/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// Writes a page of a converted book as XHTML, by hand rather than with
// `XMLSerializer`: the browsers escape and spell a few things their own way,
// and the same Kindle book must give the same bytes on every device (a Mac,
// an iPhone, a browser of any engine). What is parsed is the same
// everywhere (the HTML parser and well formed XML are standards), and this
// writes it one way only. It also makes the markup of a Kindle book well
// formed XML: elements and attributes whose names XML refuses (`mbp:nu`,
// `filepos=`) are left out, their content kept, and characters XML refuses
// are dropped

const XHTML = 'http://www.w3.org/1999/xhtml'
const SVG = 'http://www.w3.org/2000/svg'
const MATHML = 'http://www.w3.org/1998/Math/MathML'

const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
])

// Elements left out with their content: scripts, and the guide of a MOBI 6
// book, which the package of the EPUB says instead
const DROPPED = new Set(['script', 'noscript', 'guide', 'head', 'title'])

const NAME = /^[A-Za-z_][A-Za-z0-9._-]*$/
// The prefixes the page declares on its root (`page`), and `xml:`
const PREFIXED = /^(?:xml|xlink|epub):[A-Za-z_][A-Za-z0-9._-]*$/

// Characters XML 1.0 refuses: controls, the two non-characters of the
// first plane, and a surrogate alone
const NOT_XML =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g

export const xmlText = (value: string): string =>
  value
    .replace(NOT_XML, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

export const xmlAttr = (value: string): string =>
  xmlText(value)
    .replace(/"/g, '&quot;')
    .replace(/\t/g, '&#9;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;')

const isElement = (node: Node): node is Element => node.nodeType === 1

const attributesOf = (element: Element): string =>
  Array.from(element.attributes)
    .filter(
      ({ name }) =>
        (NAME.test(name) || PREFIXED.test(name)) &&
        name !== 'xmlns' &&
        !/^on/i.test(name),
    )
    .map(({ name, value }) => ` ${name}="${xmlAttr(value)}"`)
    .join('')

const serializeNode = (node: Node, out: string[]): void => {
  switch (node.nodeType) {
    case 3: // text
    case 4: // CDATA
      out.push(xmlText(node.nodeValue ?? ''))
      return
    case 1:
      if (isElement(node)) {
        serializeElement(node, out)
      }
      return
    default:
      // Comments, processing instructions and doctypes are left out
      return
  }
}

const serializeChildren = (node: Node, out: string[]): void => {
  for (const child of Array.from(node.childNodes)) {
    serializeNode(child, out)
  }
}

const serializeElement = (element: Element, out: string[]): void => {
  const ns = element.namespaceURI
  const foreign = ns === SVG || ns === MATHML
  // An HTML element is written in lower case; SVG keeps its case
  // (`viewBox`, `linearGradient`)
  const name = foreign ? element.localName : element.localName.toLowerCase()
  if (!foreign && DROPPED.has(name)) {
    return
  }
  if (!NAME.test(name)) {
    serializeChildren(element, out)
    return
  }
  const parentNs = element.parentElement?.namespaceURI ?? XHTML
  const declare =
    foreign && parentNs !== ns ? ` xmlns="${ns === SVG ? SVG : MATHML}"` : ''
  out.push(`<${name}${declare}${attributesOf(element)}`)
  if (element.childNodes.length === 0 && (foreign || VOID.has(name))) {
    out.push('/>')
    return
  }
  out.push('>')
  if (!foreign && VOID.has(name)) {
    // A void element of HTML has no content, whatever the markup said
    out.push(`</${name}>`)
    return
  }
  serializeChildren(element, out)
  out.push(`</${name}>`)
}

// An element and its content, as XHTML
export const serializeXhtml = (element: Element): string => {
  const out: string[] = []
  serializeElement(element, out)
  return out.join('')
}

export interface Page {
  title: string
  language: string | null
  dir: string | null
  // The stylesheets of the page, from its folder
  styles: string[]
  // CSS of the page itself, from its `<style>` elements
  css: string
  // The body, from `serializeXhtml`
  body: string
}

// A page of the book as a whole XHTML document
export const xhtmlPage = ({
  title,
  language,
  dir,
  styles,
  css,
  body,
}: Page): string => {
  const lang =
    language === null
      ? ''
      : ` lang="${xmlAttr(language)}" xml:lang="${xmlAttr(language)}"`
  const direction = dir === null ? '' : ` dir="${xmlAttr(dir)}"`
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<!DOCTYPE html>',
    `<html xmlns="${XHTML}" xmlns:epub="http://www.idpf.org/2007/ops" xmlns:xlink="http://www.w3.org/1999/xlink"${lang}${direction}>`,
    '<head>',
    '<meta charset="utf-8"/>',
    `<title>${xmlText(title)}</title>`,
    ...styles.map(
      (href) =>
        `<link rel="stylesheet" type="text/css" href="${xmlAttr(href)}"/>`,
    ),
    ...(css.trim() === '' ? [] : [`<style>${xmlText(css)}</style>`]),
    '</head>',
    body,
    '</html>',
    '',
  ].join('\n')
}

// Markup of a Kindle book as a document: XML when it is well formed, else
// HTML, which forgives. The doctype goes first, so no parser reads the named
// entities of XHTML (`&nbsp;`) as some do and others do not: such a page is
// read as HTML everywhere. Elements closed as XML closes them (`<a id="x"/>`)
// are closed for the HTML parser, which would leave them open
export const parseMarkup = (markup: string): Document => {
  const bare = markup.replace(/<!DOCTYPE[^>[]*(?:\[[^\]]*\])?\s*>/i, '')
  const xml = new DOMParser().parseFromString(bare, 'application/xhtml+xml')
  if (
    xml.getElementsByTagName('parsererror').length === 0 &&
    xml.documentElement.namespaceURI === XHTML
  ) {
    return xml
  }
  const closed = bare.replace(
    /<([A-Za-z][A-Za-z0-9:_-]*)(\s[^<>]*?)?\s*\/>/g,
    (whole, name: string, attributes: string | undefined) =>
      VOID.has(name.toLowerCase())
        ? whole
        : `<${name}${attributes ?? ''}></${name}>`,
  )
  return new DOMParser().parseFromString(closed, 'text/html')
}
