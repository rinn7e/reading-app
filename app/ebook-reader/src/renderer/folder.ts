/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// The library folders as the window names them

// The folder of Apple Books: a book removed there leaves Apple Books too
export const inAppleBooks = (folder: string) =>
  folder.includes('iCloud~com~apple~iBooks') ||
  folder.includes('com.apple.BKAgentService')

// A folder for people: the home folder as `~` (macOS, Linux and Windows),
// so the name of the account never shows; the shared folder of macOS
// (`/Users/Shared`) is no home
export const folderText = (folder: string) =>
  folder.replace(
    /^(\/Users\/(?!Shared(\/|$))[^/]+|\/home\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)/,
    '~',
  )

const partsOf = (folder: string) =>
  folder.split(/[\\/]/).filter((part) => part !== '')

// The last `count` names of a folder as its path has them, which tell
// folders apart: the folder of Apple Books is Apple Books by its last name
const pathNameOf = (folder: string, count: number) =>
  count === 1 && inAppleBooks(folder)
    ? 'Apple Books'
    : partsOf(folder).slice(-count).join('/')

// The same names as shown, the home folder as `~` once they reach it
const shownNameOf = (folder: string, count: number) =>
  count === 1 && inAppleBooks(folder)
    ? 'Apple Books'
    : partsOf(folderText(folder)).slice(-count).join('/')

// The short name of each library folder, as its group in the Books panel
// shows it: its last name, or as many of its last names as tell it apart
// from the other folders (`a/Books` and `b/Books`), the home folder as
// `~`; the whole path when that still does not tell it apart
export const folderNames = (
  folders: readonly string[],
): Record<string, string> => {
  const all = [...new Set(folders)]
  const shown = all.map((folder): [string, string] => {
    const others = all.filter((other) => other !== folder)
    const count = partsOf(folder).findIndex((_, index) =>
      others.every(
        (other) =>
          pathNameOf(other, index + 1) !== pathNameOf(folder, index + 1),
      ),
    )
    return [
      folder,
      count < 0 ? folderText(folder) : shownNameOf(folder, count + 1),
    ]
  })
  // Two homes of one name (`/Users/me` and `/home/me`) show as one `~`:
  // those are spelled out
  return Object.fromEntries(
    shown.map(([folder, name]) => [
      folder,
      shown.filter(([, other]) => other === name).length > 1 ? folder : name,
    ]),
  )
}
