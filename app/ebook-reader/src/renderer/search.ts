/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import * as EqClass from 'fp-ts/Eq'
import * as S from 'fp-ts/string'
import {
  excerptOf,
  foldText,
  hasEveryWord,
  markWords,
} from 'reader-ui/search/match'
import {
  type SearchEnv,
  type SearchHit,
  type SearchRequest,
  type SourceFound,
} from 'reader-ui/search/search'
import { type SearchSource } from 'reader-ui/search/view'

import { type BooksApi, type LibraryFile } from '../shared/api'
import {
  type Epub,
  type SectionLabels,
  type TocEntry,
  UNTITLED_SECTION,
  chapterOf,
  openEpub,
  shownContents,
  sourceOf,
  withSectionLabels,
} from './epub/epub'
import { type Book } from './library'
import { type KeptSections, sectionLabelsOf } from './sections'

// The search of the ebook reader: the books of the library one by one,
// each read from its file in the app, which searches its chapters one
// after the other and keeps none (`search_book`, `src-tauri/src/search.rs`),
// so the window never holds a whole book. A book is found by its title or
// author, a chapter by its label in the table of contents or by its text.
// A book of Google Drive not downloaded here is searched by its title only

// Where a result opens its book: where it was left (a book found by its
// title), at the place of an entry of its contents found by its label (the
// top of its chapter for an entry that names no place in it), or at the
// first word found in the text of a chapter
export type FoundAt =
  | { _tag: 'Left' }
  | { _tag: 'Entry'; chapter: number; fragment: string | null }
  | { _tag: 'Text'; chapter: number }

export const FoundAtEq: EqClass.Eq<FoundAt> = EqClass.fromEquals((x, y) => {
  switch (x._tag) {
    case 'Left':
      return y._tag === 'Left'
    case 'Entry':
      return (
        y._tag === 'Entry' &&
        x.chapter === y.chapter &&
        NullableEq(S.Eq).equals(x.fragment, y.fragment)
      )
    case 'Text':
      return y._tag === 'Text' && x.chapter === y.chapter
  }
})

// What a result opens: a book, and where in it
export interface Found {
  id: string
  at: FoundAt
}

export const FoundEq: EqClass.Eq<Found> = EqClass.struct<Found>({
  id: S.Eq,
  at: FoundAtEq,
})

// A book the search goes through, with what was read from it
interface SearchedBook {
  file: LibraryFile
  title: string
  author: string | null
  // The labels read of the chapters its contents skip, which name their
  // entries
  sections: SectionLabels
  // Whether its contents have the entries added for the chapters they
  // skip (`addMissingChapters` of the theme, `shownContents`), as the
  // Table of contents panel shows them
  addMissing: boolean
}

// The books of the library a search goes through, by title: every book the
// app can read, or the one of the scope
export const searchedBooks = (
  model: {
    library: { files: LibraryFile[] } | null
    books: Book[]
    unreadable: Record<string, string>
    sections: KeptSections
    theme: { addMissingChapters: boolean }
  },
  scope: string | null,
): SearchedBook[] =>
  (model.library?.files ?? [])
    .filter(
      (file) =>
        !(file.id in model.unreadable) && (scope === null || file.id === scope),
    )
    .map((file) => {
      const book = model.books.find((each) => each.id === file.id)
      return {
        file,
        title: book?.title ?? file.fileName.replace(/\.epub$/i, ''),
        author: book?.author ?? null,
        sections: sectionLabelsOf(model.sections, file.id, file.modifiedAt),
        addMissing: model.theme.addMissingChapters,
      }
    })
    .sort((a, b) => a.title.localeCompare(b.title))

// The books to narrow a search to, by title
export const searchSources = (
  model: Parameters<typeof searchedBooks>[0],
): SearchSource[] =>
  searchedBooks(model, null).map((book) => ({
    id: book.file.id,
    name: book.title,
  }))

// An entry of the table of contents that names a chapter, with the place
// in it: several entries may share one file (`part2.xhtml#ch5`)
export interface ContentsEntry {
  label: string
  chapter: number
  fragment: string | null
  // Added by the app for a chapter the contents skip, with no label read:
  // it names the chapter, but is no title to find
  untitled: boolean
}

// The entries of the table of contents that name a chapter, in order
export const contentsEntries = (epub: Epub): ContentsEntry[] => {
  const entries: ContentsEntry[] = []
  const walk = (toc: TocEntry[]) => {
    for (const entry of toc) {
      const chapter = entry.path === null ? -1 : chapterOf(epub, entry.path)
      // An entry with no text (an image only) names nothing to find
      if (chapter >= 0 && entry.label !== '') {
        entries.push({
          label: entry.label,
          chapter,
          fragment: entry.fragment,
          untitled: entry.added && entry.label === UNTITLED_SECTION,
        })
      }
      walk(entry.children)
    }
  }
  walk(epub.toc)
  return entries
}

