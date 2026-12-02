/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { type Dispatcher } from 'tea-cup-fp'

import { type LibraryFile } from '../shared/api'
import { BUTTON } from './style'
import { type Model, type Msg } from './type'
import { fileNameOf, isDeadLinkError } from './web'

// The download of a book of Google Drive or of the web the first time it
// is opened (`download_book` of the app): how far it is, the bytes received
// out of its size when known, or why it stopped. A cancelled download
// leaves nothing to show

export type Download =
  | { _tag: 'Downloading'; received: number; total: number | null }
  | { _tag: 'Failed'; error: string }

export const DownloadEq: EqClass.Eq<Download> = EqClass.fromEquals((x, y) => {
  switch (x._tag) {
    case 'Downloading':
      return (
        y._tag === 'Downloading' &&
        x.received === y.received &&
        NullableEq(N.Eq).equals(x.total, y.total)
      )
    case 'Failed':
      return y._tag === 'Failed' && S.Eq.equals(x.error, y.error)
  }
})

// The download of the book being opened: its title, or its file name
// before it was read, and how far it is; shown in the Reader, and on a
// phone in the table of contents, the page that slides in for it
export interface ShownDownload {
  id: string
  title: string
  // Where it comes from: Google Drive, or the web
  from: 'drive' | 'web'
  download: Download
}

export const ShownDownloadEq: EqClass.Eq<ShownDownload> =
  EqClass.struct<ShownDownload>({
    id: S.Eq,
    title: S.Eq,
    from: S.Eq,
    download: DownloadEq,
  })

export const shownDownloadOf = (model: Model): ShownDownload | null => {
  if (model.opening._tag !== 'Opening') {
    return null
  }
  const id = model.opening.id
  const download = model.downloads[id]
  if (download === undefined) {
    return null
  }
  const file = model.library?.files.find((each) => each.id === id)
  // The book of a share link, not in the library before it is added
  const shared =
    model.sharing?._tag === 'Adding' && model.sharing.id === id
      ? model.sharing.url
      : null
  const fileName = file?.fileName ?? (shared === null ? '' : fileNameOf(shared))
  return {
    id,
    title:
      model.books.find((book) => book.id === id)?.title ??
      fileName.replace(/\.epub$/i, ''),
    from: file?.source === 'web' || shared !== null ? 'web' : 'drive',
    download,
  }
}

// A book of Drive or of the web larger than this asks first on a phone,
// with its size
export const BIG_BOOK_BYTES = 100 * 1000 * 1000

// Whether opening a book downloads it first: a book of Drive or of the web
// not read here
export const needsDownload = (file: LibraryFile | undefined): boolean =>
  file !== undefined && file.source !== 'local' && !file.cached

// Whether a book asks before it is downloaded: on a phone, a book of Drive
// or of the web over `BIG_BOOK_BYTES`, which takes long and much of the
// room of the phone
export const asksBeforeDownload = (
  file: LibraryFile | undefined,
  phone: boolean,
): boolean => phone && needsDownload(file) && (file?.size ?? 0) > BIG_BOOK_BYTES

// A size in MB, as a phone or a Mac counts them (1 MB is 1,000,000
// bytes), whole from 10 MB, with one decimal below
export const megabytes = (bytes: number): string => {
  const mb = bytes / 1_000_000
  return mb >= 10 ? `${Math.round(mb)}` : mb.toFixed(1)
}

// "123 of 329 MB", or "123 MB" while the size is not known
export const progressText = (received: number, total: number | null): string =>
  total === null
    ? `${megabytes(received)} MB`
    : `${megabytes(received)} of ${megabytes(total)} MB`

// The share of the book received, 0 to 1; none while the size is not known
export const progressShare = (
  received: number,
  total: number | null,
): number | null =>
  total === null || total <= 0 ? null : Math.min(1, received / total)

// A thin bar of how far a download is, named for a screen reader; a third
// of it, standing, while its size is not known. Under the title in the
// Reader, and along the bottom of the row of the book in the Books panel
export const progressBarView = ({
  label,
  share,
  className,
}: {
  label: string
  share: number | null
  className: string
}) => (
  <div
    role='progressbar'
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={share === null ? undefined : Math.round(share * 100)}
    className={clsx('bg-theme-line overflow-hidden rounded-full', className)}
  >
    <div
      className={clsx(
        'bg-theme-accent h-full rounded-full',
        share === null && 'w-1/3',
      )}
      style={share === null ? undefined : { width: `${share * 100}%` }}
    />
  </div>
)

// How a download is, with Cancel while it runs and Retry once it failed,
// under the title of the book: in the Reader, or on a phone in its table of
// contents. The row of the book in the Books panel tells it in its own line
export const downloadView = ({
  id,
  title,
  from,
  download,
  dispatch,
}: {
  id: string
  title: string
  from: ShownDownload['from']
  download: Download
  dispatch: Dispatcher<Msg>
}) => {
  const action =
    download._tag === 'Downloading' ? (
      <button
        type='button'
        aria-label={`Cancel the download of ${title}`}
        onClick={() => dispatch({ _tag: 'CancelDownload', id })}
        className={BUTTON}
      >
        Cancel
      </button>
    ) : (
      <button
        type='button'
        aria-label={`Retry the download of ${title}`}
        onClick={() => dispatch({ _tag: 'RetryDownload', id })}
        className={BUTTON}
      >
        Retry
      </button>
    )
  // A link that no longer gives the book says what that means for the
  // other devices too
  const status =
    download._tag === 'Downloading'
      ? progressText(download.received, download.total)
      : isDeadLinkError(download.error)
        ? `${download.error}: no device of your sync key can download it, unless the link works again. Its copy on a device that has one still reads.`
        : download.error
  return (
    <div
      role='group'
      aria-label={`Download of ${title}`}
      className='mx-auto flex w-full max-w-sm flex-col gap-2 px-4 py-10'
    >
      <p className='truncate text-center text-sm font-medium'>{title}</p>
      {download._tag === 'Downloading' &&
        progressBarView({
          label: 'Downloaded',
          share: progressShare(download.received, download.total),
          className: 'h-1 w-full',
        })}
      <div className='flex flex-col items-center gap-2'>
        <span
          // A failure is told at once; the progress, which changes about a
          // hundred times, is read from the bar when asked
          role={download._tag === 'Failed' ? 'alert' : undefined}
          className={clsx(
            'text-xs',
            download._tag === 'Failed'
              ? 'text-theme-danger'
              : 'text-theme-text-muted',
          )}
        >
          {download._tag === 'Downloading'
            ? `Downloading from ${from === 'web' ? 'the web' : 'Google Drive'}: ${status}`
            : status}
        </span>
        {action}
      </div>
    </div>
  )
}
