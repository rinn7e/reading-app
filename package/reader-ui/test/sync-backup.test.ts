/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { memoryStore } from '../src/store'
import {
  backupFileName,
  backupSettingsOf,
  deviceToTake,
  saveFile,
} from '../src/sync/backup'
import {
  DEFAULT_SETTINGS,
  type DeviceEntry,
  EMPTY_SETTINGS_SYNC,
  settingsSyncUpdate,
} from '../src/sync/settings'

// The parts of a backup file every app shares: its name, the settings of
// this device apart from the account, and when the settings of the device
// it was made on are taken here

const HERE = { id: 'here', name: 'Mac' }
const FILE_DEVICE: DeviceEntry = {
  name: 'Old Mac',
  at: 50,
  layout: { order: ['a'] },
  own: { scheme: 'dark' },
}

describe('a backup file', () => {
  it('is named after the app and the day', () => {
    expect(
      backupFileName('R7E Ebook Reader', new Date(2026, 11, 2, 23).getTime()),
    ).toBe('R7E Ebook Reader backup 2026-12-02.json')
  })

  it('keeps the account settings and this device apart, and no other device', () => {
    const box = {
      account: { theme: ['cream', 3] as [unknown, number] },
      devices: { here: FILE_DEVICE, other: { ...FILE_DEVICE, name: 'Phone' } },
    }
    expect(
      backupSettingsOf(box, { ...EMPTY_SETTINGS_SYNC, device: HERE }),
    ).toEqual({
      settings: { account: box.account, devices: {} },
      device: FILE_DEVICE,
    })
    expect(backupSettingsOf(box, EMPTY_SETTINGS_SYNC).device).toBeNull()
  })

  it('takes the settings of its device with Replace, or with Merge when they are later', () => {
    const model = { ...EMPTY_SETTINGS_SYNC, device: HERE, at: 60 }
    expect(deviceToTake(FILE_DEVICE, model, true)).toBe(FILE_DEVICE)
    expect(deviceToTake(FILE_DEVICE, model, false)).toBeNull()
    expect(deviceToTake(FILE_DEVICE, { ...model, at: 10 }, false)).toBe(
      FILE_DEVICE,
    )
    expect(deviceToTake(null, model, true)).toBeNull()
  })

  it('sets this device up like the device of the file, stamped now', () => {
    const model = { ...EMPTY_SETTINGS_SYNC, device: HERE }
    const step = settingsSyncUpdate(
      { _tag: 'TakeDeviceAt', entry: FILE_DEVICE, at: 70 },
      model,
      DEFAULT_SETTINGS,
      memoryStore(),
    )
    expect(step.model).toMatchObject({ own: ['scheme'], at: 70, device: HERE })
    expect(step.settings?.theme.scheme).toBe('dark')
    expect(step.layout).toEqual(FILE_DEVICE.layout)
    expect(step.changed).toBe(true)
  })
})

// The ways a file reaches the user: the share sheet where the device
// shares files, a download elsewhere, or a refusal in an app window that
// cannot download
describe('saving a backup file', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const sharing = (share: () => Promise<void>) => {
    const shared = vi.fn(share)
    vi.stubGlobal('navigator', {
      ...navigator,
      share: shared,
      canShare: () => true,
    })
    return shared
  }

  const downloads = () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:file')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    return vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined)
  }

  it('hands it to the share sheet', async () => {
    const shared = sharing(() => Promise.resolve())
    await expect(saveFile('b.json', '{}', true)).resolves.toBe(true)
    expect(shared).toHaveBeenCalledOnce()
  })

  it('answers no file handed over when the share sheet is closed', async () => {
    sharing(() => Promise.reject(new DOMException('closed', 'AbortError')))
    await expect(saveFile('b.json', '{}', true, false)).resolves.toBe(false)
  })

  it('fails when the share fails otherwise', async () => {
    sharing(() => Promise.reject(new DOMException('no', 'NotAllowedError')))
    await expect(saveFile('b.json', '{}', true)).rejects.toThrow('no')
  })

  it('downloads it where nothing is shared, or refuses in an app window', async () => {
    vi.stubGlobal('navigator', { ...navigator, share: undefined })
    const clicked = downloads()
    await expect(saveFile('b.json', '{}', true)).resolves.toBe(true)
    expect(clicked).toHaveBeenCalledOnce()
    await expect(saveFile('b.json', '{}', true, false)).rejects.toThrow(
      'this device cannot share a file',
    )
    // Not asked to share: a download, even where sharing works
    const shared = sharing(() => Promise.resolve())
    await expect(saveFile('b.json', '{}', false)).resolves.toBe(true)
    expect(shared).not.toHaveBeenCalled()
    expect(clicked).toHaveBeenCalledTimes(2)
  })
})
