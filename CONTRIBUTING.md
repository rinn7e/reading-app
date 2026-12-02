# Contributing

## The repository

A pnpm workspace: apps that deploy on their own in `app/`, packages they share in `package/`. Each folder with a `package.json` is a package with its own scripts, and the root runs them all.

```
app/
  rss-reader-web/          the RSS reader, a web app (Vite, React, react-tea-cup)
  rss-reader-worker/       its feed proxy, book route and sync server, a Cloudflare Worker
  ebook-reader/            the ebook reader, a desktop and iPhone app (Tauri), and its web release
  reader-mode-extension/   the reader mode browser extension (planned, empty)
  landing-page/            the landing page of reader.rinn7e.com (static files)
package/                   shared packages
  reader-ui/               the reader UI the apps share
```

Code follows [`doc/code-convention.md`](doc/code-convention.md). [`AGENTS.md`](AGENTS.md) maps the code, for people and agents alike.

## Installing

The `@rinn7e/*` packages (`@rinn7e/tea-cup-prelude`, and `@rinn7e/tea-cup-drawer` of the ebook reader) come from GitHub Packages, not npm: the `.npmrc` at the root points the `@rinn7e` scope there. Its npm registry asks for a login even for a public package, so create a GitHub personal access token (classic) with the `read:packages` scope, export it as `INSTALL_GITHUB_PACKAGE_TOKEN` in your shell, and give it to npm in your own `~/.npmrc` (never in the repository):

```
//npm.pkg.github.com/:_authToken=${INSTALL_GITHUB_PACKAGE_TOKEN}
```

Then `pnpm install` from the root. CI logs in with the secret `INSTALL_GITHUB_PACKAGE_TOKEN` of the repository, or the `GITHUB_TOKEN` of the workflow when the package grants this repository read access.

## Before calling a change done

From the root (each runs in every package; CI runs them too, with `pnpm run build`):

```bash
pnpm run check
pnpm run lint
pnpm run format:check
pnpm test
```

The ebook reader has a Rust side too (`app/ebook-reader/src-tauri`), which needs [Rust](https://www.rust-lang.org/tools/install) (stable, through rustup) and, on macOS, the Xcode command line tools. From that folder (CI runs them on macOS):

```bash
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

The iPhone app compiles the same crate for iOS, which CI checks too (add the target once with `rustup target add aarch64-apple-ios`):

```bash
cargo clippy --target aarch64-apple-ios --all-targets -- -D warnings
```

## Picking up an issue

Planned work lives in [GitHub issues](https://github.com/rinn7e/reading-app/issues). The labels say what an issue is and what state it is in, and the same rules apply whether a person or an AI agent does the work. Each label starts with a number for its kind, so they always show in the same order: `1-` type, `2-` status, `3-` area.

| Label             | Meaning                                                     |
| ----------------- | ----------------------------------------------------------- |
| `1-...`           | Type: bug, enhancement or tech debt                         |
| `2-open`          | Fully specified with "Done when" criteria, ready to pick up |
| `2-investigation` | Feasibility unclear: research and write it up before coding |
| `2-block`         | Parked until the condition in the issue is met              |
| `2-in-progress`   | Someone is working on it (see the assignee)                 |
| `2-review`        | A pull request is open and waiting for review               |
| `2-duplicate`     | Same as another issue, closed with a link to it             |
| `3-...`           | Area: which parts of the project it touches                 |

An issue has exactly one type and one status label, and one or more areas.

To work on one:

1. Pick an open issue labelled `2-open` that has no assignee.
2. Assign yourself and switch the label to `2-in-progress` before you start, so nobody else picks it up.
3. Open a pull request that says `Closes #<number>` and meets every "Done when" item, and switch the label to `2-review` once it is ready for review and its checks pass.
