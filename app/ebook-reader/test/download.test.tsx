/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  BIG_BOOK_BYTES,
  type Download,
  asksBeforeDownload,
  downloadView,
  progressShare,
  progressText,
} from '../src/renderer/download'
import { type Msg } from '../src/renderer/type'
import { type LibraryFile } from '../src/shared/api'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

const drive = (size: number | null, cached = false): LibraryFile => ({
  id: 'drive:a',
  fileName: 'A.epub',
  folder: '',
  subfolder: '',
  modifiedAt: 0,
  source: 'drive',
  cached,
  imported: false,
  size,
})

describe('the size of a download', () => {
  it('says how much came, out of the size when known', () => {
    expect(progressText(123_400_000, 329_000_000)).toBe('123 of 329 MB')
    expect(progressText(1_250_000, 2_000_000)).toBe('1.3 of 2.0 MB')
    expect(progressText(5_000_000, null)).toBe('5.0 MB')
  })

  it('draws the share received, none while the size is not known', () => {
    expect(progressShare(50, 200)).toBe(0.25)
    expect(progressShare(300, 200)).toBe(1)
    expect(progressShare(1, null)).toBeNull()
    expect(progressShare(1, 0)).toBeNull()
  })

  it('asks first on a phone for a book of Drive over 100 MB only', () => {
    expect(asksBeforeDownload(drive(BIG_BOOK_BYTES + 1), true)).toBe(true)
    expect(asksBeforeDownload(drive(BIG_BOOK_BYTES), true)).toBe(false)
    expect(asksBeforeDownload(drive(BIG_BOOK_BYTES + 1), false)).toBe(false)
    expect(asksBeforeDownload(drive(BIG_BOOK_BYTES + 1, true), true)).toBe(
      false,
    )
    expect(asksBeforeDownload(drive(null), true)).toBe(false)
    expect(asksBeforeDownload(undefined, true)).toBe(false)
  })
})

describe('the view of a download', () => {
  let root: Root
  let container: HTMLElement
  let sent: Msg[]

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

  const show = (download: Download, compact: boolean) =>
    act(() =>
      root.render(
        downloadView({
          id: 'drive:a',
          title: 'A',
          download,
          compact,
          dispatch: (msg) => {
            sent.push(msg)
          },
        }),
      ),
    )

  it('shows how far it is, and cancels it', () => {
    show(
      { _tag: 'Downloading', received: 39_000_000, total: 323_000_000 },
      false,
    )
    const bar = container.querySelector('[role=progressbar]')
    expect(bar?.getAttribute('aria-label')).toBe('Downloaded')
    expect(bar?.getAttribute('aria-valuenow')).toBe('12')
    expect(container.textContent).toContain(
      'Downloading from Google Drive: 39 of 323 MB',
    )
    // Read from the bar when asked, never announced at every step
    expect(container.querySelector('[role=alert]')).toBeNull()
    container
      .querySelector<HTMLButtonElement>(
        '[aria-label="Cancel the download of A"]',
      )
      ?.click()
    expect(sent).toEqual([{ _tag: 'CancelDownload', id: 'drive:a' }])
  })

  it('says why it failed, and tries it again', () => {
    show({ _tag: 'Failed', error: 'The download stopped' }, true)
    expect(container.querySelector('[role=alert]')?.textContent).toBe(
      'The download stopped',
    )
    expect(container.querySelector('[role=progressbar]')).toBeNull()
    container
      .querySelector<HTMLButtonElement>(
        '[aria-label="Retry the download of A"]',
      )
      ?.click()
    expect(sent).toEqual([{ _tag: 'RetryDownload', id: 'drive:a' }])
  })
})
