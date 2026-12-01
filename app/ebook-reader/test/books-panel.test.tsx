/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { NO_DRIVE } from '../src/renderer/drive'
import {
  type BookRow,
  BooksPanelMemo,
  booksPanelProps,
} from '../src/renderer/panel/books'
import { type Model, type Msg } from '../src/renderer/type'
import { modelWith } from '../src/renderer/update'
import { type LibraryFile } from '../src/shared/api'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const file = (
  id: string,
  folder: string,
  subfolder = '',
  source: LibraryFile['source'] = 'local',
): LibraryFile => ({
  id,
  fileName: `${id}.epub`,
  folder,
  subfolder,
  modifiedAt: 0,
  source,
  cached: true,
  imported: false,
  size: null,
})

// A library of two folders, a book in a subfolder of a subfolder, and a
// book of Google Drive, connected
const model: Model = {
  ...modelWith(),
  library: {
    settings: {
      folders: ['/me/Books', '/me/Novels'],
      addTo: '/me/Books',
      addToDrive: true,
    },
    files: [
      file('top', '/me/Books'),
      file('deep', '/me/Books', 'Fiction/Old'),
      file('novel', '/me/Novels'),
      file('drive:1', '', '', 'drive'),
    ],
    drive: { available: true, connected: true, canImport: false, error: null },
  },
  drive: { ...NO_DRIVE, token: 'token', at: 1 },
}

const handle = { draggable: true }

let root: Root
let container: HTMLElement
let sent: Msg[]

const show = (closedGroups: string[]) =>
  act(() =>
    root.render(
      <BooksPanelMemo
        {...booksPanelProps({ ...model, closedGroups }, handle, (msg) => {
          sent.push(msg)
        })}
      />,
    ),
  )

// The names of the groups and books shown, in order
const shown = () =>
  Array.from(
    container.querySelectorAll<HTMLElement>(
      'button[aria-expanded]:not([aria-hidden]), li.group > button:first-child',
    ),
  ).map((button) => button.textContent)

const ids = (rows: BookRow[]) => rows.map((row) => row.id)

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  sent = []
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('the Books panel', () => {
  it('groups the books by library folder, subfolder and Google Drive', () => {
    const { groups } = booksPanelProps(model, handle, () => undefined)
    expect(groups?.map((group) => [group.name, ids(group.books)])).toEqual([
      ['Books', ['top']],
      ['Novels', ['novel']],
      ['Google Drive', ['drive:1']],
    ])
    const fiction = groups?.[0]?.groups[0]
    expect(fiction?.name).toBe('Fiction')
    expect(fiction?.groups[0]?.id).toBe('/me/Books/Fiction/Old')
    expect(ids(fiction?.groups[0]?.books ?? [])).toEqual(['deep'])
  })

  it('shows a group open with its books, then its subfolders', () => {
    show([])
    expect(shown()).toEqual([
      'Books',
      'top',
      'Fiction',
      'Old',
      'deep',
      'Novels',
      'novel',
      'Google Drive',
      'drive:1',
    ])
  })

  it('hides everything under a group closed, its subfolders too', () => {
    show(['/me/Books'])
    expect(shown()).toEqual([
      'Books',
      'Novels',
      'novel',
      'Google Drive',
      'drive:1',
    ])
    show(['/me/Books/Fiction'])
    expect(shown()).toEqual([
      'Books',
      'top',
      'Fiction',
      'Novels',
      'novel',
      'Google Drive',
      'drive:1',
    ])
  })

  it('opens and closes a group from its row', () => {
    show([])
    const row = container.querySelector<HTMLButtonElement>(
      'button[aria-expanded="true"]:not([aria-hidden])',
    )
    act(() => row?.click())
    expect(sent).toEqual([{ _tag: 'ToggleGroup', id: '/me/Books' }])
  })
})
