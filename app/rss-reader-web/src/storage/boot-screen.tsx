/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { IconDownload, IconRefresh } from '@tabler/icons-react'

import { type SchemaCheck, storedAsJson } from './schema'

// What the page shows instead of the reader when the stored data cannot be
// used: saved by a newer release, or a migration that failed. Nothing is
// written meanwhile, so the stored data stays as it was

const BUTTON =
  'border-theme-line hover:bg-theme-hover flex items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-sm'

const downloadStored = () => {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([storedAsJson(localStorage)], { type: 'application/json' }),
  )
  link.download = 'rss-reader-settings.json'
  link.click()
  URL.revokeObjectURL(link.href)
}

const screenView = ({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) => (
  <main className='flex h-full items-center justify-center p-6'>
    <section className='flex w-[min(30rem,100%)] flex-col items-center gap-4 text-center'>
      <h1 className='text-lg font-semibold'>{title}</h1>
      {children}
    </section>
  </main>
)

export const bootScreenView = (
  check: Extract<SchemaCheck, { _tag: 'Newer' | 'Failed' }>,
) =>
  check._tag === 'Newer'
    ? screenView({
        title: 'This page is out of date',
        children: (
          <>
            <p className='text-theme-text-muted text-sm'>
              Your settings were saved by a newer version of the reader (format{' '}
              {check.stored}, this page reads format {check.expected}). Reload
              to get the newer version; nothing is changed meanwhile.
            </p>
            <button
              type='button'
              onClick={() => window.location.reload()}
              className={BUTTON}
            >
              <IconRefresh size='1rem' />
              Reload
            </button>
          </>
        ),
      })
    : screenView({
        title: 'Your settings could not be updated',
        children: (
          <>
            <p className='text-theme-text-muted text-sm'>
              This version of the reader stores its settings in a new format,
              and turning yours into it failed. Nothing was changed: download
              them to keep a copy, and report the problem with the file.
            </p>
            <p className='text-theme-danger text-xs'>{check.error}</p>
            <div className='flex gap-2'>
              <button type='button' onClick={downloadStored} className={BUTTON}>
                <IconDownload size='1rem' />
                Download my settings
              </button>
              <a
                href='https://github.com/rinn7e/reading-app/issues/new'
                target='_blank'
                rel='noreferrer'
                className={BUTTON}
              >
                Report the problem
              </a>
            </div>
          </>
        ),
      })
