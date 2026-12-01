/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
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
  type Leave,
  type Leaving,
  type SyncModel,
  type SyncMsg,
  type SyncStatus,
  isLeaving,
  keyText,
} from './sync'

// The sync key card the apps share: the account created (its key and its
// profile, made by the page), shown, copied, joined with, turned off, how
// syncing goes, and leaving the account: Log out, Delete
// account (alone with sync off). What the key carries is said in the
// words of each app (`SyncTexts`)

export const BUTTON =
  'border-theme-line hover:bg-theme-hover flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-1 text-xs disabled:opacity-50'
export const SOLID =
  'bg-theme-accent text-theme-bg flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium'
export const CARD =
  'border-theme-line flex flex-col gap-2 rounded-lg border p-3'

// What the key carries, in the words of an app
export interface SyncTexts {
  // What a device brings from the others, after "bring" (`your feeds and
  // what you have read`)
  carried: string
  // What Merge and Replace do, under the field of a key to join with
  joinHelp: string
  // The question before a join with Replace clears this device
  replaceQuestion: string
  // What Log out and Delete account clear on this device, after
  // "Everything this app keeps here is cleared:" (`your feeds and
  // articles, ...`)
  cleared: string
}

interface SyncProps {
  model: SyncModel
  dispatch: Dispatcher<SyncMsg>
  // Runs a sync now (the page runs it, `SyncNow`)
  onSyncNow: () => void
  texts: SyncTexts
}

const capitalized = (text: string) =>
  `${text.charAt(0).toUpperCase()}${text.slice(1)}`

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

