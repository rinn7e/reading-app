/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  NO_TOAST,
  TOAST_FADE_MS,
  TOAST_MAX_MS,
  TOAST_MS,
  type ToastModel,
  type ToastMsg,
  isDoneAbout,
  showToast,
  showToastCmd,
  toastClass,
  toastMsOf,
  toastRequests,
  toastUpdate,
} from '../src/toast/toast'

const run = (
  msgs: ToastMsg[],
  reducedMotion = false,
  from: ToastModel = NO_TOAST,
): ToastModel =>
  msgs.reduce(
    (model, msg) => toastUpdate(msg, model, { reducedMotion })[0],
    from,
  )

// The timer of the phase shown ends
const next = (model: ToastModel, reducedMotion = false): ToastModel =>
  run([{ _tag: 'Next', seq: model.seq }], reducedMotion, model)

const copied = showToast('Share link copied', 'Done', 'share:a')

describe('the toast', () => {
  it('fades in, stays, fades out and goes', () => {
    const entering = run([copied])
    expect(entering.toast?.phase).toBe('Entering')
    expect(entering.toast?.text).toBe('Share link copied')
    const shown = next(entering)
    expect(shown.toast?.phase).toBe('Shown')
    const leaving = next(shown)
    expect(leaving.toast?.phase).toBe('Leaving')
    expect(next(leaving).toast).toBeNull()
  })

  it('shows and goes at once, with no fade, when less motion is asked', () => {
    const shown = run([copied], true)
    expect(shown.toast?.phase).toBe('Shown')
    expect(next(shown, true).toast).toBeNull()
  })

  it('is replaced by a new one, which the timer of the old one leaves alone', () => {
    const first = next(run([copied]))
    const second = run(
      [showToast('Could not copy the link', 'Failed', 'share:a')],
      false,
      first,
    )
    expect(second.seq).toBe(first.seq + 1)
    expect(second.toast?.phase).toBe('Entering')
    expect(second.toast?.text).toBe('Could not copy the link')
    // The old toast stayed long enough to fade: its timer moves nothing
    expect(run([{ _tag: 'Next', seq: first.seq }], false, second)).toEqual(
      second,
    )
  })

  it('ignores a timer once no toast shows', () => {
    const gone = next(next(next(run([copied]))))
    expect(next(gone)).toEqual(gone)
  })

  it('says what it answers only while it says it was done', () => {
    const shown = run([copied])
    expect(isDoneAbout(shown, 'share:a')).toBe(true)
    expect(isDoneAbout(shown, 'share:b')).toBe(false)
    const failedCopy = run(
      [showToast('Could not copy the link', 'Failed', 'share:a')],
      false,
      shown,
    )
    expect(isDoneAbout(failedCopy, 'share:a')).toBe(false)
    expect(isDoneAbout(NO_TOAST, 'share:a')).toBe(false)
  })

  it('animates only while it enters and leaves', () => {
    expect(toastClass('Entering')).toBe('toast-entering')
    expect(toastClass('Shown')).toBe('')
    expect(toastClass('Leaving')).toBe('toast-leaving')
  })
})

describe('the time of each phase', () => {
  afterEach(() => vi.useRealTimers())

  // Whether the timer of a step sends its `Next` after `ms`, and not before
  const nextAfter = (
    msg: ToastMsg,
    model: ToastModel,
    reducedMotion: boolean,
    ms: number,
  ): boolean => {
    vi.useFakeTimers()
    const sent: ToastMsg[] = []
    toastUpdate(msg, model, { reducedMotion })[1].execute((each) =>
      sent.push(each),
    )
    vi.advanceTimersByTime(ms - 1)
    const early = sent.length
    vi.advanceTimersByTime(1)
    return early === 0 && sent.length === 1
  }

  it('fades in and out in a moment, and stays about 2 seconds', () => {
    expect(TOAST_MS).toBe(2000)
    const entering = run([copied])
    const shown = next(entering)
    expect(nextAfter(copied, NO_TOAST, false, TOAST_FADE_MS)).toBe(true)
    expect(
      nextAfter({ _tag: 'Next', seq: entering.seq }, entering, false, TOAST_MS),
    ).toBe(true)
    expect(
      nextAfter({ _tag: 'Next', seq: shown.seq }, shown, false, TOAST_FADE_MS),
    ).toBe(true)
  })

  it('stays longer for a long text, so it can be read, up to a limit', () => {
    expect(toastMsOf('Share link copied')).toBe(TOAST_MS)
    const long = `Could not copy the key (${'x'.repeat(120)})`
    expect(toastMsOf(long)).toBeGreaterThan(TOAST_MS)
    expect(toastMsOf('x'.repeat(1000))).toBe(TOAST_MAX_MS)
    const entering = run([showToast(long, 'Failed')])
    expect(
      nextAfter(
        { _tag: 'Next', seq: entering.seq },
        entering,
        false,
        toastMsOf(long),
      ),
    ).toBe(true)
  })

  it('stays about 2 seconds with no fade when less motion is asked', () => {
    expect(nextAfter(copied, NO_TOAST, true, TOAST_MS)).toBe(true)
  })
})

describe('the toast port', () => {
  // The toasts asked for through the port while `run` runs
  const asked = (run: () => void): ToastMsg[] => {
    const sent: ToastMsg[] = []
    const sub = toastRequests()
    sub.init((msg) => sent.push(msg))
    run()
    sub.release()
    return sent
  }

  it('brings a toast asked for by any component to the page', () => {
    expect(
      asked(() =>
        showToastCmd<never>('Link copied', 'Done', 'Link:a').execute(
          () => undefined,
        ),
      ),
    ).toEqual([showToast('Link copied', 'Done', 'Link:a')])
  })
})
