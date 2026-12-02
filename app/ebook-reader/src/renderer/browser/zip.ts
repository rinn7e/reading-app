/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { Inflate } from 'fflate'

// A zip read from a Blob one file at a time, as the app reads the zip of a
// book (`library::book_entries` and `library::book_entry`): the directory
// at its end once, then only the bytes of the file asked for, so a book
// kept in the storage of the browser is never read whole

interface ZipEntry {
  method: number
  compressedSize: number
  size: number
  // Where its local header starts
  offset: number
}

export interface Zip {
  // The names of its files, not its folders, in the order of the zip
  names: string[]
  read: (name: string) => Promise<Uint8Array>
}

const END_SIGNATURE = 0x06054b50
const CENTRAL_SIGNATURE = 0x02014b50
const LOCAL_SIGNATURE = 0x04034b50
const END_SIZE = 22
// The end of a zip ends with a comment of at most this many bytes
const MAX_COMMENT = 0xffff

const bytesOf = async (blob: Blob, start: number, end: number) =>
  new DataView(await blob.slice(start, end).arrayBuffer())

const NOT_A_ZIP = 'This book is not a zip file'

// A file of a book is read whole when shown: one that says it is larger
// than this (no chapter or image of a book is) is refused rather than
// given that much memory
const MAX_ENTRY_BYTES = 128 * 1024 * 1024

// The bytes a deflated file says it holds, inflated in small pieces and
// refused as soon as they pass that size: a file whose data inflates far
// past it (a zip bomb) would otherwise hold the page while all of it is
// inflated. Each piece of 4 KB inflates to at most about 4 MB
const INFLATE_PIECE = 4 * 1024
const inflated = (data: Uint8Array, size: number, name: string): Uint8Array => {
  const out = new Uint8Array(size)
  let at = 0
  const inflate = new Inflate((chunk) => {
    if (at + chunk.length > size) {
      throw new Error(`The file ${name} of the book cannot be read`)
    }
    out.set(chunk, at)
    at += chunk.length
  })
  for (let start = 0; start < data.length; start += INFLATE_PIECE) {
    const end = start + INFLATE_PIECE
    inflate.push(data.subarray(start, end), end >= data.length)
  }
  // A stream that ends short of its size (or holds no data) is broken
  if (at !== size) {
    throw new Error(`The file ${name} of the book cannot be read`)
  }
  return out
}

// The end of the central directory: the last signature of it in the last
// bytes of the file
const findEnd = (view: DataView): number => {
  for (let at = view.byteLength - END_SIZE; at >= 0; at--) {
    if (view.getUint32(at, true) === END_SIGNATURE) {
      return at
    }
  }
  throw new Error(NOT_A_ZIP)
}

export const openZip = async (blob: Blob): Promise<Zip> => {
  const tailStart = Math.max(0, blob.size - END_SIZE - MAX_COMMENT)
  const tail = await bytesOf(blob, tailStart, blob.size)
  const end = findEnd(tail)
  const count = tail.getUint16(end + 10, true)
  const directorySize = tail.getUint32(end + 12, true)
  const directoryAt = tail.getUint32(end + 16, true)
  // A zip of more than 4 GB (ZIP64) says so here; a book is far smaller
  if (directoryAt === 0xffffffff || count === 0xffff) {
    throw new Error('This book is too big a zip file')
  }
  const directory = await bytesOf(
    blob,
    directoryAt,
    directoryAt + directorySize,
  )
  const decoder = new TextDecoder()
  const entries = new Map<string, ZipEntry>()
  const names: string[] = []
  let at = 0
  for (let index = 0; index < count; index++) {
    if (
      at + 46 > directory.byteLength ||
      directory.getUint32(at, true) !== CENTRAL_SIGNATURE
    ) {
      throw new Error(NOT_A_ZIP)
    }
    const nameLength = directory.getUint16(at + 28, true)
    if (at + 46 + nameLength > directory.byteLength) {
      throw new Error(NOT_A_ZIP)
    }
    const extraLength = directory.getUint16(at + 30, true)
    const commentLength = directory.getUint16(at + 32, true)
    const name = decoder.decode(
      new Uint8Array(
        directory.buffer,
        directory.byteOffset + at + 46,
        nameLength,
      ),
    )
    const entry: ZipEntry = {
      method: directory.getUint16(at + 10, true),
      compressedSize: directory.getUint32(at + 20, true),
      size: directory.getUint32(at + 24, true),
      offset: directory.getUint32(at + 42, true),
    }
    if (!name.endsWith('/') && !entries.has(name)) {
      entries.set(name, entry)
      names.push(name)
    }
    at += 46 + nameLength + extraLength + commentLength
  }
  return {
    names,
    read: async (name) => {
      const entry = entries.get(name)
      if (entry === undefined) {
        throw new Error(`The book has no file ${name}`)
      }
      if (entry.size > MAX_ENTRY_BYTES) {
        throw new Error(`The file ${name} of the book is too big`)
      }
      const local = await bytesOf(blob, entry.offset, entry.offset + 30)
      if (
        local.byteLength < 30 ||
        local.getUint32(0, true) !== LOCAL_SIGNATURE
      ) {
        throw new Error(NOT_A_ZIP)
      }
      // The local header has its own lengths of the name and extra field
      const dataAt =
        entry.offset +
        30 +
        local.getUint16(26, true) +
        local.getUint16(28, true)
      const data = new Uint8Array(
        await blob.slice(dataAt, dataAt + entry.compressedSize).arrayBuffer(),
      )
      switch (entry.method) {
        case 0:
          return data
        case 8:
          return inflated(data, entry.size, name)
        default:
          throw new Error(`The file ${name} of the book cannot be read`)
      }
    },
  }
}