// The labels of the entries of each chapter, the entry added for a chapter
// the contents skip included; none for a chapter whose only entry is added
// and still untitled, which its number names better
export const chapterLabels = (epub: Epub): string[][] => {
  const labels: string[][] = epub.chapters.map(() => [])
  for (const entry of contentsEntries(epub)) {
    if (!entry.untitled) {
      labels[entry.chapter]?.push(entry.label)
    }
  }
  return labels
}

// The name of a chapter as the Table of contents panel names it, for the
// way on at the end of a chapter: the label of its first entry, the entry
// added for a chapter the contents skip included (Untitled section until
// its label is read), or its number when no entry of it has text; none
// past either end of the book. It walks the contents once, comparing
// paths, as the reader names the chapters either side of the one on
// screen each time it is drawn
export const chapterNameOf = (epub: Epub, chapter: number): string | null => {
  const path = epub.chapters[chapter]
  if (path === undefined) {
    return null
  }
  const find = (toc: TocEntry[]): string | null => {
    for (const entry of toc) {
      if (entry.path === path && entry.label !== '') {
        return entry.label
      }
      const found = find(entry.children)
      if (found !== null) {
        return found
      }
    }
    return null
  }
  return find(epub.toc) ?? `Chapter ${chapter + 1}`
}

// The commands of the app the search reads a book with
export type SearchApi = Pick<BooksApi, 'entries' | 'entry' | 'search'>

const chapterTitle = (labels: string[][], chapter: number): string =>
  labels[chapter]?.[0] ?? `Chapter ${chapter + 1}`

// A book searched: itself when its title or author holds every word, each
// entry of its contents whose label holds them (searching the titles), and
// each chapter whose text holds them (searching the content). A book whose
// text cannot be searched here (a book of Google Drive not downloaded, a
// file gone or broken since the last scan) is found by its title alone,
// and counted as left out
export const bookHits = async (
  api: SearchApi,
  book: SearchedBook,
  request: SearchRequest,
): Promise<SourceFound<Found>> => {
  const { words, field } = request
  const id = book.file.id
  const byTitle: SearchHit<Found>[] =
    field !== 'content' &&
    hasEveryWord(foldText(`${book.title}\n${book.author ?? ''}`), words)
      ? [
          {
            key: id,
            title: markWords(book.title, words),
            where: book.author ?? 'Book',
            excerpt: null,
            target: { id, at: { _tag: 'Left' } },
          },
        ]
      : []
  // Its file is not here: a download is for reading it
  if (!book.file.cached) {
    return { hits: byTitle, skipped: field !== 'title' }
  }
  try {
    const inside = await chapterHits(api, book, request)
    return { hits: [...byTitle, ...inside], skipped: false }
  } catch {
    return { hits: byTitle, skipped: true }
  }
}

// The entries of the contents of a book whose label holds every word
// (searching the titles or both), each opening at its place, and the
// chapters whose text holds them (searching the content or both), searched
// in the app, read from the file of the book
const chapterHits = async (
  api: SearchApi,
  book: SearchedBook,
  { words, field }: SearchRequest,
): Promise<SearchHit<Found>[]> => {
  const id = book.file.id
  const opened = await openEpub(await sourceOf(api, id))
  const epub = shownContents(
    { ...opened, toc: withSectionLabels(opened.toc, book.sections) },
    book.addMissing,
  )
  const byLabel: SearchHit<Found>[] =
    field === 'content'
      ? []
      : contentsEntries(epub).flatMap((entry, index) =>
          !entry.untitled && hasEveryWord(foldText(entry.label), words)
            ? [
                {
                  key: `${id}#entry-${index}`,
                  title: markWords(entry.label, words),
                  where: book.title,
                  excerpt: null,
                  target: {
                    id,
                    at: {
                      _tag: 'Entry',
                      chapter: entry.chapter,
                      fragment: entry.fragment,
                    },
                  },
                },
              ]
            : [],
        )
  if (field === 'title') {
    return byLabel
  }
  const labels = chapterLabels(epub)
  const found = await api.search(id, epub.chapters, words)
  return [
    ...byLabel,
    ...found.map((each): SearchHit<Found> => ({
      key: `${id}#${each.chapter}`,
      title: markWords(chapterTitle(labels, each.chapter), words),
      where: book.title,
      excerpt: excerptOf(each.excerpt, words),
      target: { id, at: { _tag: 'Text', chapter: each.chapter } },
    })),
  ]
}

// One book a step: its results show as soon as it is searched, with how
// many books are left. The books are the ones of the library when the
// search starts; one gone meanwhile is left out
export const searchEnvOf = (
  model: Parameters<typeof searchedBooks>[0],
  api: SearchApi,
): SearchEnv<Found> => ({
  sources: (request) =>
    searchedBooks(model, request.scope).map((book) => book.file.id),
  search: (id, request) => {
    const book = searchedBooks(model, id)[0]
    return book === undefined
      ? Promise.resolve({ hits: [], skipped: true })
      : bookHits(api, book, request)
  },
  per: 1,
  budgetMs: 0,
})
