/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 *
 * Ported from `mobi.js` of foliate-js
 * (https://github.com/johnfactotum/foliate-js), under its MIT license:
 *
 * MIT License
 *
 * Copyright (c) 2022 John Factotum
 *
 * Permission is hereby granted, free of charge, to any person obtaining a
 * copy of this software and associated documentation files (the
 * "Software"), to deal in the Software without restriction, including
 * without limitation the rights to use, copy, modify, merge, publish,
 * distribute, sublicense, and/or sell copies of the Software, and to permit
 * persons to whom the Software is furnished to do so, subject to the
 * following conditions:
 *
 * The above copyright notice and this permission notice shall be included
 * in all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS
 * OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
 * MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN
 * NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
 * DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
 * OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
 * USE OR OTHER DEALINGS IN THE SOFTWARE.
 */
import { unzlibSync } from 'fflate'

// A Kindle book read: a Palm database (PDB) whose first record holds the
// headers (PalmDOC, MOBI, EXTH), then the records of its text, compressed,
// then its images and fonts. MOBI 6 keeps its text as one HTML stream cut
// into sections by page breaks, with `filepos` links (byte offsets into the
// text); KF8 (AZW3, and the newer MOBI that holds both, read from its KF8
// part) keeps XHTML pages as skeletons and fragments, CSS in flows, and
// `kindle:` addresses between them. This reads what the converter
// (`convert.ts`) needs, from the bytes of the whole file, and never the
// encrypted text of a book with DRM: `openMobi` refuses it first, which
// `mobi.js` does not do

// Why a Kindle book is not read: it is encrypted (a purchase of the Kindle
// store), as only a Kindle app can open it. The app and the browser give
// the same words (`KINDLE_DRM` of `src-tauri/src/kindle.rs`)
export const KINDLE_DRM = 'Locked by Kindle DRM'

export class KindleDrmError extends Error {
  constructor() {
    super(KINDLE_DRM)
  }
}

const ascii = (bytes: Uint8Array): string => String.fromCharCode(...bytes)

// Whether a file is a Kindle book, by its first bytes: a Palm database of
// type `BOOK` and creator `MOBI`, the type a PDB keeps at offset 60
export const isMobi = (head: Uint8Array): boolean =>
  head.length >= 68 && ascii(head.subarray(60, 68)) === 'BOOKMOBI'

// --- Reading numbers and strings out of records

// A number of 1, 2 or 4 bytes, big endian, 0 past the end of the record
const uint = (bytes: Uint8Array, at: number, length: 1 | 2 | 4): number => {
  if (at < 0 || at + length > bytes.length) {
    return 0
  }
  let value = 0
  for (let i = 0; i < length; i++) {
    value = value * 256 + (bytes[at + i] ?? 0)
  }
  return value
}

const u8 = (bytes: Uint8Array, at: number) => uint(bytes, at, 1)
const u16 = (bytes: Uint8Array, at: number) => uint(bytes, at, 2)
const u32 = (bytes: Uint8Array, at: number) => uint(bytes, at, 4)

const NONE = 0xffffffff

const utf8 = new TextDecoder()
const text = (bytes: Uint8Array, at: number, length: number): string =>
  utf8.decode(bytes.subarray(at, at + length))

const ENCODINGS: Record<number, string> = {
  1252: 'windows-1252',
  65001: 'utf-8',
}

const decoderOf = (encoding: number): TextDecoder =>
  new TextDecoder(ENCODINGS[encoding] ?? 'utf-8')

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

// A number of up to 4 bytes of 7 bits, the last one marked by its high bit
const varLen = (
  bytes: Uint8Array,
  at: number,
): { value: number; length: number } => {
  let value = 0
  let length = 0
  for (const byte of bytes.subarray(at, at + 4)) {
    value = ((value << 7) | (byte & 0x7f)) >>> 0
    length++
    if (byte & 0x80) {
      break
    }
  }
  return { value, length }
}

// The same, read backwards from the end, its first byte marked
const varLenFromEnd = (bytes: Uint8Array): number => {
  let value = 0
  for (const byte of bytes.subarray(-4)) {
    if (byte & 0x80) {
      value = 0
    }
    value = (value << 7) | (byte & 0x7f)
  }
  return value
}

const bitsSet = (x: number): number => {
  let count = 0
  for (let n = x; n > 0; n >>= 1) {
    count += n & 1
  }
  return count
}

const zerosAtEnd = (x: number): number => {
  let count = 0
  for (let n = x; n !== 0 && (n & 1) === 0; n >>= 1) {
    count++
  }
  return count
}

// --- The headers

interface PalmDoc {
  compression: number
  numTextRecords: number
  encryption: number
}

interface MobiHeader {
  length: number
  encoding: number
  uid: number
  version: number
  title: Uint8Array
  language: string | null
  resourceStart: number
  huffcdic: number
  numHuffcdic: number
  exthFlag: number
  trailingFlags: number
  indx: number
}

interface Kf8Header {
  resourceStart: number
  fdst: number
  frag: number
  skel: number
  guide: number
}

// What the EXTH header tells of a book, by the names of `mobi.js`
export interface Exth {
  creator: string[]
  publisher: string | null
  description: string | null
  isbn: string | null
  subject: string[]
  date: string | null
  contributor: string[]
  rights: string | null
  asin: string | null
  boundary: number | null
  coverOffset: number | null
  thumbnailOffset: number | null
  title: string | null
  language: string[]
  pageProgressionDirection: string | null
}

interface Headers {
  palmdoc: PalmDoc
  mobi: MobiHeader
  exth: Exth | null
  kf8: Kf8Header | null
}

const MOBI_LANG: Record<number, (string | null)[]> = {
  1: [
    'ar',
    'ar-SA',
    'ar-IQ',
    'ar-EG',
    'ar-LY',
    'ar-DZ',
    'ar-MA',
    'ar-TN',
    'ar-OM',
    'ar-YE',
    'ar-SY',
    'ar-JO',
    'ar-LB',
    'ar-KW',
    'ar-AE',
    'ar-BH',
    'ar-QA',
  ],
  2: ['bg'],
  3: ['ca'],
  4: ['zh', 'zh-TW', 'zh-CN', 'zh-HK', 'zh-SG'],
  5: ['cs'],
  6: ['da'],
  7: ['de', 'de-DE', 'de-CH', 'de-AT', 'de-LU', 'de-LI'],
  8: ['el'],
  9: [
    'en',
    'en-US',
    'en-GB',
    'en-AU',
    'en-CA',
    'en-NZ',
    'en-IE',
    'en-ZA',
    'en-JM',
    null,
    'en-BZ',
    'en-TT',
    'en-ZW',
    'en-PH',
  ],
  10: [
    'es',
    'es-ES',
    'es-MX',
    null,
    'es-GT',
    'es-CR',
    'es-PA',
    'es-DO',
    'es-VE',
    'es-CO',
    'es-PE',
    'es-AR',
    'es-EC',
    'es-CL',
    'es-UY',
    'es-PY',
    'es-BO',
    'es-SV',
    'es-HN',
    'es-NI',
    'es-PR',
  ],
  11: ['fi'],
  12: ['fr', 'fr-FR', 'fr-BE', 'fr-CA', 'fr-CH', 'fr-LU', 'fr-MC'],
  13: ['he'],
  14: ['hu'],
  15: ['is'],
  16: ['it', 'it-IT', 'it-CH'],
  17: ['ja'],
  18: ['ko'],
  19: ['nl', 'nl-NL', 'nl-BE'],
  20: ['no', 'nb', 'nn'],
  21: ['pl'],
  22: ['pt', 'pt-BR', 'pt-PT'],
  23: ['rm'],
  24: ['ro'],
  25: ['ru'],
  26: ['hr', null, 'sr'],
  27: ['sk'],
  28: ['sq'],
  29: ['sv', 'sv-SE', 'sv-FI'],
  30: ['th'],
  31: ['tr'],
  32: ['ur'],
  33: ['id'],
  34: ['uk'],
  35: ['be'],
  36: ['sl'],
  37: ['et'],
  38: ['lv'],
  39: ['lt'],
  41: ['fa'],
  42: ['vi'],
  43: ['hy'],
  44: ['az'],
  45: ['eu'],
  46: ['hsb'],
  47: ['mk'],
  48: ['st'],
  49: ['ts'],
  50: ['tn'],
  52: ['xh'],
  53: ['zu'],
  54: ['af'],
  55: ['ka'],
  56: ['fo'],
  57: ['hi'],
  58: ['mt'],
  59: ['se'],
  62: ['ms'],
  63: ['kk'],
  65: ['sw'],
  67: ['uz', null, 'uz-UZ'],
  68: ['tt'],
  69: ['bn'],
  70: ['pa'],
  71: ['gu'],
  72: ['or'],
  73: ['ta'],
  74: ['te'],
  75: ['kn'],
  76: ['ml'],
  77: ['as'],
  78: ['mr'],
  79: ['sa'],
  82: ['cy', 'cy-GB'],
  83: ['gl', 'gl-ES'],
  87: ['kok'],
  97: ['ne'],
  98: ['fy'],
}

const exthOf = (record: Uint8Array, encoding: number): Exth => {
  if (text(record, 0, 4) !== 'EXTH') {
    throw new Error('Invalid EXTH header')
  }
  const decoder = decoderOf(encoding)
  const exth: Exth = {
    creator: [],
    publisher: null,
    description: null,
    isbn: null,
    subject: [],
    date: null,
    contributor: [],
    rights: null,
    asin: null,
    boundary: null,
    coverOffset: null,
    thumbnailOffset: null,
    title: null,
    language: [],
    pageProgressionDirection: null,
  }
  const count = u32(record, 8)
  let at = 12
  for (let i = 0; i < count && at + 8 <= record.length; i++) {
    const type = u32(record, at)
    const length = u32(record, at + 4)
    if (length < 8) {
      break
    }
    const data = record.subarray(at + 8, at + length)
    const string = () => decoder.decode(data)
    const number = () => uint(data, 0, data.length === 4 ? 4 : 2)
    switch (type) {
      case 100:
        exth.creator.push(string())
        break
      case 101:
        exth.publisher = string()
        break
      case 103:
        exth.description = string()
        break
      case 104:
        exth.isbn = string()
        break
      case 105:
        exth.subject.push(string())
        break
      case 106:
        exth.date = string()
        break
      case 108:
        exth.contributor.push(string())
        break
      case 109:
        exth.rights = string()
        break
      case 113:
        exth.asin = string()
        break
      case 121:
        exth.boundary = number()
        break
      case 201:
        exth.coverOffset = number()
        break
      case 202:
        exth.thumbnailOffset = number()
        break
      case 503:
        exth.title = string()
        break
      case 524:
        exth.language.push(string())
        break
      case 527:
        exth.pageProgressionDirection = string()
        break
    }
    at += length
  }
  return exth
}

// The headers of record 0, or of the first record of the KF8 part; refused
// when the book is encrypted, before anything else is read
const headersOf = (record: Uint8Array): Headers => {
  const palmdoc: PalmDoc = {
    compression: u16(record, 0),
    numTextRecords: u16(record, 8),
    encryption: u16(record, 12),
  }
  if (text(record, 16, 4) !== 'MOBI') {
    throw new Error('This file is not a Kindle book (no MOBI header)')
  }
  if (palmdoc.encryption !== 0) {
    throw new KindleDrmError()
  }
  const titleOffset = u32(record, 84)
  const localeLanguage = u8(record, 95)
  const localeRegion = u8(record, 94)
  const lang = MOBI_LANG[localeLanguage]
  const mobi: MobiHeader = {
    length: u32(record, 20),
    encoding: u32(record, 28),
    uid: u32(record, 32),
    version: u32(record, 36),
    title: record.subarray(titleOffset, titleOffset + u32(record, 88)),
    language: lang?.[localeRegion >> 2] ?? lang?.[0] ?? null,
    resourceStart: u32(record, 108),
    huffcdic: u32(record, 112),
    numHuffcdic: u32(record, 116),
    exthFlag: u32(record, 128),
    trailingFlags: u32(record, 240),
    indx: u32(record, 244),
  }
  const exth =
    mobi.exthFlag & 0x40
      ? exthOf(record.subarray(mobi.length + 16), mobi.encoding)
      : null
  const kf8 =
    mobi.version >= 8
      ? {
          resourceStart: u32(record, 108),
          fdst: u32(record, 192),
          frag: u32(record, 248),
          skel: u32(record, 252),
          guide: u32(record, 260),
        }
      : null
  return { palmdoc, mobi, exth, kf8 }
}

// --- Decompression

// PalmDOC: LZ77 with a 2 KB window, and a space folded into a letter
const decompressPalmDoc = (input: Uint8Array): Uint8Array => {
  const out: number[] = []
  for (let i = 0; i < input.length; i++) {
    const byte = input[i] ?? 0
    if (byte === 0) {
      out.push(0)
    } else if (byte <= 8) {
      for (const x of input.subarray(i + 1, i + 1 + byte)) {
        out.push(x)
      }
      i += byte
    } else if (byte <= 0x7f) {
      out.push(byte)
    } else if (byte <= 0xbf) {
      const pair = (byte << 8) | (input[i + 1] ?? 0)
      i++
      const distance = (pair & 0x3fff) >>> 3
      const length = (pair & 0x07) + 3
      for (let j = 0; j < length; j++) {
        out.push(out[out.length - distance] ?? 0)
      }
    } else {
      out.push(32, byte ^ 0x80)
    }
  }
  return Uint8Array.from(out)
}

const read32Bits = (bytes: Uint8Array, from: number): number => {
  const startByte = from >> 3
  const end = from + 32
  const endByte = end >> 3
  let bits = 0n
  for (let i = startByte; i <= endByte; i++) {
    bits = (bits << 8n) | BigInt(bytes[i] ?? 0)
  }
  return Number((bits >> (8n - BigInt(end & 7))) & 0xffffffffn)
}

// HUFF/CDIC: Huffman codes for the entries of a dictionary, an entry being
// itself compressed until it is first used
const huffcdic = (
  mobi: MobiHeader,
  record: (index: number) => Uint8Array,
): ((input: Uint8Array) => Uint8Array) => {
  const huff = record(mobi.huffcdic)
  if (text(huff, 0, 4) !== 'HUFF') {
    throw new Error('Invalid HUFF record')
  }
  const offset1 = u32(huff, 8)
  const offset2 = u32(huff, 12)
  const table1 = Array.from({ length: 256 }, (_, i) => {
    const x = u32(huff, offset1 + i * 4)
    return { found: (x & 0x80) !== 0, codeLength: x & 0x1f, value: x >>> 8 }
  })
  const table2 = [
    { min: 0, max: 0 },
    ...Array.from({ length: 32 }, (_, i) => ({
      min: u32(huff, offset2 + i * 8),
      max: u32(huff, offset2 + i * 8 + 4),
    })),
  ]
  const dictionary: { value: Uint8Array; done: boolean }[] = []
  for (let r = 1; r < mobi.numHuffcdic; r++) {
    const cdic = record(mobi.huffcdic + r)
    if (text(cdic, 0, 4) !== 'CDIC') {
      throw new Error('Invalid CDIC record')
    }
    const n = Math.min(1 << u32(cdic, 12), u32(cdic, 8) - dictionary.length)
    const buffer = cdic.subarray(u32(cdic, 4))
    for (let i = 0; i < n; i++) {
      const offset = u16(buffer, i * 2)
      const x = u16(buffer, offset)
      dictionary.push({
        value: buffer.slice(offset + 2, offset + 2 + (x & 0x7fff)),
        done: (x & 0x8000) !== 0,
      })
    }
  }
  const decompress = (input: Uint8Array): Uint8Array => {
    const parts: Uint8Array[] = []
    const bitLength = input.length * 8
    for (let i = 0; i < bitLength;) {
      const bits = read32Bits(input, i)
      const first = table1[bits >>> 24]
      if (first === undefined) {
        break
      }
      let { codeLength, value } = first
      if (!first.found) {
        while (
          codeLength < 32 &&
          bits >>> (32 - codeLength) < (table2[codeLength]?.min ?? 0)
        ) {
          codeLength += 1
        }
        value = table2[codeLength]?.max ?? 0
      }
      i += codeLength
      if (i > bitLength || codeLength === 0) {
        break
      }
      const code = value - (bits >>> (32 - codeLength))
      const entry = dictionary[code]
      if (entry === undefined) {
        throw new Error('Invalid HUFF code')
      }
      if (!entry.done) {
        entry.value = decompress(entry.value)
        entry.done = true
      }
      parts.push(entry.value)
    }
    return concat(...parts)
  }
  return decompress
}

// --- Indexes (INDX, TAGX, CNCX): the table of contents of KF8, its
// skeletons, fragments and guide

interface IndexEntry {
  name: string
  tags: Map<number, number[]>
}

interface IndexData {
  table: IndexEntry[]
  cncx: Map<number, string>
}

const indexData = (
  indxIndex: number,
  record: (index: number) => Uint8Array,
): IndexData => {
  const indx = record(indxIndex)
  if (text(indx, 0, 4) !== 'INDX') {
    throw new Error('Invalid INDX record')
  }
  const decoder = decoderOf(u32(indx, 28))
  const numRecords = u32(indx, 24)
  const tagx = indx.subarray(u32(indx, 4))
  if (text(tagx, 0, 4) !== 'TAGX') {
    throw new Error('Invalid TAGX section')
  }
  const numControlBytes = u32(tagx, 8)
  const tagTable = Array.from({ length: (u32(tagx, 4) - 12) / 4 }, (_, i) => ({
    tag: u8(tagx, 12 + i * 4),
    numValues: u8(tagx, 13 + i * 4),
    mask: u8(tagx, 14 + i * 4),
    end: u8(tagx, 15 + i * 4),
  }))

  const cncx = new Map<number, string>()
  let cncxOffset = 0
  for (let i = 0; i < u32(indx, 52); i++) {
    const strings = record(indxIndex + numRecords + i + 1)
    for (let pos = 0; pos < strings.length;) {
      const at = pos
      const { value, length } = varLen(strings, pos)
      pos += length
      cncx.set(
        cncxOffset + at,
        decoder.decode(strings.subarray(pos, pos + value)),
      )
      pos += value
    }
    cncxOffset += 0x10000
  }

  const table: IndexEntry[] = []
  for (let i = 0; i < numRecords; i++) {
    const entries = record(indxIndex + 1 + i)
    if (text(entries, 0, 4) !== 'INDX') {
      throw new Error('Invalid INDX record')
    }
    const idxt = u32(entries, 20)
    for (let j = 0; j < u32(entries, 24); j++) {
      const offset = u16(entries, idxt + 4 + 2 * j)
      const nameLength = u8(entries, offset)
      const name = text(entries, offset + 1, nameLength)
      const start = offset + 1 + nameLength
      const found: {
        tag: number
        count: number | null
        bytes: number | null
        numValues: number
      }[] = []
      let controlByte = 0
      let pos = start + numControlBytes
      for (const { tag, numValues, mask, end } of tagTable) {
        if (end & 1) {
          controlByte++
          continue
        }
        const value = u8(entries, start + controlByte) & mask
        if (value === mask) {
          if (bitsSet(mask) > 1) {
            const read = varLen(entries, pos)
            found.push({ tag, count: null, bytes: read.value, numValues })
            pos += read.length
          } else {
            found.push({ tag, count: 1, bytes: null, numValues })
          }
        } else {
          found.push({
            tag,
            count: value >> zerosAtEnd(mask),
            bytes: null,
            numValues,
          })
        }
      }
      const tags = new Map<number, number[]>()
      for (const { tag, count, bytes, numValues } of found) {
        const values: number[] = []
        if (count !== null) {
          for (let k = 0; k < count * numValues; k++) {
            const read = varLen(entries, pos)
            values.push(read.value)
            pos += read.length
          }
        } else {
          let taken = 0
          while (taken < (bytes ?? 0)) {
            const read = varLen(entries, pos)
            values.push(read.value)
            pos += read.length
            taken += read.length
          }
        }
        tags.set(tag, values)
      }
      table.push({ name, tags })
    }
  }
  return { table, cncx }
}

// An entry of the table of contents of KF8 (the NCX index): its label, and
// its place as a fragment and an offset in it
export interface NcxEntry {
  label: string
  pos: [number, number] | null
  children: NcxEntry[]
}

const ncxOf = (
  indxIndex: number,
  record: (index: number) => Uint8Array,
): NcxEntry[] => {
  const { table, cncx } = indexData(indxIndex, record)
  const items = table.map(({ tags }, index) => {
    const pos = tags.get(6)
    return {
      index,
      label: cncx.get(tags.get(3)?.[0] ?? -1) ?? '',
      headingLevel: tags.get(4)?.[0],
      pos:
        pos !== undefined && pos.length >= 2
          ? ([pos[0] ?? 0, pos[1] ?? 0] satisfies [number, number])
          : null,
      parent: tags.get(21)?.[0],
      firstChild: tags.get(22)?.[0],
    }
  })
  const entryOf = (item: (typeof items)[number], depth: number): NcxEntry => ({
    label: item.label,
    pos: item.pos,
    // A broken index never loops
    children:
      item.firstChild === undefined || depth > 32
        ? []
        : items
            .filter((each) => each.parent === item.index)
            .map((each) => entryOf(each, depth + 1)),
  })
  return items
    .filter((item) => item.headingLevel === 0)
    .map((item) => entryOf(item, 0))
}

// A font of KF8: obfuscated with a key, and compressed
const fontOf = (record: Uint8Array): Uint8Array => {
  const flags = u32(record, 8)
  const data = record.slice(u32(record, 12))
  if (flags & 0b10) {
    const keyLength = u32(record, 16)
    const keyStart = u32(record, 20)
    const key = record.subarray(keyStart, keyStart + keyLength)
    const length = Math.min(keyLength === 16 ? 1024 : 1040, data.length)
    for (let i = 0; i < length && key.length > 0; i++) {
      data[i] = (data[i] ?? 0) ^ (key[i % key.length] ?? 0)
    }
  }
  if (flags & 1) {
    try {
      return unzlibSync(data)
    } catch {
      // Kept as it is, as `mobi.js` keeps it
    }
  }
  return data
}

// --- The book

// What a Kindle book tells of itself, for the package of the EPUB
export interface KindleMetadata {
  identifier: string
  title: string
  authors: string[]
  publisher: string | null
  language: string | null
  published: string | null
  description: string | null
  subjects: string[]
  rights: string | null
}

// Text with HTML entities read as the characters they stand for, as the
// EXTH header of some books keeps them
export const unescapeHtml = (value: string | null): string | null => {
  if (value === null || value === '') {
    return value
  }
  const doc = new DOMParser().parseFromString(
    `<textarea>${value.replace(/<\/textarea/gi, '')}</textarea>`,
    'text/html',
  )
  return doc.querySelector('textarea')?.textContent ?? value
}

export interface Mobi {
  // The records of the file, from the start of the part read (KF8 in a
  // file that holds both)
  record: (index: number) => Uint8Array
  // A record by its number in the whole file
  fileRecord: (index: number) => Uint8Array
  numRecords: number
  // The first record of the part read
  start: number
  headers: Headers
  kf8: boolean
  decode: (bytes: Uint8Array) => string
  // The text records, decompressed and with their trailing entries taken
  // off: record `index + 1` of the part
  text: (index: number) => Uint8Array
  // An image, font or other resource, by its index from the first resource
  resource: (index: number) => Uint8Array
  ncx: () => NcxEntry[] | null
  metadata: () => KindleMetadata
  // The index of the resource of the cover, when it names one
  coverIndex: () => number | null
}

// Opens a Kindle book from its bytes: its headers read, its compression
// known. Refuses an encrypted book (`KindleDrmError`), and a MOBI file that
// is not a book (`TEXtREAd` and other types of a PDB)
export const openMobi = (bytes: Uint8Array): Mobi => {
  if (!isMobi(bytes)) {
    throw new Error('This file is not a Kindle book')
  }
  const numRecords = u16(bytes, 76)
  const offsets = Array.from({ length: numRecords }, (_, i) =>
    u32(bytes, 78 + i * 8),
  )
  const fileRecord = (index: number): Uint8Array => {
    const start = offsets[index]
    if (start === undefined) {
      throw new RangeError('Record index out of bounds')
    }
    return bytes.subarray(start, offsets[index + 1] ?? bytes.length)
  }
  let headers = headersOf(fileRecord(0))
  // The images and fonts of a file that holds both are counted from the
  // header of its MOBI 6 part, as `mobi.js` counts them
  const resourceStart = headers.mobi.resourceStart
  let start = 0
  let kf8 = headers.mobi.version >= 8
  const boundary = headers.exth?.boundary ?? NONE
  if (!kf8 && boundary < NONE) {
    try {
      // A file that holds both: its KF8 part, which DRM encrypts too
      headers = headersOf(fileRecord(boundary))
      start = boundary
      kf8 = true
    } catch (error) {
      if (error instanceof KindleDrmError) {
        throw error
      }
      // The MOBI 6 part is read instead, as `mobi.js` does
    }
  }
  const record = (index: number) => fileRecord(start + index)
  const { palmdoc, mobi } = headers
  const decoder = decoderOf(mobi.encoding)
  const decompress =
    palmdoc.compression === 1
      ? (input: Uint8Array) => input
      : palmdoc.compression === 2
        ? decompressPalmDoc
        : palmdoc.compression === 17480
          ? huffcdic(mobi, record)
          : null
  if (decompress === null) {
    throw new Error('This Kindle book is compressed in a way not known')
  }
  const multibyte = mobi.trailingFlags & 1
  const trailingEntries = bitsSet(mobi.trailingFlags >>> 1)
  const withoutTrailing = (input: Uint8Array): Uint8Array => {
    let out = input
    for (let i = 0; i < trailingEntries; i++) {
      const length = varLenFromEnd(out)
      out = out.subarray(0, Math.max(0, out.length - length))
    }
    if (multibyte && out.length > 0) {
      const length = ((out[out.length - 1] ?? 0) & 0b11) + 1
      out = out.subarray(0, Math.max(0, out.length - length))
    }
    return out
  }
  const resource = (index: number): Uint8Array => {
    const raw = fileRecord(resourceStart + index)
    const magic = text(raw, 0, 4)
    if (magic === 'FONT') {
      return fontOf(raw)
    }
    if (magic === 'VIDE' || magic === 'AUDI') {
      return raw.subarray(12)
    }
    return raw
  }
  const metadata = (): KindleMetadata => {
    const exth = headers.exth
    const title =
      // An empty EXTH title falls back to the title of the header, as
      // `mobi.js` reads it
      unescapeHtml(
        exth?.title !== null && exth?.title !== undefined && exth.title !== ''
          ? exth.title
          : decoder.decode(mobi.title),
      ) ?? ''
    return {
      identifier: mobi.uid.toString(),
      title,
      authors: (exth?.creator ?? []).map((each) => unescapeHtml(each) ?? each),
      publisher: unescapeHtml(exth?.publisher ?? null),
      language: exth?.language[0] ?? mobi.language,
      published: exth?.date ?? null,
      description: unescapeHtml(exth?.description ?? null),
      subjects: (exth?.subject ?? []).map((each) => unescapeHtml(each) ?? each),
      rights: unescapeHtml(exth?.rights ?? null),
    }
  }
  const coverIndex = (): number | null => {
    const exth = headers.exth
    const offset =
      exth?.coverOffset !== null &&
      exth?.coverOffset !== undefined &&
      exth.coverOffset < NONE
        ? exth.coverOffset
        : exth?.thumbnailOffset !== null &&
            exth?.thumbnailOffset !== undefined &&
            exth.thumbnailOffset < NONE
          ? exth.thumbnailOffset
          : null
    return offset
  }
  return {
    record,
    fileRecord,
    numRecords,
    start,
    headers,
    kf8,
    decode: (input) => decoder.decode(input),
    text: (index) => decompress(withoutTrailing(record(index + 1))),
    resource,
    ncx: () => (mobi.indx < NONE ? ncxOf(mobi.indx, record) : null),
    metadata,
    coverIndex,
  }
}

// --- MOBI 6: one HTML stream

export interface Mobi6Section {
  // Where it starts and ends in the text, as `filepos` counts (bytes)
  start: number
  end: number
  raw: Uint8Array
}

export interface Mobi6Book {
  mobi: Mobi
  sections: Mobi6Section[]
  // Every `filepos` a link of the book names, in order
  fileposes: number[]
}

const PAGE_BREAK = /<\s*(?:mbp:)?pagebreak[^>]*>/gi
const FILEPOS = /<[^<>]+filepos=['"]{0,1}(\d+)[^<>]*>/gi

// The bytes as one character each, so a match tells a byte offset
const byteString = (bytes: Uint8Array): string => {
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return out
}

export const readMobi6 = (mobi: Mobi): Mobi6Book => {
  const parts: Uint8Array[] = []
  for (let i = 0; i < mobi.headers.palmdoc.numTextRecords; i++) {
    parts.push(mobi.text(i))
  }
  const all = concat(...parts)
  const string = byteString(all)
  const breaks = [0, ...Array.from(string.matchAll(PAGE_BREAK), (m) => m.index)]
  const sections = breaks.map((start, i) => {
    const end = breaks[i + 1] ?? all.length
    return { start, end, raw: all.subarray(start, end) }
  })
  const fileposes = [
    ...new Set(Array.from(string.matchAll(FILEPOS), (m) => Number(m[1]))),
  ].sort((a, b) => a - b)
  return { mobi, sections, fileposes }
}

// The text of a section, with an anchor at each place a link names, the
// page breaks taken out
export const mobi6SectionText = (
  book: Mobi6Book,
  section: Mobi6Section,
): string => {
  const encoder = new TextEncoder()
  const inside = book.fileposes.filter(
    (filepos) => filepos >= section.start && filepos < section.end,
  )
  const parts: Uint8Array[] = []
  let from = 0
  for (const filepos of inside) {
    const offset = filepos - section.start
    parts.push(section.raw.subarray(from, offset))
    parts.push(encoder.encode(`<a id="filepos${filepos}"></a>`))
    from = offset
  }
  parts.push(section.raw.subarray(from))
  return book.mobi.decode(concat(...parts)).replaceAll(PAGE_BREAK, '')
}

// The section a `filepos` is in
export const mobi6SectionOf = (book: Mobi6Book, filepos: number): number =>
  book.sections.findIndex((section) => section.end > filepos)

// --- KF8: skeletons and fragments

interface Skeleton {
  numFrag: number
  offset: number
  length: number
}

interface Fragment {
  insertOffset: number
  selector: string
  index: number
  offset: number
  length: number
}

export interface Kf8Section {
  skeleton: Skeleton
  fragments: Fragment[]
  length: number
}

export interface Kf8Book {
  mobi: Mobi
  sections: Kf8Section[]
  // The text of the book from `start` to `end`, across its records
  raw: (start: number, end: number) => Uint8Array
  // A flow (CSS, SVG), by its index in the FDST table
  flow: (index: number) => Uint8Array | null
}

export const readKf8 = (mobi: Mobi): Kf8Book => {
  const kf8 = mobi.headers.kf8
  if (kf8 === null) {
    throw new Error('This Kindle book has no KF8 part')
  }
  let fdst: [number, number][] = []
  const fdstRecord = kf8.fdst < NONE ? mobi.record(kf8.fdst) : null
  if (fdstRecord !== null && text(fdstRecord, 0, 4) === 'FDST') {
    fdst = Array.from({ length: u32(fdstRecord, 8) }, (_, i) => [
      u32(fdstRecord, 12 + i * 8),
      u32(fdstRecord, 16 + i * 8),
    ])
  }
  const skeletons = indexData(kf8.skel, mobi.record).table.map(
    ({ tags }): Skeleton => ({
      numFrag: tags.get(1)?.[0] ?? 0,
      offset: tags.get(6)?.[0] ?? 0,
      length: tags.get(6)?.[1] ?? 0,
    }),
  )
  const fragData = indexData(kf8.frag, mobi.record)
  const fragments = fragData.table.map(({ name, tags }): Fragment => ({
    insertOffset: parseInt(name, 10),
    selector: fragData.cncx.get(tags.get(2)?.[0] ?? -1) ?? '',
    index: tags.get(4)?.[0] ?? 0,
    offset: tags.get(6)?.[0] ?? 0,
    length: tags.get(6)?.[1] ?? 0,
  }))
  const sections: Kf8Section[] = []
  let fragAt = 0
  for (const skeleton of skeletons) {
    const frags = fragments.slice(fragAt, fragAt + skeleton.numFrag)
    fragAt += skeleton.numFrag
    sections.push({
      skeleton,
      fragments: frags,
      length:
        skeleton.length + frags.reduce((sum, frag) => sum + frag.length, 0),
    })
  }
  // The text records, decompressed once as they are first needed, and
  // where each ends in the text
  const texts: Uint8Array[] = []
  const ends: number[] = []
  const raw = (start: number, end: number): Uint8Array => {
    while (
      (ends.at(-1) ?? 0) < end &&
      texts.length < mobi.headers.palmdoc.numTextRecords
    ) {
      const next = mobi.text(texts.length)
      texts.push(next)
      ends.push((ends.at(-1) ?? 0) + next.length)
    }
    const to = Math.min(end, ends.at(-1) ?? 0)
    const out = new Uint8Array(Math.max(0, to - start))
    texts.forEach((part, i) => {
      const partEnd = ends[i] ?? 0
      const partStart = partEnd - part.length
      if (partEnd > start && partStart < to) {
        const from = Math.max(start, partStart)
        out.set(
          part.subarray(from - partStart, Math.min(to, partEnd) - partStart),
          from - start,
        )
      }
    })
    return out
  }
  const flow = (index: number): Uint8Array | null => {
    const range = fdst[index]
    return range === undefined ? null : raw(range[0], range[1])
  }
  return { mobi, sections, raw, flow }
}

// The text of a section: its skeleton with its fragments put in
export const kf8SectionText = (book: Kf8Book, section: Kf8Section): string => {
  const { skeleton, fragments, length } = section
  const raw = book.raw(skeleton.offset, skeleton.offset + length)
  let page: Uint8Array = raw.slice(0, skeleton.length)
  for (const fragment of fragments) {
    const insert = fragment.insertOffset - skeleton.offset
    const offset = skeleton.length + fragment.offset
    page = concat(
      page.subarray(0, insert),
      raw.subarray(offset, offset + fragment.length),
      page.subarray(insert),
    )
  }
  return book.mobi.decode(page)
}

// The section a fragment is in
export const kf8SectionOf = (book: Kf8Book, fid: number): number =>
  book.sections.findIndex((section) =>
    section.fragments.some((fragment) => fragment.index === fid),
  )

// The element a `kindle:pos` address points to: the first `id`, `name` or
// `aid` at that offset of its fragment
export const kf8Target = (
  book: Kf8Book,
  fid: number,
  off: number,
): { section: number; attr: string; value: string } | null => {
  const index = kf8SectionOf(book, fid)
  const section = book.sections[index]
  const fragment = section?.fragments.find((each) => each.index === fid)
  if (section === undefined || fragment === undefined) {
    return null
  }
  const offset =
    section.skeleton.offset + section.skeleton.length + fragment.offset
  const raw = book.raw(offset, offset + fragment.length)
  const match = book.mobi
    .decode(raw.subarray(off))
    .match(/\s(id|name|aid)\s*=\s*['"]([^'"]*)['"]/i)
  return match === null
    ? { section: index, attr: '', value: '' }
    : {
        section: index,
        attr: (match[1] ?? '').toLowerCase(),
        value: match[2] ?? '',
      }
}

// The `kindle:` addresses of KF8
export const KINDLE_RESOURCE =
  /kindle:(flow|embed):(\w+)(?:\?mime=(\w+\/[-+.\w]+))?/g
export const KINDLE_POS = /kindle:pos:fid:(\w+):off:(\w+)/g
