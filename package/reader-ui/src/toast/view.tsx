/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { IconAlertCircle, IconCheck, IconInfoCircle } from '@tabler/icons-react'
import clsx from 'clsx'
import { memo } from 'react'

import {
  type ToastModel,
  ToastModelEq,
  type ToastTone,
  toastClass,
} from './toast'

export type ToastProps = ToastModel

const toneIcon = (tone: ToastTone) => {
  switch (tone) {
    case 'Done':
      return <IconCheck size='1rem' aria-hidden className='shrink-0' />
    case 'Failed':
      return <IconAlertCircle size='1rem' aria-hidden className='shrink-0' />
    case 'Info':
      return <IconInfoCircle size='1rem' aria-hidden className='shrink-0' />
  }
}

export const ToastPropsEq = ToastModelEq

// The live region is always there, so a screen reader hears each toast put
// in it; the toast takes no press, so it never stands in the way of the
// controls under it. It sits above the home indicator on a phone
const ToastView = ({ toast, seq }: ToastProps) => (
  <div
    role='status'
    aria-live='polite'
    aria-atomic='true'
    className='pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+1rem)] z-[70] flex justify-center px-4'
  >
    {toast !== null && (
      // Keyed by its count, so a toast that replaces another fades in again
      <div
        key={seq}
        className={clsx(
          'bg-theme-text-main text-theme-bg flex max-w-full items-center gap-2 rounded-lg px-4 py-2 text-sm shadow-sm',
          toastClass(toast.phase),
        )}
      >
        {toneIcon(toast.tone)}
        <span className='min-w-0'>{toast.text}</span>
      </div>
    )}
  </div>
)

export const ToastMemo = memo(ToastView, ToastPropsEq.equals)
