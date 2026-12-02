/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// The client of the routes of the Worker of the reader
// (`app/rss-reader-worker`) a web release reads what a page may not read
// itself through (CORS): its address, and a body read piece by piece,
// within a limit, telling how far it is. The Worker is the dev server
// while developing, the address of the page then being its origin

// The headers of an answer of a route: a refusal that says the link no
// longer gives what it named (gone, not of the kind asked, a redirect to an
// address refused), and the size of a body when its server told it
export const DEAD_HEADER = 'X-Book-Dead'
export const SIZE_HEADER = 'X-Book-Size'

// The address of a route of the Worker: `worker` is its origin (none, the
// origin of the page: the dev server), `route` its path
export const routeUrl = (
  worker: string,
  route: string,
  params: Record<string, string>,
): string =>
  `${worker.replace(/\/$/, '')}/${route}?${new URLSearchParams(params).toString()}`

// How far a body read is: the bytes received, out of its size when known
export interface BodyProgress {
  received: number
  total: number | null
}

export interface PourOptions {
  // The size the server told: a body shorter than it was cut on the way
  expected: number | null
  // The size the progress counts to when the server told none (a size
  // known from before, which the body may no longer have)
  hint: number | null
  // At most this many bytes: more stops with `tooBig`
  max: number
  tooBig: string
  sink: (bytes: Uint8Array) => Promise<void>
  onProgress: (progress: BodyProgress) => void
}

// How many times at most the progress of one body is told, so a page
// that draws it does not redraw for every piece
const PROGRESS_STEPS = 100

// A body that stopped before its end: the line dropped, or the Worker cut
// it off. Apart from an error of the sink (the storage of the browser
// full), which says why itself
export class BodyCut extends Error {
  constructor() {
    super('The download stopped before the end')
  }
}

// Hands the body of an answer to `sink` piece by piece, refusing more than
// `max` bytes, and telling the progress at the start, at most
// `PROGRESS_STEPS` times on the way, and at the end. How many bytes came;
// a body that breaks off, or is shorter than the size its server told,
// rejects with `BodyCut`
export const pourBody = async (
  response: Response,
  { expected, hint, max, tooBig, sink, onProgress }: PourOptions,
): Promise<number> => {
  const total = expected ?? hint
  const reader = response.body?.getReader()
  let received = 0
  let toldAt = 0
  const step =
    total === null ? 1024 * 1024 : Math.max(1, total / PROGRESS_STEPS)
  onProgress({ received, total })
  if (reader !== undefined) {
    for (;;) {
      const { done, value } = await reader.read().catch(() => {
        throw new BodyCut()
      })
      if (done) {
        break
      }
      received += value.byteLength
      if (received > max) {
        await reader.cancel()
        throw new Error(tooBig)
      }
      await sink(value)
      if (received - toldAt >= step) {
        toldAt = received
        onProgress({ received, total })
      }
    }
  }
  if (expected !== null && received < expected) {
    throw new BodyCut()
  }
  onProgress({ received, total: received })
  return received
}

// The text of an answer that refused, in words (the Worker says why), or
// its status when it says nothing
export const refusalOf = async (response: Response): Promise<string> => {
  const text = (await response.text().catch(() => '')).trim()
  return text === '' ? `The server answered ${response.status}` : text
}
