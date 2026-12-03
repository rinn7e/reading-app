/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import * as t from 'io-ts'
import { type Store } from 'reader-ui/store'

import { type SectionLabels } from './epub/epub'

// The labels of the chapters a book leaves out of its contents, which the
// Table of contents panel shows as entries added by the app
// (`fillContents`): read once per book from the files of those chapters,
// in the background after the book opens, and kept on this device by book,
// with the time of the file they were read from, so a file changed since is
// read again. Never in the sync key: each device reads its own

const KeptSectionsCodec = t.array(
  t.type({
    book: t.string,
    modifiedAt: t.number,
    labels: t.record(t.string, t.string),
  }),
)
export type KeptSections = t.TypeOf<typeof KeptSectionsCodec>

// The books kept, the one read last first, so the labels stay small
export const KEPT_SECTION_BOOKS = 50

// The labels kept of a book, none for a file changed since they were read
export const sectionLabelsOf = (
  kept: KeptSections,
  book: string,
  modifiedAt: number,
): SectionLabels => {
  const found = kept.find((each) => each.book === book)
  return found === undefined || found.modifiedAt !== modifiedAt
    ? {}
    : found.labels
}

// The labels of a book read from its file as it was at `modifiedAt`, with
// the ones kept of the same file, the book first; past `KEPT_SECTION_BOOKS`
// the book read longest ago goes
export const withSectionLabelsKept = (
  kept: KeptSections,
  book: string,
  modifiedAt: number,
  labels: SectionLabels,
): KeptSections => [
  {
    book,
    modifiedAt,
    labels: { ...sectionLabelsOf(kept, book, modifiedAt), ...labels },
  },
  ...kept.filter((each) => each.book !== book).slice(0, KEPT_SECTION_BOOKS - 1),
]

// --- Kept on this device (`ebook-reader:sections:v2`): a key missing reads
// as nothing read, so it needs no step of the app data format. Each rule of
// the labels has its key: the labels of `sections:v1`, read before a first
// line could name a chapter, are read again, and that key is let go with
// the first labels kept

const SECTIONS_KEY = 'sections:v2'
const EARLIER_KEYS = ['sections:v1']

export const decodeKeptSections = (raw: string | null): KeptSections => {
  if (raw === null) {
    return []
  }
  try {
    const decoded = KeptSectionsCodec.decode(JSON.parse(raw))
    return isRight(decoded) ? decoded.right : []
  } catch {
    return []
  }
}

export const loadKeptSections = (store: Store): KeptSections =>
  decodeKeptSections(store.read(SECTIONS_KEY))

export const saveKeptSections = (store: Store, kept: KeptSections): void => {
  store.write(SECTIONS_KEY, kept)
  for (const key of EARLIER_KEYS) {
    store.remove(key)
  }
}
