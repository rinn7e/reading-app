/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { IconBrandGoogleDrive } from '@tabler/icons-react'
import {
  CARD,
  type SyncTexts,
  cardTitleView,
  syncKeyView,
} from 'reader-ui/sync/view'
import { type Dispatcher } from 'tea-cup-fp'

import { type SyncModel, type SyncMsg } from './sync'

// The Sync section of the RSS reader: the shared sync key card
// (`reader-ui/sync/view`) in the words of this app, and Google Drive

const TEXTS: SyncTexts = {
  carried:
    'your name and picture, your feeds and what you have read, and your settings',
  joinHelp:
    'Merge combines the feeds of this device with the synced ones, on all your devices. Replace drops the ones of this device and takes only the synced ones.',
  replaceQuestion:
    'Replace the feeds, articles and read marks of this device with the synced ones?',
  cleared:
    'your feeds, folders and articles, what you have read, your name and picture, the theme, the layout and the reading settings',
}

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
}: {
  model: SyncModel
  dispatch: Dispatcher<SyncMsg>
  onSyncNow: () => void
}) => (
  <div className='flex flex-col gap-3'>
    {syncKeyView({ model, dispatch, onSyncNow, texts: TEXTS })}
    {driveView()}
  </div>
)
