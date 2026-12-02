/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { memoryStore } from 'reader-ui/store'
import { describe, expect, it } from 'vitest'

import {
  type BookGroup,
  DRIVE_GROUP,
  type Shelved,
  WEB_GROUP,
  bookGroupsOf,
  decodeClosedGroups,
  loadClosedGroups,
  saveClosedGroups,
  toggledGroups,
} from '../src/renderer/group'

// A book of a folder, its row being its title
const local = (
  title: string,
  folder: string,
  subfolder = '',
): Shelved<string> => ({
  row: title,
  source: 'local',
  folder,
  subfolder,
  sortKey: title,
})

const inDrive = (title: string): Shelved<string> => ({
  row: title,
  source: 'drive',
  folder: '',
  subfolder: '',
  sortKey: title,
})

// A group as names only: its name, its books and its subgroups
type Outline = [string, string[], Outline[]]
const outline = (group: BookGroup<string>): Outline => [
  group.name,
  group.books,
  group.groups.map(outline),
]

describe('the groups of the Books panel', () => {
  it('has a group per library folder, in the order of the library', () => {
    const groups = bookGroupsOf(
      [local('B', '/me/Novels'), local('A', '/me/Books')],
      ['/me/Novels', '/me/Books', '/me/Empty'],
      false,
    )
    expect(groups.map(outline)).toEqual([
      ['Novels', ['B'], []],
      ['Books', ['A'], []],
      ['Empty', [], []],
    ])
    expect(groups.map((group) => group.id)).toEqual([
      '/me/Novels',
      '/me/Books',
      '/me/Empty',
    ])
  })

  it('shows two copies of one book under their two folders, named apart', () => {
    const groups = bookGroupsOf(
      [local('Same', '/me/a/Books'), local('Same', '/me/b/Books')],
      ['/me/a/Books', '/me/b/Books'],
      false,
    )
    expect(groups.map(outline)).toEqual([
      ['a/Books', ['Same'], []],
      ['b/Books', ['Same'], []],
    ])
  })

  it('nests the subfolders as on disk: books first, then subfolders, each by name', () => {
    const [books] = bookGroupsOf(
      [
        local('Deep', '/me/Books', 'Fiction/Old/Older'),
        local('Zed', '/me/Books', 'Fiction'),
        local('Top', '/me/Books'),
        local('Alpha', '/me/Books', 'Fiction'),
        local('Note', '/me/Books', 'Apple'),
      ],
      ['/me/Books'],
      false,
    )
    expect(books && outline(books)).toEqual([
      'Books',
      ['Top'],
      [
        ['Apple', ['Note'], []],
        ['Fiction', ['Alpha', 'Zed'], [['Old', [], [['Older', ['Deep'], []]]]]],
      ],
    ])
    expect(books?.groups[1]?.groups[0]?.id).toBe('/me/Books/Fiction/Old')
  })

  it('leaves out a subfolder with no book, and shows one whose book is deeper', () => {
    // Only the books found name subfolders, so `Empty` never shows; `Old`
    // holds no book of its own but one under it
    const [books] = bookGroupsOf(
      [local('Deep', '/me/Books', 'Old/Older')],
      ['/me/Books'],
      false,
    )
    expect(books && outline(books)).toEqual([
      'Books',
      [],
      [['Old', [], [['Older', ['Deep'], []]]]],
    ])
  })

  it('has a flat Google Drive group while Drive is connected', () => {
    const groups = bookGroupsOf(
      [inDrive('Z'), inDrive('A'), local('L', '/me/Books')],
      ['/me/Books'],
      true,
    )
    expect(groups.map(outline)).toEqual([
      ['Books', ['L'], []],
      ['Google Drive', ['A', 'Z'], []],
    ])
    expect(groups[1]).toMatchObject({ id: DRIVE_GROUP, kind: 'drive' })
    expect(bookGroupsOf<string>([], ['/me/Books'], true).map(outline)).toEqual([
      ['Books', [], []],
      ['Google Drive', [], []],
    ])
    // Books of Drive still listed after it was disconnected keep the group
    expect(
      bookGroupsOf([inDrive('A')], ['/me/Books'], false).map(outline),
    ).toEqual([
      ['Books', [], []],
      ['Google Drive', ['A'], []],
    ])
    expect(bookGroupsOf<string>([], ['/me/Books'], false).map(outline)).toEqual(
      [['Books', [], []]],
    )
  })

  it('has a flat From the web group while it holds a book', () => {
    const onTheWeb = (title: string): Shelved<string> => ({
      ...inDrive(title),
      source: 'web',
    })
    const groups = bookGroupsOf(
      [onTheWeb('Z'), onTheWeb('A'), inDrive('D')],
      ['/me/Books'],
      false,
    )
    expect(groups.map(outline)).toEqual([
      ['Books', [], []],
      ['Google Drive', ['D'], []],
      ['From the web', ['A', 'Z'], []],
    ])
    expect(groups[2]).toMatchObject({ id: WEB_GROUP, kind: 'web' })
    // None while it holds no book
    expect(bookGroupsOf<string>([], ['/me/Books'], true).map(outline)).toEqual([
      ['Books', [], []],
      ['Google Drive', [], []],
    ])
  })

  it('keeps a book of a folder the library no longer names, after the others', () => {
    const groups = bookGroupsOf(
      [local('Gone', '/me/Old'), local('Kept', '/me/Books')],
      ['/me/Books'],
      false,
    )
    expect(groups.map(outline)).toEqual([
      ['Books', ['Kept'], []],
      ['Old', ['Gone'], []],
    ])
  })
})

describe('the groups closed', () => {
  it('close and open again by their id', () => {
    expect(toggledGroups([], '/me/Books')).toEqual(['/me/Books'])
    expect(toggledGroups(['/me/Books', 'drive'], '/me/Books')).toEqual([
      'drive',
    ])
  })

  it('are kept on the device and read back', () => {
    const store = memoryStore()
    expect(loadClosedGroups(store)).toEqual([])
    saveClosedGroups(store, ['/me/Books', DRIVE_GROUP])
    expect(loadClosedGroups(store)).toEqual(['/me/Books', DRIVE_GROUP])
  })

  it('read back as kept, and all open from nothing or anything else', () => {
    expect(decodeClosedGroups('{"closed":["/me/Books/Old"]}')).toEqual([
      '/me/Books/Old',
    ])
    expect(decodeClosedGroups(null)).toEqual([])
    expect(decodeClosedGroups('not json')).toEqual([])
    expect(decodeClosedGroups('{"closed":[1]}')).toEqual([])
  })
})
