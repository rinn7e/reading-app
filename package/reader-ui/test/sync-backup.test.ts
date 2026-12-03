/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import * as t from 'io-ts'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { READING_DEFAULTS } from '../src/reading/reading'
import { memoryStore } from '../src/store'
import {
  backupFileName,
  backupSettingsOf,
  deviceToTake,
  readBackup,
  saveFile,
} from '../src/sync/backup'
import {
  type Device,
  type DeviceEntry,
  EMPTY_SETTINGS_SYNC,
  newSettingsOf,
  settingsSyncUpdate,
} from '../src/sync/settings'

const COMPUTER_SETTINGS = newSettingsOf('computer', READING_DEFAULTS)

// The parts of a backup file every app shares: its name, the settings of
// this device apart from the account, and when the settings of the device
// it was made on are taken here

const HERE: Device = { id: 'here', name: 'Mac', kind: 'computer' }
const FILE_DEVICE: DeviceEntry = {
  name: 'Old Mac',
  kind: 'computer',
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

  it('keeps the account settings, the ones of each kind and this device apart, and no other device', () => {
    const box = {
      account: { theme: ['cream', 3] as [unknown, number] },
      kinds: { phone: { 'reading.font': ['sans', 4] as [unknown, number] } },
      devices: { here: FILE_DEVICE, other: { ...FILE_DEVICE, name: 'Phone' } },
    }
    expect(
      backupSettingsOf(box, { ...EMPTY_SETTINGS_SYNC, device: HERE }),
    ).toEqual({
      settings: { account: box.account, kinds: box.kinds, devices: {} },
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
      COMPUTER_SETTINGS,
      memoryStore(),
      READING_DEFAULTS,
    )
    expect(step.model).toMatchObject({ own: ['scheme'], at: 70, device: HERE })
    expect(step.settings?.theme.scheme).toBe('dark')
    expect(step.layout).toEqual(FILE_DEVICE.layout)
    expect(step.changed).toBe(true)
  })
})

describe('the device of a file', () => {
  const ownWidth = (kind: 'phone' | 'computer'): DeviceEntry => ({
    ...FILE_DEVICE,
    kind,
    own: { 'reading.width': 'wide' },
  })
  const taken = (entry: DeviceEntry) =>
    settingsSyncUpdate(
      { _tag: 'TakeDeviceAt', entry, at: 70 },
      { ...EMPTY_SETTINGS_SYNC, device: HERE },
      COMPUTER_SETTINGS,
      memoryStore(),
      READING_DEFAULTS,
    )

  it('gives this device the reading settings it kept, when of the same kind', () => {
    const step = taken(ownWidth('computer'))
    expect(step.model.own).toEqual(['reading.width'])
    expect(step.settings?.reading.width).toBe('wide')
  })

  it('leaves the reading settings here when of another kind', () => {
    const step = taken(ownWidth('phone'))
    expect(step.model.own).toEqual([])
    expect(step.settings?.reading.width).toBe(COMPUTER_SETTINGS.reading.width)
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

// A file of format 1, written before the kinds of device: its device gets
// the kind its name says, the name the release gave it from its browser
describe('a backup file of format 1', () => {
  const FORMAT = {
    app: 'test-app',
    snapshot: { codec: t.unknown, version: 1, steps: [] },
    local: t.unknown,
  }
  const fileOf = (device: unknown, format = 1) =>
    JSON.stringify({
      backup: 'test-app',
      format,
      exportedAt: '2026-12-01T10:00:00.000Z',
      snapshot: { v: 1 },
      device,
      local: null,
    })
  const deviceOf = (text: string) => {
    const read = readBackup(FORMAT, text)
    return read._tag === 'Read' ? read.backup.device : read._tag
  }
  const entry = (name: string) => ({ name, at: 5, layout: null, own: {} })

  it('takes a phone for an iPhone or an Android, a computer for any other name', () => {
    expect(deviceOf(fileOf(entry('iPhone')))).toEqual({
      ...entry('iPhone'),
      kind: 'phone',
    })
    expect(deviceOf(fileOf(entry('Android')))).toMatchObject({ kind: 'phone' })
    expect(deviceOf(fileOf(entry('Mac')))).toMatchObject({ kind: 'computer' })
    expect(deviceOf(fileOf(entry('Kitchen')))).toMatchObject({
      kind: 'computer',
    })
    expect(deviceOf(fileOf(null))).toBeNull()
  })

  it('is read as it is in format 2, and refused in a format before 1 or after 2', () => {
    const phone = { ...entry('Work'), kind: 'phone' }
    expect(deviceOf(fileOf(phone, 2))).toEqual(phone)
    expect(deviceOf(fileOf(phone, 3))).toBe('Newer')
    expect(deviceOf(fileOf(entry('Mac'), 0))).toBe('Broken')
    // Format 2 needs the kind
    expect(deviceOf(fileOf(entry('Mac'), 2))).toBe('Broken')
  })
})
