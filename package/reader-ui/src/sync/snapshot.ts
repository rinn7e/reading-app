/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { isRight } from 'fp-ts/Either'
import { type Decoder } from 'io-ts'

// Reading the snapshot of a sync box, whatever the app: devices on
// different releases share one box, so a box says its format (`v`). A
// device reads an older one through the steps of its app, and stops
// syncing on a newer one rather than write its older format over it. Each
// app keeps its own codec, format and steps; never edit a step that has
// shipped (`doc/storage-migration.md` of the RSS reader)

// One step of the format of a snapshot, from `to - 1` to `to`, on the
// parsed JSON
export interface SnapshotStep {
  to: number
  migrate: (snapshot: Record<string, unknown>) => Record<string, unknown>
}

export type SnapshotRead<S> =
  | { _tag: 'Read'; snapshot: S }
  // Written by a newer release, which this one cannot read
  | { _tag: 'Newer'; version: number }
  | { _tag: 'Broken' }

// The format of a snapshot: its codec, the format this release writes, and
// every step to it, in order (the last goes to `version`)
export interface SnapshotFormat<S> {
  codec: Decoder<unknown, S>
  version: number
  steps: SnapshotStep[]
}

export const readSnapshotOf = <S>(
  format: SnapshotFormat<S>,
  text: string,
): SnapshotRead<S> => {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { _tag: 'Broken' }
  }
  return readSnapshotValue(format, raw)
}

// A snapshot already parsed from JSON (the one inside a backup file,
// `reader-ui/sync/backup`), read the same way
export const readSnapshotValue = <S>(
  format: SnapshotFormat<S>,
  raw: unknown,
): SnapshotRead<S> => {
  const target = format.steps[format.steps.length - 1]?.to ?? format.version
  if (typeof raw !== 'object' || raw === null || !('v' in raw)) {
    return { _tag: 'Broken' }
  }
  const version = (raw as { v: unknown }).v
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    return { _tag: 'Broken' }
  }
  if (version > target) {
    return { _tag: 'Newer', version }
  }
  try {
    const migrated = format.steps
      .filter((step) => step.to > version)
      .reduce(
        (snapshot, step) => ({ ...step.migrate(snapshot), v: step.to }),
        raw as Record<string, unknown>,
      )
    const decoded = format.codec.decode(migrated)
    return isRight(decoded)
      ? { _tag: 'Read', snapshot: decoded.right }
      : { _tag: 'Broken' }
  } catch {
    return { _tag: 'Broken' }
  }
}
