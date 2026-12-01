/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { folderNames, folderText } from '../src/renderer/folder'

describe('the short name of each library folder', () => {
  it('is its last name', () => {
    expect(
      folderNames(['/Users/me/Books', '/Users/me/Documents/book1']),
    ).toEqual({
      '/Users/me/Books': 'Books',
      '/Users/me/Documents/book1': 'book1',
    })
  })

  it('takes as many of its last names as tell two folders apart', () => {
    expect(
      folderNames([
        '/Users/me/a/Books',
        '/Users/me/b/Books',
        '/Volumes/x/Books/c',
      ]),
    ).toEqual({
      '/Users/me/a/Books': 'a/Books',
      '/Users/me/b/Books': 'b/Books',
      '/Volumes/x/Books/c': 'c',
    })
  })

  it('never shows the name of the account, only `~` for the home folder', () => {
    expect(
      folderNames(['/Users/someone/Books', '/Volumes/Backup/Books']),
    ).toEqual({
      '/Users/someone/Books': '~/Books',
      '/Volumes/Backup/Books': 'Backup/Books',
    })
  })

  it('tells apart a home folder and the shared folder of macOS', () => {
    expect(
      folderNames(['/Users/someone/Books', '/Users/Shared/Books']),
    ).toEqual({
      '/Users/someone/Books': '~/Books',
      '/Users/Shared/Books': 'Shared/Books',
    })
    expect(folderText('/Users/Shared/Books')).toBe('/Users/Shared/Books')
  })

  it('spells out the path when `~` would not tell two folders apart', () => {
    expect(folderNames(['/Users/me/Books', '/home/me/Books'])).toEqual({
      '/Users/me/Books': '/Users/me/Books',
      '/home/me/Books': '/home/me/Books',
    })
  })

  it('shows the home folder as `~` on Linux and Windows too', () => {
    expect(folderText('/home/someone/Books')).toBe('~/Books')
    expect(folderText('C:\\Users\\someone\\Books')).toBe('~\\Books')
    expect(folderText('/Volumes/Backup/Books')).toBe('/Volumes/Backup/Books')
  })

  it('names the folder of Apple Books after it', () => {
    const apple =
      '/Users/me/Library/Mobile Documents/iCloud~com~apple~iBooks/Documents'
    expect(folderNames([apple, '/Users/me/Documents'])).toEqual({
      [apple]: 'Apple Books',
      '/Users/me/Documents': 'Documents',
    })
  })

  it('reads the paths of Windows too', () => {
    expect(folderNames(['C:\\Users\\me\\Books'])).toEqual({
      'C:\\Users\\me\\Books': 'Books',
    })
  })

  it('falls back to the whole path when no last names tell it apart', () => {
    expect(folderNames(['/a/Books', 'a/Books'])).toEqual({
      '/a/Books': '/a/Books',
      'a/Books': 'a/Books',
    })
  })
})
