/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { driveTakesBooks, driveTakesNewBooks } from '../src/renderer/drive'
import { booksPanelProps } from '../src/renderer/panel/books'
import { modelWith } from '../src/renderer/update'
import { type DriveStatus } from '../src/shared/api'

const WITH_CLIENT: DriveStatus = {
  available: true,
  connected: true,
  canImport: true,
  error: null,
}

const WITHOUT_CLIENT: DriveStatus = { ...WITH_CLIENT, available: false }

describe('where the books added go', () => {
  it('goes to Google Drive only with a token in a build with a client', () => {
    expect(driveTakesBooks(true, WITH_CLIENT)).toBe(true)
    expect(driveTakesBooks(true, null)).toBe(true)
    expect(driveTakesBooks(false, WITH_CLIENT)).toBe(false)
    // A token from the box of the sync key, which this build cannot use
    expect(driveTakesBooks(true, WITHOUT_CLIENT)).toBe(false)
  })

  it('goes to Google Drive only while it is chosen for new books', () => {
    const settings = { folders: ['/Books'], addTo: '/Books' }
    const chosen = { ...settings, addToDrive: true }
    const folder = { ...settings, addToDrive: false }
    expect(driveTakesNewBooks(chosen, true, WITH_CLIENT)).toBe(true)
    expect(driveTakesNewBooks(folder, true, WITH_CLIENT)).toBe(false)
    expect(driveTakesNewBooks(chosen, false, WITH_CLIENT)).toBe(false)
    expect(driveTakesNewBooks(chosen, true, WITHOUT_CLIENT)).toBe(false)
    // Before the library is first looked at, as the app chooses at first
    expect(driveTakesNewBooks(null, true, null)).toBe(true)
  })

  it('offers no upload or move in a build without a client', () => {
    const props = booksPanelProps(
      {
        ...modelWith([], undefined, { token: 'refresh', at: 1 }),
        library: {
          settings: { folders: ['/Books'], addTo: '/Books', addToDrive: true },
          files: [
            {
              id: 'a',
              fileName: 'a.epub',
              folder: '/Books',
              subfolder: '',
              modifiedAt: 0,
              source: 'local',
              cached: true,
              imported: false,
              size: null,
            },
          ],
          browser: null,
          drive: WITHOUT_CLIENT,
        },
      },
      { draggable: false },
      () => undefined,
    )
    expect(props.driveTakesBooks).toBe(false)
    expect(props.groups?.[0]?.books.map((row) => row.movable)).toEqual([false])
    // Nor a Google Drive group it could never fill
    expect(props.groups?.map((group) => group.kind)).toEqual(['folder'])
  })
})
