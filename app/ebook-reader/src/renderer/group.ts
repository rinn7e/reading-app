/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import * as A from 'fp-ts/Array'
import { isRight } from 'fp-ts/Either'
import * as EqClass from 'fp-ts/Eq'
import * as S from 'fp-ts/string'
import * as t from 'io-ts'
import { type Store } from 'reader-ui/store'

import { ON_PHONE, PHONE_FOLDER } from './app'
import { folderNames } from './folder'

// The books of the Books panel grouped by where they are kept: a group per
// library folder, holding the tree of its subfolders as it is on disk, a
// Google Drive group and a group of the books added from a URL, with no
// subfolders

// The ids of the Google Drive group and of the group of the web; the group
// of a folder is named by its path, so which groups are closed is kept by
// path
export const DRIVE_GROUP = 'drive'
export const WEB_GROUP = 'web'

// A book as the grouping sees it: where it is kept, and its row (any value,
// with the text it is sorted by)
export interface Shelved<Row> {
  row: Row
  source: 'local' | 'drive' | 'web'
  folder: string
  subfolder: string
  sortKey: string
}

export interface BookGroup<Row> {
  // The path of its folder, `DRIVE_GROUP` or `WEB_GROUP`
  id: string
  name: string
  kind: 'folder' | 'drive' | 'web'
  // The books right in it, by title
  books: Row[]
  // Its subfolders that hold a book, at any depth, by name
  groups: BookGroup<Row>[]
}

const KindEq: EqClass.Eq<BookGroup<unknown>['kind']> = S.Eq

export const getBookGroupEq = <Row>(
  RowEq: EqClass.Eq<Row>,
): EqClass.Eq<BookGroup<Row>> => {
  const GroupEq: EqClass.Eq<BookGroup<Row>> = EqClass.fromEquals((x, y) =>
    StructEq.equals(x, y),
  )
  const StructEq: EqClass.Eq<BookGroup<Row>> = EqClass.struct<BookGroup<Row>>({
    id: S.Eq,
    name: S.Eq,
    kind: KindEq,
    books: A.getEq(RowEq),
    groups: A.getEq(GroupEq),
  })
  return GroupEq
}

export const getBookGroupsEq = <Row>(RowEq: EqClass.Eq<Row>) =>
  NullableEq(A.getEq(getBookGroupEq(RowEq)))

const byText = (a: string, b: string) => a.localeCompare(b)

// A group and its subfolders, from the books under it, each with the path
// of subfolders left between the group and the book
const groupOf = <Row>(
  id: string,
  name: string,
  kind: BookGroup<Row>['kind'],
  books: { book: Shelved<Row>; rest: string[] }[],
): BookGroup<Row> => {
  const here = books
    .filter(({ rest }) => rest.length === 0)
    .map(({ book }) => book)
    .sort((a, b) => byText(a.sortKey, b.sortKey))
  const below = new Map<string, { book: Shelved<Row>; rest: string[] }[]>()
  for (const { book, rest } of books) {
    const [first, ...others] = rest
    if (first !== undefined) {
      below.set(first, [...(below.get(first) ?? []), { book, rest: others }])
    }
  }
  const groups = [...below.keys()]
    .sort(byText)
    .map((sub) => groupOf(`${id}/${sub}`, sub, 'folder', below.get(sub) ?? []))
  return {
    id,
    name,
    kind,
    books: here.map((book) => book.row),
    groups,
  }
}

const partsOf = (subfolder: string) =>
  subfolder.split('/').filter((part) => part !== '')

// The groups of the Books panel: one per library folder, in the order of
// the library (and one for a folder a book names that the library has no
// more, after them), then Google Drive while this build can use it
// (`driveTakesBooks`) or it holds a book, then From the web while it holds
// a book
export const bookGroupsOf = <Row>(
  books: Shelved<Row>[],
  folders: readonly string[],
  driveTakesBooks: boolean,
): BookGroup<Row>[] => {
  const local = books.filter((book) => book.source === 'local')
  const all = [...new Set([...folders, ...local.map((book) => book.folder)])]
  // A phone has one folder, the Documents folder of the app
  const names: Record<string, string> = ON_PHONE
    ? Object.fromEntries(all.map((folder) => [folder, PHONE_FOLDER]))
    : folderNames(all)
  const drive = books.filter((book) => book.source === 'drive')
  const web = books.filter((book) => book.source === 'web')
  return [
    ...all.map((folder) =>
      groupOf(
        folder,
        names[folder] ?? folder,
        'folder',
        local
          .filter((book) => book.folder === folder)
          .map((book) => ({ book, rest: partsOf(book.subfolder) })),
      ),
    ),
    ...(driveTakesBooks || drive.length > 0
      ? [
          groupOf(
            DRIVE_GROUP,
            'Google Drive',
            'drive',
            drive.map((book) => ({ book, rest: [] })),
          ),
        ]
      : []),
    ...(web.length > 0
      ? [
          groupOf(
            WEB_GROUP,
            'From the web',
            'web',
            web.map((book) => ({ book, rest: [] })),
          ),
        ]
      : []),
  ]
}

// --- The groups closed, kept on this device by their id

const GROUPS_KEY = 'groups:v1'

const StoredGroupsCodec = t.type({ closed: t.array(t.string) })

// Nothing kept, or nothing that can be read: every group open
export const decodeClosedGroups = (raw: string | null): string[] => {
  if (raw === null) {
    return []
  }
  try {
    const decoded = StoredGroupsCodec.decode(JSON.parse(raw))
    return isRight(decoded) ? decoded.right.closed : []
  } catch {
    return []
  }
}

export const loadClosedGroups = (store: Store): string[] =>
  decodeClosedGroups(store.read(GROUPS_KEY))

export const saveClosedGroups = (store: Store, closed: string[]): void =>
  store.write(GROUPS_KEY, { closed })

// A group opened when it was closed, closed when it was open
export const toggledGroups = (closed: string[], id: string): string[] =>
  closed.includes(id) ? closed.filter((each) => each !== id) : [...closed, id]
