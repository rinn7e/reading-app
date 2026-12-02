/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { memoryStore } from '../src/store'
import {
  type SyncEnv,
  type SyncModel,
  type SyncMsg,
  readKey,
  syncUpdate,
} from '../src/sync/sync'
import { type ToastMsg, showToast, toastRequests } from '../src/toast/toast'

const KEY = readKey('acid acorn abacus agent alarm album')
if (typeof KEY !== 'string') {
  throw new Error('not a key')
}

const ON: SyncModel = {
  _tag: 'KeyOn',
  key: KEY,
  showKey: false,
  copied: false,
  status: { _tag: 'Synced', at: 1 },
  replacing: false,
  joining: false,
  leaving: { _tag: 'None' },
}

const ENV = {
  store: memoryStore(),
  deleteBox: () => Promise.resolve(),
  clearDevice: () => Promise.resolve(),
} satisfies SyncEnv

afterEach(() => vi.unstubAllGlobals())

// The messages the command of a step sends back, once its tasks have run
const messagesOf = async (msg: SyncMsg): Promise<SyncMsg[]> => {
  const sent: SyncMsg[] = []
  syncUpdate(msg, ON, ENV)[1].execute((each) => sent.push(each))
  await new Promise((done) => setTimeout(done, 0))
  return sent
}

const clipboardAnswering = (answer: () => Promise<void>) =>
  vi.stubGlobal('navigator', {
    ...navigator,
    clipboard: { writeText: answer },
  })

describe('the copy of the sync key', () => {
  it('shows it copied on its button', async () => {
    clipboardAnswering(() => Promise.resolve())
    expect(await messagesOf({ _tag: 'CopyKey' })).toEqual([{ _tag: 'Copied' }])
    expect(syncUpdate({ _tag: 'Copied' }, ON, ENV)[0]).toMatchObject({
      copied: true,
    })
  })

  it('says why it failed in a toast, and where to copy the key by hand', async () => {
    clipboardAnswering(() =>
      Promise.reject(new Error('Write permission denied')),
    )
    const sent = await messagesOf({ _tag: 'CopyKey' })
    expect(sent).toEqual([
      { _tag: 'CopyFailed', error: 'Write permission denied' },
    ])
    const [same, cmd] = syncUpdate(
      { _tag: 'CopyFailed', error: 'Write permission denied' },
      ON,
      ENV,
    )
    expect(same).toEqual(ON)
    const asked: ToastMsg[] = []
    const sub = toastRequests()
    sub.init((msg) => asked.push(msg))
    cmd.execute(() => undefined)
    sub.release()
    expect(asked).toEqual([
      showToast(
        'Could not copy the key (Write permission denied): show the key in the Sync section to copy it by hand',
        'Failed',
      ),
    ])
  })
})
