/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import * as EqClass from 'fp-ts/Eq'
import * as N from 'fp-ts/number'
import * as S from 'fp-ts/string'
import { Cmd, type Dispatcher, Port, type Sub, Task, Time } from 'tea-cup-fp'

// A short message at the bottom of the window that answers a press with no
// result on screen of its own (a link copied, or why it could not be). A
// child TEA component: its phases are model state, as the phases of the
// bars and of an overlay are, and the view only draws them (`toastClass`)

// Done says a press did what it says, Failed why it could not, and Info
// what a press found (no new book, a feed followed already)
export type ToastTone = 'Done' | 'Failed' | 'Info'

// `Entering` and `Leaving` fade and move; `Shown` stays still
export type ToastPhase = 'Entering' | 'Shown' | 'Leaving'

export interface Toast {
  text: string
  tone: ToastTone
  // What the toast answers, a key the app chooses (the share link of a
  // book), so the button pressed shows a check while it shows: the toast is
  // the one place that says the press is recent
  about: string | null
  phase: ToastPhase
}

export interface ToastModel {
  toast: Toast | null
  // The count of the last toast shown, so the timer of a toast replaced
  // since does not move the new one on, and the view starts its animation
  // again for a new toast
  seq: number
}

export const NO_TOAST: ToastModel = { toast: null, seq: 0 }

export type ToastMsg =
  | { _tag: 'Show'; text: string; tone: ToastTone; about: string | null }
  // The time of a phase of the toast `seq` is over
  | { _tag: 'Next'; seq: number }

// How long a toast stays, and its fade in and out, as long as the
// animations of `reader.css`
export const TOAST_MS = 2000
export const TOAST_FADE_MS = 200

// A longer toast (a failure with the error of the browser) stays long
// enough to be read: about a second for each 20 characters past the first
// 40, at most 8 seconds
export const TOAST_MAX_MS = 8000

export const toastMsOf = (text: string): number =>
  Math.min(TOAST_MAX_MS, TOAST_MS + Math.max(0, text.length - 40) * 50)

// What the toast update needs of the page: whether the system asks for less
// motion, which shows and takes the toast away at once
export interface ToastEnv {
  reducedMotion: boolean
}

const after = (ms: number, seq: number): Cmd<ToastMsg> =>
  Task.perform(Time.in(ms), (): ToastMsg => ({ _tag: 'Next', seq }))

export const toastUpdate = (
  msg: ToastMsg,
  model: ToastModel,
  { reducedMotion }: ToastEnv,
): [ToastModel, Cmd<ToastMsg>] => {
  switch (msg._tag) {
    case 'Show': {
      // A new toast replaces the one shown, whatever its phase
      const seq = model.seq + 1
      const phase: ToastPhase = reducedMotion ? 'Shown' : 'Entering'
      return [
        {
          toast: { text: msg.text, tone: msg.tone, about: msg.about, phase },
          seq,
        },
        after(reducedMotion ? toastMsOf(msg.text) : TOAST_FADE_MS, seq),
      ]
    }
    case 'Next': {
      if (msg.seq !== model.seq || model.toast === null) {
        return [model, Cmd.none()]
      }
      const toast = model.toast
      switch (toast.phase) {
        case 'Entering':
          return [
            { ...model, toast: { ...toast, phase: 'Shown' } },
            after(toastMsOf(toast.text), model.seq),
          ]
        case 'Shown':
          return reducedMotion
            ? [{ ...model, toast: null }, Cmd.none()]
            : [
                { ...model, toast: { ...toast, phase: 'Leaving' } },
                after(TOAST_FADE_MS, model.seq),
              ]
        case 'Leaving':
          return [{ ...model, toast: null }, Cmd.none()]
      }
    }
  }
}

// The message that shows a toast, for a parent to send through its wrapper
export const showToast = (
  text: string,
  tone: ToastTone,
  about: string | null = null,
): ToastMsg => ({ _tag: 'Show', text, tone, about })

// --- The toast port: a toast from any component

// A toast to show, from a component that does not hold the toast
export interface ToastRequest {
  text: string
  tone: ToastTone
  about: string | null
}

// A shortcut from any `update` straight to the page, which holds the toast
// and subscribes to the port (`toastRequests`): a shared component (the
// sync key) raises a toast with no message of its parent to carry it. One
// port for toasts alone, so the flow stays easy to follow; the page itself
// sends its toast message instead
const TOAST_PORT = new Port<ToastRequest>()

class ToastPortCmd<M> extends Cmd<M> {
  constructor(private readonly request: ToastRequest) {
    super()
  }

  execute(_dispatch: Dispatcher<M>): void {
    TOAST_PORT.send(this.request)
  }
}

// Shows a toast from the `update` of any component
export const showToastCmd = <M>(
  text: string,
  tone: ToastTone,
  about: string | null = null,
): Cmd<M> => new ToastPortCmd<M>({ text, tone, about })

// The toasts the components ask for, as messages of the toast of the page
export const toastRequests = (): Sub<ToastMsg> =>
  TOAST_PORT.subscribe((request): ToastMsg => ({ _tag: 'Show', ...request }))

// Whether the toast shown says that what `about` names was done, for the
// check of the button pressed
export const isDoneAbout = (model: ToastModel, about: string): boolean =>
  model.toast !== null &&
  model.toast.tone === 'Done' &&
  model.toast.about === about

export const ToastEq: EqClass.Eq<Toast> = EqClass.struct<Toast>({
  text: S.Eq,
  tone: S.Eq,
  about: NullableEq(S.Eq),
  phase: S.Eq,
})

export const ToastModelEq: EqClass.Eq<ToastModel> = EqClass.struct<ToastModel>({
  toast: NullableEq(ToastEq),
  seq: N.Eq,
})

// The classes of a phase: a fade with a small move up, `opacity` and
// `transform` only, none when the system asks for less motion (`reader.css`)
export const toastClass = (phase: ToastPhase): string => {
  switch (phase) {
    case 'Entering':
      return 'toast-entering'
    case 'Shown':
      return ''
    case 'Leaving':
      return 'toast-leaving'
  }
}
