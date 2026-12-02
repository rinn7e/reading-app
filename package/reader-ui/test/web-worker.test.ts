/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import {
  BodyCut,
  type BodyProgress,
  pourBody,
  refusalOf,
  routeUrl,
} from '../src/web/worker'

const answerOf = (pieces: Uint8Array[]) =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const piece of pieces) {
          controller.enqueue(piece)
        }
        controller.close()
      },
    }),
  )

const pour = async (
  pieces: Uint8Array[],
  expected: number | null,
  max = 1000,
  hint: number | null = null,
) => {
  const got: number[] = []
  const progress: BodyProgress[] = []
  const received = await pourBody(answerOf(pieces), {
    expected,
    hint,
    max,
    tooBig: 'Too big',
    sink: (bytes) => {
      got.push(bytes.byteLength)
      return Promise.resolve()
    },
    onProgress: (step) => progress.push(step),
  })
  return { received, got, progress }
}

describe('the routes of the Worker', () => {
  it('names a route of the Worker, or of the dev server', () => {
    expect(
      routeUrl('https://reader-api.rinn7e.com/', 'book', {
        url: 'https://a.org/b c.epub',
      }),
    ).toBe(
      'https://reader-api.rinn7e.com/book?url=https%3A%2F%2Fa.org%2Fb+c.epub',
    )
    expect(routeUrl('', 'book', { url: 'x' })).toBe('/book?url=x')
  })

  it('hands a body on piece by piece, telling its progress', async () => {
    const { received, got, progress } = await pour(
      [new Uint8Array(100), new Uint8Array(50)],
      150,
    )
    expect(received).toBe(150)
    expect(got).toEqual([100, 50])
    expect(progress[0]).toEqual({ received: 0, total: 150 })
    expect(progress.at(-1)).toEqual({ received: 150, total: 150 })
  })

  it('tells the size once read when it was not told', async () => {
    const { progress } = await pour([new Uint8Array(10)], null)
    expect(progress.at(-1)).toEqual({ received: 10, total: 10 })
  })

  it('counts to a size known from before, which the body need not have', async () => {
    const { received, progress } = await pour(
      [new Uint8Array(10)],
      null,
      1000,
      50,
    )
    expect(received).toBe(10)
    expect(progress[0]).toEqual({ received: 0, total: 50 })
    expect(progress.at(-1)).toEqual({ received: 10, total: 10 })
  })

  it('tells a body that breaks off from an error of its sink', async () => {
    const broken = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(5))
          controller.error(new TypeError('network error'))
        },
      }),
    )
    const options = {
      expected: null,
      hint: null,
      max: 1000,
      tooBig: 'Too big',
      onProgress: () => undefined,
    }
    await expect(
      pourBody(broken, { ...options, sink: () => Promise.resolve() }),
    ).rejects.toBeInstanceOf(BodyCut)
    const full = new DOMException(
      'The quota was exceeded',
      'QuotaExceededError',
    )
    await expect(
      pourBody(answerOf([new Uint8Array(5)]), {
        ...options,
        sink: () => Promise.reject(full),
      }),
    ).rejects.toBe(full)
  })

  it('refuses a body past its limit, and one cut short', async () => {
    await expect(
      pour([new Uint8Array(800), new Uint8Array(800)], null),
    ).rejects.toThrow('Too big')
    await expect(pour([new Uint8Array(10)], 20)).rejects.toThrow(
      'stopped before the end',
    )
  })

  it('reads why the Worker refused', async () => {
    expect(
      await refusalOf(new Response('Only https addresses', { status: 400 })),
    ).toBe('Only https addresses')
    expect(await refusalOf(new Response('', { status: 502 }))).toBe(
      'The server answered 502',
    )
  })
})
