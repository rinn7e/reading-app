/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// The tools an iOS build needs besides Xcode and the iOS targets of Rust.
//
// Xcode 27 builds the Swift package of Tauri so that its `@_cdecl` entry
// points (`register_plugin`, `run_plugin_command`, ...) come out as local
// symbols, and the Rust side then fails to link for an iPhone ("Undefined
// symbols for architecture arm64"). The `swift-rs` crate makes them global
// again with the `llvm-objcopy` of the `llvm-tools` component of rustup, and
// without it only warns, in a warning Cargo hides: so the scripts of the
// iPhone app stop first, with the command that adds it

export const LLVM_TOOLS_HINT = 'rustup component add llvm-tools'

// Where `swift-rs` looks for `llvm-objcopy`: the Rust of this computer, for
// the host its build scripts run on (`aarch64-apple-darwin`)
export const llvmObjcopyPath = (sysroot: string, host: string): string =>
  join(sysroot, 'lib', 'rustlib', host, 'bin', 'llvm-objcopy')

// Why an iOS build would fail to link, or null when nothing is missing
export const missingIosTools = (
  sysroot: string,
  host: string,
  exists: (path: string) => boolean,
): string | null =>
  exists(llvmObjcopyPath(sysroot, host))
    ? null
    : `The iPhone app needs llvm-objcopy, which this Rust does not have: run \`${LLVM_TOOLS_HINT}\` once, then build again`

// The host of the Rust of this computer, as `rustc -vV` names it
export const rustHostOf = (versionInfo: string): string =>
  /^host: (\S+)$/m.exec(versionInfo)?.[1] ?? ''

// Why a tool is missing, or null
const missingTools = (): string | null => {
  const rustc = (args: string[]) =>
    execFileSync('rustc', args, { encoding: 'utf8' })
  return missingIosTools(
    rustc(['--print', 'sysroot']).trim(),
    rustHostOf(rustc(['-vV'])),
    existsSync,
  )
}

// The Xcode project, committed: Tauri writes the development team of the
// build (`APPLE_DEVELOPMENT_TEAM`) and the app id into it on every iOS run,
// and the team must never be committed
export const XCODE_PROJECT =
  'src-tauri/gen/apple/ebook-reader.xcodeproj/project.pbxproj'

// The values of Google Drive an iOS build takes (`GOOGLE_ENV` of
// `src-tauri/build.rs`, to keep in step with this list). Tauri runs Cargo
// from Xcode with only the variables named `TAURI_...` of its own
// environment, so each is given there as `TAURI_<name>` too, and
// `build.rs` sets it back under its own name
export const GOOGLE_ENV = [
  'EBOOK_READER_GOOGLE_CLIENT_ID',
  'EBOOK_READER_GOOGLE_CLIENT_SECRET',
  'EBOOK_READER_GOOGLE_API_KEY',
  'EBOOK_READER_GOOGLE_APP_ID',
  'EBOOK_READER_GOOGLE_URL',
] as const

// The environment of `tauri` for an iOS run: the one given, with each value
// of Google Drive also under its `TAURI_` name
export const iosEnvOf = (
  env: Record<string, string | undefined>,
): Record<string, string | undefined> => ({
  ...env,
  ...Object.fromEntries(
    GOOGLE_ENV.flatMap((name) => {
      const value = env[name]
      return value === undefined || value === ''
        ? []
        : [[`TAURI_${name}`, value]]
    }),
  ),
})

// What `runIos` does outside itself, so a test can stand in for it
export interface IosRun {
  missingTools: () => string | null
  // The changes of the project, staged or not, as `git diff` shows them
  projectChanges: () => string
  restoreProject: () => void
  // Runs `tauri` with these arguments, and answers its exit status
  tauri: (args: string[]) => number
  fail: (message: string) => void
}

// Runs `tauri` for iOS once the tools are there, and puts the Xcode project
// back when it ends, so the team never stays in it. A project with changes
// of its own could not be put back without losing them, so the run refuses
// then; changes that hold a team are a run that was cut short, to put back
export const runIosWith = (run: IosRun, args: string[]): number => {
  const missing = run.missingTools()
  if (missing !== null) {
    run.fail(missing)
    return 1
  }
  const changes = run.projectChanges()
  if (changes !== '') {
    run.fail(
      changes.includes('DEVELOPMENT_TEAM')
        ? `${XCODE_PROJECT} still holds the team of an iOS run that was cut short: run \`git checkout -- ${XCODE_PROJECT}\`, then again`
        : `${XCODE_PROJECT} has changes: an iOS run writes the team into it and puts it back after, so commit them or set them aside first`,
    )
    return 1
  }
  try {
    return run.tauri(args)
  } finally {
    run.restoreProject()
  }
}

const git = (args: string[]) => execFileSync('git', args, { encoding: 'utf8' })

export const runIos = (args: string[]): never => {
  // Ctrl-C, a closed terminal or a kill stop Tauri, which gets them too,
  // and the project is put back before this process ends
  for (const signal of ['SIGINT', 'SIGHUP', 'SIGTERM'] as const) {
    process.on(signal, () => undefined)
  }
  process.exit(
    runIosWith(
      {
        missingTools,
        projectChanges: () => git(['diff', 'HEAD', '--', XCODE_PROJECT]),
        restoreProject: () => {
          git(['checkout', 'HEAD', '--', XCODE_PROJECT])
        },
        tauri: (tauriArgs) => {
          const result = spawnSync('tauri', tauriArgs, {
            stdio: 'inherit',
            env: iosEnvOf(process.env),
          })
          if (result.error !== undefined) {
            console.error(result.error.message)
          }
          return result.status ?? 1
        },
        fail: (message) => console.error(message),
      },
      args,
    ),
  )
}

// `node script/ios-tools.ts build [args]` is `ios:build`: an `.ipa` signed
// for the team of the environment, for the iPhones of that team
const isMain =
  process.argv[1] !== undefined &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
if (isMain) {
  const [command, ...rest] = process.argv.slice(2)
  if (command !== 'build') {
    console.error('Usage: node script/ios-tools.ts build [tauri arguments]')
    process.exit(1)
  }
  runIos(['ios', 'build', '--export-method', 'debugging', ...rest])
}
