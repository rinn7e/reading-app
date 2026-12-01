/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { NullableEq } from '@rinn7e/tea-cup-prelude'
import { isRight } from 'fp-ts/Either'
import * as EqClass from 'fp-ts/Eq'
import * as S from 'fp-ts/string'
import * as t from 'io-ts'
import { type Cmd, Task } from 'tea-cup-fp'

// Which release of the Worker an app talks to (its `/version`), shown in
// the About section of the settings next to the release of the app, after
// the version line of Damn Center. Each app stamps its own release on its
// build and knows the address of the Worker it talks to

export interface DeployedVersion {
  version: string | null
  commit: string | null
}

export type WorkerVersion =
  | { _tag: 'Unknown' }
  | { _tag: 'Loading' }
  | { _tag: 'Known'; deployed: DeployedVersion }
  | { _tag: 'Unreachable' }

export const DeployedVersionEq: EqClass.Eq<DeployedVersion> =
  EqClass.struct<DeployedVersion>({
    version: NullableEq(S.Eq),
    commit: NullableEq(S.Eq),
  })

export const WorkerVersionEq: EqClass.Eq<WorkerVersion> = EqClass.fromEquals(
  (x, y) => {
    switch (x._tag) {
      case 'Unknown':
      case 'Loading':
      case 'Unreachable':
        return y._tag === x._tag
      case 'Known':
        return (
          y._tag === 'Known' && DeployedVersionEq.equals(x.deployed, y.deployed)
        )
    }
  },
)

const DeployedVersionCodec = t.type({
  version: t.union([t.string, t.null]),
  commit: t.union([t.string, t.null]),
})

// The Worker answers `/version` at the root of its address, whatever the
// path the app talks to (its proxy, its sync server):
// `https://reader-api.rinn7e.com/version`, or `/version` of the dev server
export const workerVersionUrl = (workerUrl: string, page: string): string =>
  new URL('/version', new URL(workerUrl, page)).href

export const fetchWorkerVersion = async (
  url: string,
): Promise<DeployedVersion> => {
  const response = await window.fetch(url, { credentials: 'omit' })
  if (!response.ok) {
    throw new Error(`The Worker answered ${response.status}`)
  }
  const decoded = DeployedVersionCodec.decode(await response.json())
  if (!isRight(decoded)) {
    throw new Error('The Worker answered something else than its version')
  }
  return decoded.right
}

// Whether to ask the Worker its release, when the settings open: asked
// again until it answers
export const isWorkerVersionDue = (worker: WorkerVersion): boolean =>
  worker._tag === 'Unknown' || worker._tag === 'Unreachable'

// Asks the Worker its release (`ask`), the answer or none as a step of the
// app
export const workerVersionCmd = <Msg>(
  ask: () => Promise<DeployedVersion>,
  loaded: (deployed: DeployedVersion | null) => Msg,
): Cmd<Msg> =>
  Task.attempt(Task.fromPromise(ask), (result) =>
    result.match<Msg>(
      (deployed) => loaded(deployed),
      () => loaded(null),
    ),
  )

// What the Worker answered, none when it could not be reached
export const workerVersionOf = (
  deployed: DeployedVersion | null,
): WorkerVersion =>
  deployed === null ? { _tag: 'Unreachable' } : { _tag: 'Known', deployed }

// `v0.1.0 (a1b2c3d)`, the commit when known
export const versionText = (version: string | null, commit: string | null) =>
  version === null
    ? 'version unknown'
    : commit === null
      ? `v${version}`
      : `v${version} (${commit})`

export const workerVersionText = (worker: WorkerVersion): string => {
  switch (worker._tag) {
    case 'Unknown':
    case 'Loading':
      return 'Checking…'
    case 'Known':
      return versionText(worker.deployed.version, worker.deployed.commit)
    case 'Unreachable':
      return 'Cannot be reached'
  }
}