// How syncing goes, and a button to sync now
const statusView = ({
  status,
  onSyncNow,
}: {
  status: SyncStatus
  onSyncNow: () => void
}) => {
  const failed = status._tag === 'Failed'
  return (
    <div
      role='status'
      className={clsx(
        'bg-theme-panel flex items-center gap-2 rounded-md px-3 py-2 text-xs',
        failed && 'text-theme-danger',
      )}
    >
      <span className='flex-1'>{statusText(status)}</span>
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

export const cardTitleView = (icon: React.ReactNode, title: string) => (
  <h3 className='flex items-center gap-2 text-sm font-semibold'>
    {icon}
    {title}
  </h3>
)

// The question of Log out or Delete account, with a key or not
const leaveQuestion = (
  leave: Leave,
  withKey: boolean,
  texts: SyncTexts,
): React.ReactNode[] => {
  const cleared = `Everything this app keeps here is cleared: ${texts.cleared}. It then starts again as new.`
  if (leave === 'AccountGone') {
    return [
      `The account of this sync key was deleted on another device, so this device is logged out. ${cleared}`,
    ]
  }
  if (leave === 'LogOut') {
    return [
      `Log out of this device? ${cleared}`,
      'Your account stays on the sync server, and your other devices keep syncing: this device syncs once more first, so nothing changed here is lost. To come back to it here, join with your sync key: keep it before you log out.',
    ]
  }
  return withKey
    ? [
        'Delete the account? Its synced data is deleted from the sync server, and every device of this key is logged out and cleared at its next sync. The account cannot come back with this key.',
        `Then this device is cleared. ${cleared} This cannot be undone.`,
      ]
    : [
        `Clear this device? With sync off nothing is on the sync server. ${cleared} This cannot be undone.`,
      ]
}

// What the confirm button says while its action runs
const runningText = (leaving: Leaving): string | null => {
  switch (leaving._tag) {
    case 'LastSync':
      return 'Syncing…'
    case 'Deleting':
      return 'Deleting…'
    case 'Clearing':
      return 'Clearing…'
    case 'None':
    case 'Asking':
    case 'LastSyncFailed':
    case 'Failed':
      return null
  }
}

const leaveOf = (leaving: Leaving): Leave => {
  switch (leaving._tag) {
    case 'Asking':
    case 'Clearing':
    case 'Failed':
      return leaving.leave
    case 'LastSync':
    case 'LastSyncFailed':
    case 'None':
      return 'LogOut'
    case 'Deleting':
      return 'DeleteAccount'
  }
}

// The confirm of Log out or Delete account (with the key, `copied` given;
// with sync off, Delete account alone), while it runs, or why it failed
const leaveConfirmView = ({
  leaving,
  copied,
  dispatch,
  texts,
}: {
  leaving: Leaving
  copied: boolean | null
  dispatch: Dispatcher<SyncMsg>
  texts: SyncTexts
}) => {
  if (leaving._tag === 'None') {
    return null
  }
  const withKey = copied !== null
  const leave = leaveOf(leaving)
  const running = runningText(leaving)
  // A Log out whose last sync failed may still clear, losing what changed
  // here since the last sync
  const lastSyncFailed = leaving._tag === 'LastSyncFailed'
  return (
    <div
      role='alert'
      className='border-theme-danger flex flex-col items-center gap-2 rounded-md border p-3 text-center text-xs'
    >
      {leaving._tag === 'Clearing' && leave !== 'AccountGone' ? (
        <p>This device is being cleared.</p>
      ) : !withKey && leaving._tag === 'Failed' ? (
        // With no key the account is gone from the server already, or was
        // only here: only the clearing is left
        <p>This device could not be cleared.</p>
      ) : (
        leaveQuestion(leave, withKey, texts).map((text, index) => (
          <p key={index}>{text}</p>
        ))
      )}
      {withKey && leave === 'LogOut' && (
        <button
          type='button'
          onClick={() => dispatch({ _tag: 'CopyKey' })}
          className={BUTTON}
        >
          {copied ? (
            <IconCheck size='0.875rem' />
          ) : (
            <IconCopy size='0.875rem' />
          )}
          {copied ? 'Copied' : 'Copy the key'}
        </button>
      )}
      {leaving._tag === 'LastSyncFailed' && (
        <p className='text-theme-danger'>
          Not synced: {leaving.error}. Log out anyway, and what changed here
          since the last sync is lost.
        </p>
      )}
      {leaving._tag === 'Failed' && (
        <p className='text-theme-danger'>Not done: {leaving.error}.</p>
      )}
      <div className='flex flex-wrap justify-center gap-1.5'>
        <button
          type='button'
          onClick={() => dispatch({ _tag: 'LeaveCancelled' })}
          disabled={running !== null}
          className={BUTTON}
        >
          Cancel
        </button>
        <button
          type='button'
          onClick={() => dispatch({ _tag: 'LeaveConfirmed', anyway: false })}
          disabled={running !== null}
          className={clsx(BUTTON, 'text-theme-danger')}
        >
          {running ??
            (leaving._tag === 'Failed' || lastSyncFailed
              ? 'Try again'
              : leave === 'LogOut'
                ? 'Log out'
                : 'Delete account')}
        </button>
        {lastSyncFailed && (
          <button
            type='button'
            onClick={() => dispatch({ _tag: 'LeaveConfirmed', anyway: true })}
            className={clsx(BUTTON, 'text-theme-danger')}
          >
            Log out anyway
          </button>
        )}
      </div>
    </div>
  )
}

// The sync key, turned on: shown or hidden, copied, turned off, logged out
// of, or the account deleted
const keyOnView = ({
  model,
  dispatch,
  onSyncNow,
  texts,
}: SyncProps & { model: Extract<SyncModel, { _tag: 'KeyOn' }> }) => {
  const busy = isLeaving(model)
  return (
    <div className={CARD}>
      {cardTitleView(<IconKey size='1rem' />, 'Sync key')}
      <p className='text-theme-text-muted text-xs'>
        Sync is on with this key. Type it on another device to bring{' '}
        {texts.carried} there.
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
        Keep it somewhere safe, like your password manager: it is the only way
        to open your synced data, and nobody can recover it for you.
      </p>
      {statusView({ status: model.status, onSyncNow })}
      <div className='flex flex-wrap justify-center gap-2'>
        <button
          type='button'
          onClick={() => dispatch({ _tag: 'TurnOff' })}
          disabled={busy}
          title='This device stops syncing and keeps what it has, its profile set aside for an account created here later; the others go on'
          className={BUTTON}
        >
          Turn off on this device
        </button>
        <button
          type='button'
          onClick={() => dispatch({ _tag: 'LeaveAsked', leave: 'LogOut' })}
          disabled={busy}
          title='Clears this device; the account stays on the server for your other devices'
          className={BUTTON}
        >
          Log out
        </button>
        <button
          type='button'
          onClick={() =>
            dispatch({ _tag: 'LeaveAsked', leave: 'DeleteAccount' })
          }
          disabled={busy}
          title='Deletes the synced data from the server for every device, then clears this device'
          className={clsx(BUTTON, 'text-theme-danger')}
        >
          Delete account
        </button>
      </div>
      {leaveConfirmView({
        leaving: model.leaving,
        copied: model.copied,
        dispatch,
        texts,
      })}
    </div>
  )
}

// No sync account: create one, a new key and a profile, or join with the
// key of another device
const keyOffView = ({
  model,
  dispatch,
  texts,
}: SyncProps & { model: Extract<SyncModel, { _tag: 'Off' }> }) => {
  // Nothing else starts while this device is being cleared
  const busy = isLeaving(model)
  return (
    <div className={CARD}>
      {cardTitleView(<IconKey size='1rem' />, 'Sync key')}
      <p className='text-theme-text-muted text-xs'>
        Your account is a key of 6 words, made on this device, with no email or
        password, and a profile, a name and picture to tell your readers apart.{' '}
        {capitalized(texts.carried)} are encrypted with the key before they
        leave, so the sync server only keeps a sealed box it cannot open.
      </p>
      <button
        type='button'
        onClick={() => dispatch({ _tag: 'CreateAccount' })}
        disabled={busy}
        className={clsx(SOLID, 'self-center')}
      >
        Create sync account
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
          Or join with a key, the words of another device
        </label>
        <div className='flex gap-1.5'>
          <input
            id='join-key'
            disabled={busy}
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
          <button type='submit' disabled={busy} className={BUTTON}>
            Merge
          </button>
          <button
            type='button'
            onClick={() => dispatch({ _tag: 'ReplaceAsked' })}
            disabled={busy}
            className={BUTTON}
          >
            Replace
          </button>
        </div>
        <p className='text-theme-text-muted text-center text-xs'>
          {texts.joinHelp}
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
              {texts.replaceQuestion} What is only on this device is lost, and
              this cannot be undone. Nothing is cleared until the synced data
              arrives.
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
                onClick={() =>
                  dispatch({ _tag: 'JoinSubmitted', replace: true })
                }
                className={clsx(BUTTON, 'text-theme-danger')}
              >
                Replace this device
              </button>
            </div>
          </div>
        )}
      </form>
      {model.leaving._tag === 'None' ? (
        <button
          type='button'
          onClick={() =>
            dispatch({ _tag: 'LeaveAsked', leave: 'DeleteAccount' })
          }
          title='With sync off nothing is on the sync server: clears everything this app keeps here'
          className={clsx(BUTTON, 'text-theme-danger self-center')}
        >
          Delete account
        </button>
      ) : (
        leaveConfirmView({
          leaving: model.leaving,
          copied: null,
          dispatch,
          texts,
        })
      )}
    </div>
  )
}

// The sync key card: turned on, or off with a way to create an account or
// join one
export const syncKeyView = (props: SyncProps) =>
  props.model._tag === 'KeyOn'
    ? keyOnView({ ...props, model: props.model })
    : keyOffView({ ...props, model: props.model })
