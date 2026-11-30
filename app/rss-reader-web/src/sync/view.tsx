/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
  IconBrandGoogleDrive,
  IconCheck,
  IconCopy,
  IconEye,
  IconEyeOff,
  IconKey,
  IconRefresh,
} from '@tabler/icons-react'
import clsx from 'clsx'
import { type Dispatcher } from 'tea-cup-fp'

import {
  type Deletion,
  type SyncModel,
  type SyncMsg,
  type SyncStatus,
  keyText,
} from './sync'

const BUTTON =
  'border-theme-line hover:bg-theme-hover flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-1 text-xs disabled:opacity-50'
const SOLID =
  'bg-theme-accent text-theme-bg flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium'
const CARD = 'border-theme-line flex flex-col gap-2 rounded-lg border p-3'

interface SyncProps {
  model: SyncModel
  dispatch: Dispatcher<SyncMsg>
  // Runs a sync now (the page runs it, `SyncNow`)
  onSyncNow: () => void
}

// How the last sync went, in a line
const statusText = (status: SyncStatus): string => {
  switch (status._tag) {
    case 'Idle':
      return 'Not synced yet on this page.'
    case 'Syncing':
      return 'Syncing…'
    case 'Synced':
      return `Synced at ${new Date(status.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
    case 'Failed':
      return `Not synced: ${status.error}.`
  }
}

// How syncing goes, or why the delete from the server failed, and a button
// to sync now
const statusView = ({
  status,
  deletion,
  onSyncNow,
}: {
  status: SyncStatus
  deletion: Deletion
  onSyncNow: () => void
}) => {
  const failed = status._tag === 'Failed' || deletion._tag === 'Failed'
  return (
    <div
      role='status'
      className={clsx(
        'bg-theme-panel flex items-center gap-2 rounded-md px-3 py-2 text-xs',
        failed && 'text-theme-danger',
      )}
    >
      <span className='flex-1'>
        {deletion._tag === 'Failed'
          ? `Not synced: ${deletion.error}.`
          : statusText(status)}
      </span>
      <button
        type='button'
        onClick={onSyncNow}
        disabled={status._tag === 'Syncing'}
        className={BUTTON}
      >
        <IconRefresh size='0.875rem' />
        {failed ? 'Retry' : 'Sync now'}
      </button>
    </div>
  )
}

const cardTitleView = (icon: React.ReactNode, title: string) => (
  <h3 className='flex items-center gap-2 text-sm font-semibold'>
    {icon}
    {title}
  </h3>
)

// The sync key, turned on: shown or hidden, copied, turned off
const keyOnView = ({
  model,
  dispatch,
  onSyncNow,
}: SyncProps & { model: Extract<SyncModel, { _tag: 'KeyOn' }> }) => (
  <div className={CARD}>
    {cardTitleView(<IconKey size='1rem' />, 'Sync key')}
    <p className='text-theme-text-muted text-xs'>
      Sync is on with this key. Type it on another device to bring your feeds
      and what you have read there.
    </p>
    <code className='bg-theme-panel rounded-md px-3 py-2 text-center text-sm break-words'>
      {model.showKey ? keyText(model.key) : '•••• •••• •••• •••• •••• ••••'}
    </code>
    <div className='flex justify-center gap-2'>
      <button
        type='button'
        onClick={() => dispatch({ _tag: 'ToggleShowKey' })}
        className={BUTTON}
      >
        {model.showKey ? (
          <IconEyeOff size='0.875rem' />
        ) : (
          <IconEye size='0.875rem' />
        )}
        {model.showKey ? 'Hide' : 'Show'}
      </button>
      <button
        type='button'
        onClick={() => dispatch({ _tag: 'CopyKey' })}
        className={BUTTON}
      >
        {model.copied ? (
          <IconCheck size='0.875rem' />
        ) : (
          <IconCopy size='0.875rem' />
        )}
        {model.copied ? 'Copied' : 'Copy'}
      </button>
    </div>
    <p className='text-theme-text-muted text-xs'>
      Keep it somewhere safe, like your password manager: it is the only way to
      open your synced data, and nobody can recover it for you.
    </p>
    {statusView({ status: model.status, deletion: model.deletion, onSyncNow })}
    <div className='flex flex-wrap justify-center gap-2'>
      <button
        type='button'
        onClick={() => dispatch({ _tag: 'TurnOff' })}
        disabled={model.deletion._tag === 'Deleting'}
        title='This device stops syncing; the others go on'
        className={BUTTON}
      >
        Turn off on this device
      </button>
      <button
        type='button'
        onClick={() => dispatch({ _tag: 'TurnOffAndDelete' })}
        disabled={model.deletion._tag === 'Deleting'}
        title='Deletes the synced data from the server: every device of this key stops syncing'
        className={clsx(BUTTON, 'text-theme-danger')}
      >
        {model.deletion._tag === 'Deleting'
          ? 'Deleting…'
          : 'Turn off and delete from the server'}
      </button>
    </div>
  </div>
)

// Sync is off: turn it on with a new key, or join with the key of another
// device
const keyOffView = ({
  model,
  dispatch,
}: SyncProps & { model: Extract<SyncModel, { _tag: 'Off' }> }) => (
  <div className={CARD}>
    {cardTitleView(<IconKey size='1rem' />, 'Sync key')}
    <p className='text-theme-text-muted text-xs'>
      No account: a key of 6 words, made on this device. Your feeds and what you
      have read are encrypted with it before they leave, so the sync server only
      keeps a sealed box it cannot open.
    </p>
    <button
      type='button'
      onClick={() => dispatch({ _tag: 'TurnOnKey' })}
      className={clsx(SOLID, 'self-center')}
    >
      Turn on sync
    </button>
    <form
      className='flex flex-col gap-1.5'
      // Enter merges, the choice that loses nothing
      onSubmit={(event) => {
        event.preventDefault()
        dispatch({ _tag: 'JoinSubmitted', replace: false })
      }}
    >
      <label
        htmlFor='join-key'
        className='text-theme-text-muted text-center text-xs'
      >
        Or join with the key of another device
      </label>
      <div className='flex gap-1.5'>
        <input
          id='join-key'
          type='text'
          autoComplete='off'
          spellCheck={false}
          placeholder='six words of your key'
          value={model.joinKey}
          onChange={(event) =>
            dispatch({ _tag: 'JoinKeyChanged', key: event.target.value })
          }
          className='border-theme-line focus:border-theme-text-muted min-w-0 flex-1 rounded-md border bg-transparent px-2 py-1 text-sm outline-none'
        />
        <button type='submit' className={BUTTON}>
          Merge
        </button>
        <button
          type='button'
          onClick={() => dispatch({ _tag: 'ReplaceAsked' })}
          className={BUTTON}
        >
          Replace
        </button>
      </div>
      <p className='text-theme-text-muted text-center text-xs'>
        Merge combines the feeds of this device with the synced ones, on all
        your devices. Replace drops the ones of this device and takes only the
        synced ones.
      </p>
      {model.joinError !== null && (
        <p className='text-theme-danger text-center text-xs'>
          {model.joinError}
        </p>
      )}
      {model.confirmReplace && (
        <div
          role='alert'
          className='border-theme-danger flex flex-col items-center gap-2 rounded-md border p-3 text-center text-xs'
        >
          <p>
            Replace the feeds, articles and read marks of this device with the
            synced ones? What is only on this device is lost, and this cannot be
            undone. Nothing is cleared until the synced data arrives.
          </p>
          <div className='flex gap-1.5'>
            <button
              type='button'
              onClick={() => dispatch({ _tag: 'ReplaceCancelled' })}
              className={BUTTON}
            >
              Cancel
            </button>
            <button
              type='button'
              onClick={() => dispatch({ _tag: 'JoinSubmitted', replace: true })}
              className={clsx(BUTTON, 'text-theme-danger')}
            >
              Replace this device
            </button>
          </div>
        </div>
      )}
    </form>
  </div>
)

// Google Drive, the other way to sync: not built yet, so it says so
const driveView = () => (
  <div className={CARD}>
    {cardTitleView(<IconBrandGoogleDrive size='1rem' />, 'Google Drive')}
    <p className='text-theme-text-muted text-xs'>
      Keep your feeds in a hidden folder of your own Google Drive: sign in again
      on any device to get them back, with no key to keep.
    </p>
    <span className='bg-theme-panel text-theme-text-muted self-center rounded-full px-2.5 py-0.5 text-xs font-medium'>
      Coming soon
    </span>
  </div>
)

// What the Sync dialog holds
export const syncDialogContentView = ({
  model,
  dispatch,
  onSyncNow,
}: SyncProps) => (
  <div className='flex flex-col gap-3'>
    {model._tag === 'KeyOn'
      ? keyOnView({ model, dispatch, onSyncNow })
      : keyOffView({ model, dispatch, onSyncNow })}
    {driveView()}
  </div>
)
