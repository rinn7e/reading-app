/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import type * as EqClass from 'fp-ts/Eq'
import { isValidElement } from 'react'
import { expect } from 'vitest'

// The checks of the `test/props-eq.test.ts` of each package: a memoized
// view redraws only when the `Eq` of its props says they differ, so an `Eq`
// that misses something the view reads leaves it stale on screen

// A copy with the same content: new objects and arrays throughout, and new
// functions (tea-cup builds a new `dispatch` on each render). A React
// element is kept as it is: one made once is compared as it is (`EqSame`)
const copyOf = (value: unknown): unknown =>
  typeof value === 'function'
    ? () => undefined
    : Array.isArray(value)
      ? value.map(copyOf)
      : value !== null && typeof value === 'object' && !isValidElement(value)
        ? Object.fromEntries(
            Object.entries(value).map(([key, field]) => [key, copyOf(field)]),
          )
        : value

// For every field but `dispatch`, the values it may change to. The tag of a
// variant of a union takes none (`_tag: []`): it cannot change within the
// variant, and `checkVariantsDiffer` tells the variants apart
export type Changes<P> = {
  readonly [K in Exclude<keyof P, 'dispatch'>]-?: ReadonlyArray<P[K]>
}

// A copy of `base` is the same, every field the view reads has a change in
// the table, and each change alone makes the props differ
export const checkPropsEq = <P extends object>(
  eq: EqClass.Eq<P>,
  base: P,
  changes: Changes<P>,
) => {
  expect(eq.equals(base, copyOf(base) as P)).toBe(true)
  expect(Object.keys(changes).sort()).toEqual(
    Object.keys(base)
      .filter((key) => key !== 'dispatch')
      .sort(),
  )
  Object.entries(changes).forEach(([key, values]) =>
    (values as unknown[]).forEach((value, index) => {
      const changed = { ...base, [key]: value }
      expect({ key, index, same: eq.equals(base, changed) }).toEqual({
        key,
        index,
        same: false,
      })
      expect({ key, index, same: eq.equals(changed, base) }).toEqual({
        key,
        index,
        same: false,
      })
    }),
  )
}

// One value of each variant of a union: no two are the same
export const checkVariantsDiffer = <A>(
  eq: EqClass.Eq<A>,
  variants: readonly A[],
) =>
  variants.forEach((x, i) =>
    variants.forEach((y, j) =>
      expect({ i, j, same: eq.equals(x, y) }).toEqual({ i, j, same: i === j }),
    ),
  )
