/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { IconDownload, IconUpload } from '@tabler/icons-react'
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import * as A from 'fp-ts/ReadonlyArray'
import * as B from 'fp-ts/boolean'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'

import { type DialogParts } from '../layout/view'
import { BUTTON } from './view'

// The backup of the settings of each app (`reader-ui/sync/backup`): what
// the file holds and leaves out, said before its buttons, and the dialog
// that asks how to import one, Merge or Replace as a join of a key

// What the file of an app holds and leaves out, matching what its export
// writes
export interface BackupTexts {
  includes: string[]
  leavesOut: string[]
  // A line under both lists
  note: string
}

const listView = (title: string, items: string[]) => (
  <div className='flex flex-col gap-1'>
    <p className='text-xs font-medium'>{title}</p>
    <ul className='text-theme-text-muted list-disc pl-4 text-xs'>
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  </div>
)

// How a file is picked: by the page (a file input, the open dialog of the
// browser or the document picker of a phone), or by the app
export type ImportWith =
  | { _tag: 'File'; onFile: (file: File) => void }
  | { _tag: 'App'; onImport: () => void }

export const backupView = ({
  texts,
  importWith,
  onExport,
}: {
  texts: BackupTexts
  importWith: ImportWith
  onExport: () => void
}) => (
  <div className='flex flex-col gap-2'>
    <p className='text-theme-text-muted text-xs'>
      A backup is one file with what this app keeps on this device, to keep it
      safe or to move it to another device, with or without a sync account.
    </p>
    <div className='grid gap-3 sm:grid-cols-2'>
      {listView('In the file', texts.includes)}
      {listView('Not in the file', texts.leavesOut)}
    </div>
    <p className='text-theme-text-muted text-xs'>{texts.note}</p>
    <div className='flex flex-wrap gap-1.5'>
      {importWith._tag === 'File' ? (
        <label className={BUTTON}>
          <IconUpload size='0.875rem' />
          Import backup
          <input
            type='file'
            accept='.json,application/json'
            className='sr-only'
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file !== undefined) {
                importWith.onFile(file)
              }
            }}
          />
        </label>
      ) : (
        <button type='button' onClick={importWith.onImport} className={BUTTON}>
          <IconUpload size='0.875rem' />
          Import backup
        </button>
      )}
      <button type='button' onClick={onExport} className={BUTTON}>
        <IconDownload size='0.875rem' />
        Export backup
      </button>
    </div>
  </div>
)

// The dialog of a file read: when it was made, what it holds, whether a
// Replace is being confirmed, and whether a sync key takes the result to
// the other devices
export interface ImportShown {
  exportedAt: number
  summary: string[]
  confirm: boolean
  synced: boolean
}

export const ImportShownEq: EqClass.Eq<ImportShown> =
  EqClass.struct<ImportShown>({
    exportedAt: N.Eq,
    summary: A.getEq(S.Eq),
    confirm: B.Eq,
    synced: B.Eq,
  })

const dayText = (at: number): string =>
  new Date(at).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })

export const importBackupDialogParts = ({
  shown,
  onMerge,
  onReplaceAsked,
  onReplace,
  onClose,
}: {
  shown: ImportShown
  onMerge: () => void
  onReplaceAsked: () => void
  onReplace: () => void
  onClose: () => void
}): DialogParts => ({
  title: shown.confirm ? 'Replace this device?' : 'Import this backup?',
  description: `Made on ${dayText(shown.exportedAt)}: ${shown.summary.join(', ')}.`,
  onClose,
  children: (
    <div className='flex flex-col gap-2 text-xs'>
      {shown.confirm ? (
        <p role='alert' className='text-theme-danger'>
          The data of this app here (its reading and its settings) is cleared
          and only the file is kept; the sync key and a connected storage stay.
          What is only on this device is lost, and this cannot be undone.
        </p>
      ) : (
        <p className='text-theme-text-muted'>
          Merge keeps what is here and what is in the file, the later change
          winning. Replace clears this device first and keeps only the file.
        </p>
      )}
      {shown.synced && (
        <p className='text-theme-text-muted'>
          Your sync account then syncs as usual: what the file brings goes to
          your other devices, and after Replace this device merges with the
          account again.
        </p>
      )}
    </div>
  ),
  actions: shown.confirm ? (
    <>
      <button type='button' onClick={onClose} className={BUTTON}>
        Cancel
      </button>
      <button
        type='button'
        autoFocus
        data-autofocus=''
        onClick={onReplace}
        className={clsx(BUTTON, 'text-theme-danger')}
      >
        Replace this device
      </button>
    </>
  ) : (
    <>
      <button type='button' onClick={onClose} className={BUTTON}>
        Cancel
      </button>
      <button type='button' onClick={onReplaceAsked} className={BUTTON}>
        Replace
      </button>
      <button
        type='button'
        // The choice that loses nothing
        autoFocus
        data-autofocus=''
        onClick={onMerge}
        className={BUTTON}
      >
        Merge
      </button>
    </>
  ),
})
