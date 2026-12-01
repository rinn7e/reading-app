/**
 * @vitest-environment node
 */
/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import {
  type IosRun,
  LLVM_TOOLS_HINT,
  iosEnvOf,
  llvmObjcopyPath,
  missingIosTools,
  runIosWith,
  rustHostOf,
} from '../script/ios-tools'

describe('the tools of an iOS build', () => {
  const sysroot = '/rust/toolchains/stable-aarch64-apple-darwin'

  it('looks for llvm-objcopy where swift-rs does, for the host of Rust', () => {
    const host = rustHostOf(
      'rustc 1.95.0 (abc 2026-11-01)\nbinary: rustc\nhost: aarch64-apple-darwin\nrelease: 1.95.0\n',
    )
    expect(host).toBe('aarch64-apple-darwin')
    expect(llvmObjcopyPath(sysroot, host)).toBe(
      `${sysroot}/lib/rustlib/aarch64-apple-darwin/bin/llvm-objcopy`,
    )
  })

  it('names the command that adds it when it is missing', () => {
    const host = 'aarch64-apple-darwin'
    expect(missingIosTools(sysroot, host, () => false)).toContain(
      LLVM_TOOLS_HINT,
    )
    expect(missingIosTools(sysroot, host, () => true)).toBeNull()
  })
})

describe('an iOS run', () => {
  // A run that records what it did, with the project changed or not
  const runWith = (
    changes: string,
    status: number | 'throws' = 0,
    missing: string | null = null,
  ) => {
    const done: string[] = []
    const run: IosRun = {
      missingTools: () => missing,
      projectChanges: () => changes,
      restoreProject: () => {
        done.push('restore')
      },
      tauri: (args) => {
        done.push(`tauri ${args.join(' ')}`)
        if (status === 'throws') {
          throw new Error('stopped')
        }
        return status
      },
      fail: (message) => {
        done.push(`fail ${message}`)
      },
    }
    return { run, done }
  }

  it('puts the project back after Tauri, whatever its end', () => {
    const ok = runWith('')
    expect(runIosWith(ok.run, ['ios', 'build'])).toBe(0)
    expect(ok.done).toEqual(['tauri ios build', 'restore'])

    const failed = runWith('', 65)
    expect(runIosWith(failed.run, ['ios', 'build'])).toBe(65)
    expect(failed.done).toEqual(['tauri ios build', 'restore'])

    const thrown = runWith('', 'throws')
    expect(() => runIosWith(thrown.run, ['ios', 'dev'])).toThrow('stopped')
    expect(thrown.done).toEqual(['tauri ios dev', 'restore'])
  })

  it('refuses a project with changes, and names the way back from a cut run', () => {
    const own = runWith('+ SOMETHING = else;')
    expect(runIosWith(own.run, ['ios', 'build'])).toBe(1)
    expect(own.done).toHaveLength(1)
    expect(own.done[0]).toContain('commit them or set them aside')

    const cut = runWith('+ DEVELOPMENT_TEAM = ABCDE12345;')
    expect(runIosWith(cut.run, ['ios', 'build'])).toBe(1)
    expect(cut.done[0]).toContain('git checkout --')
    expect(cut.done.some((step) => step.startsWith('tauri'))).toBe(false)
  })

  it('stops before Tauri when a tool is missing', () => {
    const missing = runWith('', 0, `run \`${LLVM_TOOLS_HINT}\``)
    expect(runIosWith(missing.run, ['ios', 'build'])).toBe(1)
    expect(missing.done).toEqual([`fail run \`${LLVM_TOOLS_HINT}\``])
  })
})

describe('the environment of an iOS run', () => {
  it('gives the values of Google Drive under a name Tauri passes to Cargo', () => {
    const env = iosEnvOf({
      PATH: '/bin',
      EBOOK_READER_GOOGLE_CLIENT_ID: 'id',
      EBOOK_READER_GOOGLE_CLIENT_SECRET: 'secret',
      EBOOK_READER_GOOGLE_URL: '',
    })
    expect(env).toEqual({
      PATH: '/bin',
      EBOOK_READER_GOOGLE_CLIENT_ID: 'id',
      EBOOK_READER_GOOGLE_CLIENT_SECRET: 'secret',
      EBOOK_READER_GOOGLE_URL: '',
      TAURI_EBOOK_READER_GOOGLE_CLIENT_ID: 'id',
      TAURI_EBOOK_READER_GOOGLE_CLIENT_SECRET: 'secret',
    })
  })

  it('adds nothing in a build without Google Drive', () => {
    expect(iosEnvOf({ PATH: '/bin' })).toEqual({ PATH: '/bin' })
  })
})
