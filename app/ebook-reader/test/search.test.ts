/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { strToU8, unzipSync, zipSync } from 'fflate'
import {
  type SearchHit,
  type SearchRequest,
  initSearch,
} from 'reader-ui/search/search'
import { describe, expect, it } from 'vitest'

import {
  type Epub,
  openEpub,
  withSectionLabels,
} from '../src/renderer/epub/epub'
import { type Book, START } from '../src/renderer/library'
import {
  type Found,
  type SearchApi,
  bookHits,
  chapterLabels,
  chapterNameOf,
  contentsEntries,
  searchEnvOf,
  searchSources,
  searchedBooks,
} from '../src/renderer/search'
import {
  type Model,
  type Msg,
  dialogOf,
  openBookOf,
} from '../src/renderer/type'
import { modelWith, update } from '../src/renderer/update'
import { decodeAppUrl, encodeAppUrl, urlWriteOf } from '../src/renderer/url'
import {
  type ChapterFound,
  type LibraryFile,
  type LibraryState,
} from '../src/shared/api'
import { zipSource } from './book-source'

const CONTAINER = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`

// A book of three chapters, the last two named by its contents
const BOOK = zipSync({
  mimetype: strToU8('application/epub+zip'),
  'META-INF/container.xml': strToU8(CONTAINER),
  'OEBPS/content.opf': strToU8(`<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:title>Perfect Days</dc:title><dc:creator>Ann Author</dc:creator>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="c0" href="cover.xhtml" media-type="application/xhtml+xml"/>
    <item id="c1" href="one.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="two.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine><itemref idref="c0"/><itemref idref="c1"/><itemref idref="c2"/></spine>
</package>`),
  'OEBPS/nav.xhtml': strToU8(`<?xml version="1.0"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>
  <nav epub:type="toc"><ol>
    <li><a href="one.xhtml">The Dating Game</a></li>
    <li><a href="two.xhtml">Café Nights</a><ol>
      <li><a href="two.xhtml#late">Later</a></li>
    </ol></li>
  </ol></nav>
</body></html>`),
  'OEBPS/cover.xhtml': strToU8('<html><body><p>Cover</p></body></html>'),
  'OEBPS/one.xhtml': strToU8('<html><body><p>One</p></body></html>'),
  'OEBPS/two.xhtml': strToU8('<html><body><p>Two</p></body></html>'),
})

const file = (id: string, cached = true): LibraryFile => ({
  id,
  fileName: `${id}.epub`,
  folder: id.startsWith('drive:') ? '' : '/Users/me/Books',
  subfolder: '',
  modifiedAt: 0,
  source: id.startsWith('drive:') ? 'drive' : 'local',
  cached,
  imported: false,
  size: null,
})

const book = (id: string, title: string, author: string | null): Book => ({
  id,
  title,
  author,
  addedAt: 0,
  position: START,
  read: [],
  marks: {},
  chapters: null,
  contentsScroll: { progress: 0, at: 0 },
  bookmarks: { kept: {}, removed: {} },
})

const state = (files: LibraryFile[]): LibraryState => ({
  settings: {
    folders: ['/Users/me/Books'],
    addTo: '/Users/me/Books',
    addToDrive: true,
  },
  files,
  browser: null,
  drive: { available: false, connected: false, canImport: false, error: null },
})

// The commands of the app: each book is the book above, read a file at a
// time, and the search of its chapters answers what it is given, with the
// chapters asked kept
const fakeApi = (
  answer: ChapterFound[],
): SearchApi & { asked: [string, string[], string[]][] } => {
  const files = unzipSync(BOOK)
  const asked: [string, string[], string[]][] = []
  return {
    asked,
    entries: () => Promise.resolve(Object.keys(files)),
    entry: (_id, name) => zipSource(BOOK).read(name),
    search: (id, chapters, words) => {
      asked.push([id, chapters, words])
      return Promise.resolve(answer)
    },
  }
}

const request = (
  words: string[],
  field: SearchRequest['field'] = 'both',
): SearchRequest => ({ words, field, scope: null })

const targets = (hits: SearchHit<Found>[]) => hits.map((hit) => hit.target)

const library = {
  library: state([
    file('b'),
    file('a'),
    file('locked'),
    file('drive:x', false),
  ]),
  books: [
    book('a', 'Perfect Days', 'Ann Author'),
    book('b', 'Another Book', null),
    book('drive:x', 'Zebra Perfect', null),
  ],
  unreadable: { locked: 'Bought in Apple Books' },
  sections: [],
  theme: { addMissingChapters: true },
}

describe('the books a search goes through', () => {
  it('are the books the app can read, by title, or the one of the scope', () => {
    expect(searchedBooks(library, null).map((each) => each.file.id)).toEqual([
      'b',
      'a',
      'drive:x',
    ])
    expect(searchedBooks(library, 'a').map((each) => each.title)).toEqual([
      'Perfect Days',
    ])
    // A book never read is named by its file
    expect(
      searchSources({ ...library, books: [] }).map((each) => each.name),
    ).toEqual(['a', 'b', 'drive:x'])
  })
})

describe('the labels of each chapter', () => {
  it('are the entries of the contents that name it, several sharing a file', async () => {
    const epub: Epub = await openEpub(zipSource(BOOK))
    // The first chapter, which the contents skip, has an entry added for
    // it: untitled until its heading is read, it names nothing yet
    expect(chapterLabels(epub)).toEqual([
      [],
      ['The Dating Game'],
      ['Café Nights', 'Later'],
    ])
    expect(contentsEntries(epub)).toEqual([
      {
        label: 'Untitled section',
        chapter: 0,
        fragment: null,
        untitled: true,
      },
      {
        label: 'The Dating Game',
        chapter: 1,
        fragment: null,
        untitled: false,
      },
      { label: 'Café Nights', chapter: 2, fragment: null, untitled: false },
      { label: 'Later', chapter: 2, fragment: 'late', untitled: false },
    ])
  })
})

describe('the name of a chapter, under Previous and Next', () => {
  it('is the label of its first entry, as the Table of contents panel names it', async () => {
    const epub: Epub = await openEpub(zipSource(BOOK))
    // A chapter the contents skip: its added entry, untitled until read,
    // then named by its heading
    expect(chapterNameOf(epub, 0)).toBe('Untitled section')
    const labelled = {
      ...epub,
      toc: withSectionLabels(epub.toc, {
        'OEBPS/cover.xhtml': 'A Perfect Cover',
      }),
    }
    expect(chapterNameOf(labelled, 0)).toBe('A Perfect Cover')
    expect(chapterNameOf(epub, 1)).toBe('The Dating Game')
    // Several entries share a file: the first names it
    expect(chapterNameOf(epub, 2)).toBe('Café Nights')
  })

  it('is none past the first or the last chapter', async () => {
    const epub: Epub = await openEpub(zipSource(BOOK))
    expect(chapterNameOf(epub, -1)).toBeNull()
    expect(chapterNameOf(epub, 3)).toBeNull()
  })

  it('is the number of a chapter whose entries have no text', async () => {
    const epub: Epub = await openEpub(zipSource(BOOK))
    const blank = {
      ...epub,
      toc: epub.toc.map((entry) =>
        entry.path === 'OEBPS/one.xhtml' ? { ...entry, label: '' } : entry,
      ),
    }
    expect(chapterNameOf(blank, 1)).toBe('Chapter 2')
  })
})

describe('a book searched', () => {
  const [, perfectDays, zebra] = searchedBooks(library, null)

  it('is found by its title and author, and opens where it was left', async () => {
    const api = fakeApi([])
    const found = await bookHits(
      api,
      perfectDays!,
      request(['perfect', 'ann'], 'title'),
    )
    expect(targets(found.hits)).toEqual([{ id: 'a', at: { _tag: 'Left' } }])
    expect(found.hits[0]?.where).toBe('Ann Author')
    // Searching titles, the app reads no chapter
    expect(api.asked).toEqual([])
  })

  it('finds a chapter by its label in the contents', async () => {
    const found = await bookHits(
      fakeApi([]),
      perfectDays!,
      request(['cafe'], 'title'),
    )
    expect(targets(found.hits)).toEqual([
      { id: 'a', at: { _tag: 'Entry', chapter: 2, fragment: null } },
    ])
    expect(found.hits[0]?.where).toBe('Perfect Days')
    expect(
      found.hits[0]?.title.filter((s) => s.marked).map((s) => s.text),
    ).toEqual(['Café'])
  })

  it('asks the app for the text of its chapters in order', async () => {
    const api = fakeApi([
      { chapter: 1, excerpt: 'a perfect date at the café' },
      { chapter: 2, excerpt: 'perfect' },
    ])
    const found = await bookHits(api, perfectDays!, request(['perfect']))
    expect(api.asked).toEqual([
      [
        'a',
        ['OEBPS/cover.xhtml', 'OEBPS/one.xhtml', 'OEBPS/two.xhtml'],
        ['perfect'],
      ],
    ])
    // The book by its title, then each chapter found, named by its first
    // entry, the words marked
    expect(targets(found.hits)).toEqual([
      { id: 'a', at: { _tag: 'Left' } },
      { id: 'a', at: { _tag: 'Text', chapter: 1 } },
      { id: 'a', at: { _tag: 'Text', chapter: 2 } },
    ])
    expect(
      found.hits.map((hit) => hit.title.map((s) => s.text).join('')),
    ).toEqual(['Perfect Days', 'The Dating Game', 'Café Nights'])
    expect(
      found.hits[1]?.excerpt?.filter((s) => s.marked).map((s) => s.text),
    ).toEqual(['perfect'])
  })

  it('searches neither the titles nor the contents when only the content is searched', async () => {
    const found = await bookHits(
      fakeApi([]),
      perfectDays!,
      request(['perfect', 'days'], 'content'),
    )
    expect(found.hits).toEqual([])
    const entry = await bookHits(
      fakeApi([]),
      perfectDays!,
      request(['later'], 'content'),
    )
    expect(entry.hits).toEqual([])
  })

  it('searches a book of Drive not downloaded here by its title only', async () => {
    const api = fakeApi([{ chapter: 0, excerpt: 'x' }])
    const found = await bookHits(api, zebra!, request(['perfect']))
    expect(targets(found.hits)).toEqual([
      { id: 'drive:x', at: { _tag: 'Left' } },
    ])
    expect(found.skipped).toBe(true)
    expect(api.asked).toEqual([])
    expect(
      (await bookHits(api, zebra!, request(['perfect'], 'title'))).skipped,
    ).toBe(false)
  })

  it('finds an entry of the contents that shares the file of another, at its place', async () => {
    const found = await bookHits(
      fakeApi([]),
      perfectDays!,
      request(['later'], 'title'),
    )
    expect(targets(found.hits)).toEqual([
      { id: 'a', at: { _tag: 'Entry', chapter: 2, fragment: 'late' } },
    ])
  })

  it('finds an entry of the contents by its label in the default field too, at its place', async () => {
    const api = fakeApi([{ chapter: 1, excerpt: 'a later date' }])
    const found = await bookHits(api, perfectDays!, request(['later']))
    expect(targets(found.hits)).toEqual([
      { id: 'a', at: { _tag: 'Entry', chapter: 2, fragment: 'late' } },
      { id: 'a', at: { _tag: 'Text', chapter: 1 } },
    ])
    // The text alone is searched in the app: the labels are searched here
    expect(api.asked[0]?.[1]).toEqual([
      'OEBPS/cover.xhtml',
      'OEBPS/one.xhtml',
      'OEBPS/two.xhtml',
    ])
  })

  it('names a chapter the contents skip by its entry added, labelled once read', async () => {
    const api = fakeApi([{ chapter: 0, excerpt: 'a perfect cover' }])
    // Untitled until its heading is read: named by its number, and not
    // found by the word untitled
    const untitled = await bookHits(api, perfectDays!, request(['perfect']))
    expect(
      untitled.hits.map((hit) => hit.title.map((s) => s.text).join('')),
    ).toEqual(['Perfect Days', 'Chapter 1'])
    expect(
      (await bookHits(api, perfectDays!, request(['untitled'], 'title'))).hits,
    ).toEqual([])
    // With its heading read and kept on this device
    const [, labelled] = searchedBooks(
      {
        ...library,
        sections: [
          {
            book: 'a',
            modifiedAt: 0,
            labels: { 'OEBPS/cover.xhtml': 'A Perfect Cover' },
          },
        ],
      },
      null,
    )
    const found = await bookHits(api, labelled!, request(['cover']))
    expect(targets(found.hits)).toEqual([
      { id: 'a', at: { _tag: 'Entry', chapter: 0, fragment: null } },
      { id: 'a', at: { _tag: 'Text', chapter: 0 } },
    ])
    expect(found.hits[1]?.title.map((s) => s.text).join('')).toBe(
      'A Perfect Cover',
    )
    // With the entries added turned off: the entries of the book alone,
    // so the chapter is named by its number and its label is no title
    const [, alone] = searchedBooks(
      {
        ...library,
        theme: { addMissingChapters: false },
        sections: [
          {
            book: 'a',
            modifiedAt: 0,
            labels: { 'OEBPS/cover.xhtml': 'A Perfect Cover' },
          },
        ],
      },
      null,
    )
    const bare = await bookHits(api, alone!, request(['cover']))
    expect(targets(bare.hits)).toEqual([
      { id: 'a', at: { _tag: 'Text', chapter: 0 } },
    ])
    expect(bare.hits[0]?.title.map((s) => s.text).join('')).toBe('Chapter 1')
  })

  it('keeps its title found when its file cannot be read, and counts it left out', async () => {
    const api: SearchApi = {
      ...fakeApi([]),
      search: () => Promise.reject(new Error('The book has no file')),
    }
    const found = await bookHits(api, perfectDays!, request(['perfect']))
    expect(targets(found.hits)).toEqual([{ id: 'a', at: { _tag: 'Left' } }])
    expect(found.skipped).toBe(true)
  })

  it('takes the books of the library when it starts, one gone since left out', async () => {
    const env = searchEnvOf(library, fakeApi([]))
    expect(env.sources(request(['perfect'], 'title'))).toEqual([
      'b',
      'a',
      'drive:x',
    ])
    expect(env.per).toBe(1)
    expect(await env.search('gone', request(['perfect']))).toEqual({
      hits: [],
      skipped: true,
    })
    expect(
      targets(
        (await env.search('drive:x', request(['perfect'], 'title'))).hits,
      ),
    ).toEqual([{ id: 'drive:x', at: { _tag: 'Left' } }])
  })
})

// The library scanned, and the book a opened at its first chapter
const scanned = (): Model => {
  const asked = update({ _tag: 'Rescan' }, modelWith(library.books))[0]
  return update(
    {
      _tag: 'Scanned',
      state: state([file('a'), file('b')]),
      seq: asked.scanSeq,
    },
    asked,
  )[0]
}

const EPUB: Epub = {
  title: 'Perfect Days',
  author: null,
  chapters: ['c0.xhtml', 'c1.xhtml', 'c2.xhtml'],
  toc: [],
  names: [],
  mediaTypes: {},
}

const step = (model: Model, msg: Msg): Model => update(msg, model)[0]

const opened = (): Model =>
  step(step(scanned(), { _tag: 'OpenBook', id: 'a' }), {
    _tag: 'BookOpened',
    id: 'a',
    epub: EPUB,
  })

// The search kept, while its dialog is open
const searchOf = (model: Model) =>
  dialogOf(model)?._tag === 'Search' ? model.search : null

const pick = (target: Found): Msg => ({
  _tag: 'Search',
  msg: {
    _tag: 'Pick',
    hit: { key: 'k', title: [], where: '', excerpt: null, target },
  },
})

describe('the search dialog', () => {
  it('opens on the book open, or on every book', () => {
    expect(searchOf(step(scanned(), { _tag: 'OpenSearch' }))?.scope).toBeNull()
    expect(searchOf(step(opened(), { _tag: 'OpenSearch' }))?.scope).toBe('a')
  })

  it('opens a chapter found at the first word, and closes', () => {
    const searching = step(step(opened(), { _tag: 'OpenSearch' }), {
      _tag: 'Search',
      msg: { _tag: 'QueryChanged', query: 'Perfect Café' },
    })
    const msg = pick({ id: 'a', at: { _tag: 'Text', chapter: 2 } })
    const picked = step(searching, msg)
    expect(dialogOf(picked)).toBeNull()
    const open = openBookOf(picked)
    expect(open?.chapter).toBe(2)
    expect(open?.moveTarget).toEqual({
      _tag: 'Match',
      words: ['perfect', 'cafe'],
    })
    // A move: back returns to where the search was opened
    expect(urlWriteOf(msg, searching, picked)?._tag).toBe('PushUrl')
  })

  it('opens an entry of the contents at its place, the top of its chapter when it names none', () => {
    const searching = step(opened(), { _tag: 'OpenSearch' })
    const atTop = step(
      searching,
      pick({ id: 'a', at: { _tag: 'Entry', chapter: 2, fragment: null } }),
    )
    expect(openBookOf(atTop)?.chapter).toBe(2)
    expect(openBookOf(atTop)?.moveTarget).toEqual({ _tag: 'Top' })
    const atPlace = step(
      searching,
      pick({ id: 'a', at: { _tag: 'Entry', chapter: 1, fragment: 'late' } }),
    )
    expect(openBookOf(atPlace)?.moveTarget).toEqual({
      _tag: 'Fragment',
      id: 'late',
    })
  })

  it('opens another book at its chapter, once read', () => {
    const searching = step(step(opened(), { _tag: 'OpenSearch' }), {
      _tag: 'Search',
      msg: { _tag: 'QueryChanged', query: 'night' },
    })
    const picked = step(
      searching,
      pick({ id: 'b', at: { _tag: 'Text', chapter: 1 } }),
    )
    expect(picked.opening).toEqual({
      _tag: 'Opening',
      id: 'b',
      at: { chapter: 1, target: { _tag: 'Match', words: ['night'] } },
    })
  })

  it('opens a book found by its title where it was left', () => {
    const picked = step(
      step(scanned(), { _tag: 'OpenSearch' }),
      pick({ id: 'b', at: { _tag: 'Left' } }),
    )
    expect(picked.opening).toEqual({ _tag: 'Opening', id: 'b', at: null })
  })

  it('opens again as it was left, with the result picked, on another book too', () => {
    const typed = step(step(opened(), { _tag: 'OpenSearch' }), {
      _tag: 'Search',
      msg: { _tag: 'QueryChanged', query: 'night' },
    })
    const picked = step(
      step(typed, {
        _tag: 'Search',
        msg: {
          _tag: 'FieldChanged',
          field: 'title',
        },
      }),
      pick({ id: 'b', at: { _tag: 'Text', chapter: 1 } }),
    )
    const kept = picked.search
    expect(kept).toMatchObject({
      query: 'night',
      scope: 'a',
      field: 'title',
      picked: 'k',
    })
    const reopened = step(picked, { _tag: 'OpenSearch' })
    expect(searchOf(reopened)).toEqual(kept)
  })

  it('searches every book again when the book searched is gone', () => {
    const gone: Model = {
      ...scanned(),
      search: { ...initSearch<Found>('gone'), query: 'night' },
    }
    const reopened = searchOf(step(gone, { _tag: 'OpenSearch' }))
    expect(reopened?.scope).toBeNull()
    expect(reopened?.run._tag).toBe('Searching')
  })

  it('searches again when a book of its results is gone, and marks no pick of it', () => {
    const run = {
      _tag: 'Done' as const,
      request: { words: ['night'], scope: null, field: 'both' as const },
      hits: [
        {
          key: 'gone#1',
          title: [],
          where: 'Gone',
          excerpt: null,
          target: { id: 'gone', at: { _tag: 'Left' as const } },
        },
      ],
      total: 1,
      skipped: 0,
    }
    const kept: Model = {
      ...scanned(),
      search: { ...initSearch<Found>(null), query: 'night', run },
    }
    const reopened = step(kept, { _tag: 'OpenSearch' })
    expect(searchOf(reopened)?.run._tag).toBe('Searching')
    const tapped = step(
      { ...kept, dialog: reopened.dialog },
      pick({ id: 'gone', at: { _tag: 'Left' } }),
    )
    expect(tapped.search.picked).toBeNull()
    expect(tapped.opening).toEqual(kept.opening)
  })

  it('takes no result once closed', () => {
    const closed = step(step(scanned(), { _tag: 'OpenSearch' }), {
      _tag: 'CloseDialog',
    })
    expect(step(closed, pick({ id: 'b', at: { _tag: 'Left' } }))).toBe(closed)
  })
})

describe('a place at the words of a search, in the URL', () => {
  it('names the words, so back returns to them', () => {
    const url = encodeAppUrl({
      book: {
        id: 'a',
        at: {
          chapter: 2,
          target: { _tag: 'Match', words: ['perfect', 'cafe'] },
        },
      },
      page: null,
    })
    expect(url).toBe('?book=a&chapter=2&find=perfect+cafe')
    expect(decodeAppUrl(url).book?.at?.target).toEqual({
      _tag: 'Match',
      words: ['perfect', 'cafe'],
    })
    // Typed by hand, folded as a search folds them
    expect(
      decodeAppUrl('?book=a&chapter=2&find=Caf%C3%A9').book?.at?.target,
    ).toEqual({ _tag: 'Match', words: ['cafe'] })
  })
})
