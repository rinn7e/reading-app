# Storage Migration

The reader keeps everything on the device, so a change to the shape of what it stores must bring the data of every user along, or they lose their settings and feeds. This page says how, after the storage migration of Damn Center, adapted to a web page: no popup to confirm in, tabs that stay open across a deploy, and data on the Worker shared by devices on different releases.

## What Is Stored

| Where                  | What                                                                                                                                                                          | Versioned by                                                        |
| :--------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------ |
| localStorage           | `rss-reader:layout:v1`, `rss-reader:reading:v1`, `rss-reader:theme:v1`, `rss-reader:sync:v1`, `rss-reader:profile:v1`, `rss-reader:folders:v1`, `rss-reader:settings-sync:v1` | `rss-reader:schema` (`src/storage/schema.ts`)                       |
| IndexedDB `rss-reader` | The stores `feeds`, `articles`, `readMarks`, `feedRemovals`, `folders` and `folderRemovals`                                                                                   | The data format too: the database opens at it (`src/storage/db.ts`) |
| The Worker (D1)        | The snapshot of each sync key: feeds followed and removed, read marks, the profile, the folders and the folder of each feed, the settings of the account and of each device   | `v` of the snapshot (`src/sync/snapshot.ts`)                        |

So there are two numbers, both shown in the About section of the Profile tab as `f<number>`:

- The app data format (`CURRENT_SCHEMA_VERSION`, now `f8`): everything kept in the browser of each device, localStorage and IndexedDB together, since both follow the same rules (migrated on boot, old tabs asked to reload).
- The Worker data format (`SNAPSHOT_VERSION`, now `f5`): the snapshot the Worker keeps for a sync key, shared by all its devices. A device never stores it: it downloads it, merges it into its own data and uploads the result. It stays apart so a change of the local data alone never makes older devices stop syncing.

The `:v1` of the localStorage keys is part of the name only: their format is the app data format.

## localStorage

- `CURRENT_SCHEMA_VERSION` is the format this build reads and writes, stored under `rss-reader:schema`. It is a counter of the stored format, not a release number: it changes only when the stored data changes shape. Data without it (kept before it existed) counts as version 1.
- On boot, before anything reads the stored data, `prepareStorage` (called first in `src/root.tsx`) compares the stored version with the one of this build:
  - Nothing stored yet (a first visit): the current version is written.
  - The same version: nothing to do.
  - Older: every step of `MIGRATION_STEPS` after the stored version runs, in order and in memory, then the result is written once: the values the steps changed, the keys they dropped removed, and the new version last. There is no prompt to confirm: a page has no popup to show one in, and the migration writes nothing until every step has run.
  - Newer (saved by a newer release, in an older tab or an older cached page): the page shows "This page is out of date" with a Reload button instead of the reader, and reads and writes nothing (`src/storage/boot-screen.tsx`).
  - A step threw, or the version cannot be read: the page shows "Your settings could not be updated", with the error, a button to download the stored settings (nothing was written, so they are the old ones) and a link to report the problem.
- Every save goes through `writeStored` or `removeStored`, which write only while the stored version is the one of this build. Every page writes the version on boot, so none stored means another tab cleared this device (Log out, Delete account). A save from a page whose format is no longer the stored one, or is gone, throws `OutdatedPageError` instead of writing the old format over migrated data or the cleared data back. Any new code that writes to localStorage must go through them.
- Decoders read every older shape. A decoder that meets a value it cannot read falls back to the default, so a field added later is optional in its codec with a default for data that lacks it (`changedAt` of the profile is an example: `t.partial`, read as `0` when missing). A field left out later is simply ignored by the codec (`introduced` of a profile kept before format 6).

### A Tab Left Open

A tab open from before a deploy runs the old code against data the new code may have migrated. When a newer release writes a new `rss-reader:schema` in another tab, the old tab gets a `storage` event and shows "This page is out of date" over the reader, with a Reload button (`PageOutdated` in `src/subscription.ts`). Its saves already fail by then (`writeStored`), so nothing it does meanwhile reaches storage.

Two tabs of the same release follow each other the same way: when one stores the theme, the reading settings, the layout or the settings of the sync account, the other gets a `storage` event and takes the stored value as a step that writes nothing back (`storageMsg` in `src/subscription.ts`, `followedSetting` of `reader-ui/storage/follow`, the `Followed` step of each component), so it never saves an older copy over the newer one.

## IndexedDB

IndexedDB has versions of its own, and an upgrade runs in one transaction. The database opens at the app data format (`openDB` in `src/storage/db.ts` with `CURRENT_SCHEMA_VERSION`), and its `upgrade` callback has one block per format that changed the database (`if (oldVersion < N)`), run in order, so a database that missed several releases goes through every block. A format that changed only localStorage has no block, and a change of the database only still bumps the data format, with a step that changes nothing in localStorage (format 2 is one). The same rules as the steps hold: never edit a block that has shipped, add a new format instead.

- When a newer release opens the database at a newer version while an old tab has it open, the old tab gets `blocking`: it closes the database, so the upgrade can run, and shows "This page is out of date" (`PAGE_OUTDATED_EVENT`).
- A record that does not decode is skipped instead of breaking the page (`decodeAll`), so a change of a record shape needs an upgrade block that rewrites the records, or a decoder that reads both shapes.

## The Worker Data

Devices on different releases share the snapshot the Worker keeps, so it carries its format, `v` (`SNAPSHOT_VERSION`):

- `readSnapshot` reads `v` first. An older box goes through every step of `SNAPSHOT_STEPS` after it, then is decoded. A newer box is refused ("comes from a newer version of the app: reload the page to update it"), and since nothing is pushed after a failed pull, an older device never writes its older format over a newer box.
- A device pushes the format of its build, so once a device on a newer release has synced, the older devices of the key stop syncing until they are reloaded. This is on purpose: syncing on would lose what the older format cannot hold.
- To change the format: bump `SNAPSHOT_VERSION` and `v` of `SnapshotCodec`, add a step `{ to: <new version>, migrate }` at the end of `SNAPSHOT_STEPS`, and test it with a snapshot of the format before, written by the release before (`test/fixture/sync-snapshot-format-<n>.json`).

| Worker data format | What changed                                                                                                                                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1                  | The first format: feeds followed and removed, read marks.                                                                                                                                                                                                                |
| 2                  | The profile (name, picture, when chosen); a box of format 1 reads with none, until a device of format 2 syncs.                                                                                                                                                           |
| 3                  | The folders (name, when named, when removed) and the folder of each feed (when placed); a box of format 2 reads with no folders, each feed in none.                                                                                                                      |
| 4                  | The settings of the account (each with when it changed) and of each device (its name, its layout, the settings it keeps for itself); a box of format 3 reads with none.                                                                                                  |
| 5                  | The reading settings of each kind of device, phones and computers (`kinds`), and the kind of each device; the one value of each reading setting of a box of format 4 goes to both kinds, with its time, and its devices, of no kind, are dropped until each syncs again. |

## Adding a App Data Format

1. Bump `CURRENT_SCHEMA_VERSION` and add a step `{ to: <new version>, migrate }` at the end of `MIGRATION_STEPS`. `migrate` gets every stored value (parsed JSON, by key) in the format before and returns them all in the new one; a key it leaves out is removed. It is pure: no storage calls. A test checks that the steps go up one by one to `CURRENT_SCHEMA_VERSION`.
2. Teach the decoders the new shape, still reading the older ones (see above). For a change of the database, add its block `if (oldVersion < <new version>)` to `upgrade` in `src/storage/db.ts`.
3. Add what the release before stored to `test/fixture/` (`storage-format-<version>.json`), with tests in `test/storage-schema.test.ts` that it loads, migrates and decodes with the current code, and add a row to the table below.
4. Run the manual check below.

### Versions

| App data format | Written by       | What changed                                                                                                                                                                                                                                                                                                     |
| --------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1               | The first format | The first format (the database was at its own version 2).                                                                                                                                                                                                                                                        |
| 2               | v0.1.0           | The database joins the app data format, which takes its version, 2; nothing changes in localStorage or in the database.                                                                                                                                                                                          |
| 3               | v0.1.0 and later | The text size of the reader in pixels (`16`), not a multiple of its 16 pixel base (`1`).                                                                                                                                                                                                                         |
| 4               | v0.1.0 and later | The folders of feeds: the stores `folders` and `folderRemovals` (its `upgrade` block); nothing changes in localStorage. The folders closed in the Feeds panel are a new key, `rss-reader:folders:v1`, read as all open when missing.                                                                             |
| 5               | v0.1.0 and later | The fonts of the reader by name (`sans`, `iowan`, `palatino`): the serif kept before (`font` `serif` in `rss-reader:reading:v1`) becomes `iowan`, the same face.                                                                                                                                                 |
| 6               | v0.1.0 and later | The profile belongs to the sync account: a profile kept with no sync key (`rss-reader:profile:v1` with no `rss-reader:sync:v1`), or with a key joined whose first sync never went well (`joining`), moves to `rss-reader:profile-aside:v1`, shown nowhere, and becomes the profile of the account created later. |
| 7               | v0.1.0 and later | The settings of the sync account (`rss-reader:settings-sync:v1`, read as none when missing); nothing kept before changes, but a tab of the release before is asked to reload, so its settings, changed with no stamp, never go back over the ones the account knows.                                             |
| 8               | v0.1.0 and later | The kind of this device, phone or computer (`kind` of the device of `rss-reader:settings-sync:v1`), asked of the browser by its step (`deviceKind`), as a new device does; the devices of the last sync are forgotten, as they had no kind, until the next sync.                                                 |

## Rules

1. Never edit a migration step, an upgrade block or a snapshot step that has shipped: users may already have run it, and they will not run it again. To change the result, add a new version that starts from what the shipped one wrote.
2. Each step goes from version N to N+1 and runs in order, so data that missed several releases goes through every step. The localStorage steps run in memory and the result is written once, so a failed migration writes nothing.
3. No backup is kept in storage: a successful migration means the data is converted, and a failed one changes nothing and offers the old settings as a download. The feeds themselves can be exported as OPML at any time.
4. Data of a newer version than the code knows is never written: the boot screen asks to reload, the saves throw, and the sync refuses the box. Releases that change a format are not rolled back.
5. Each change of the localStorage format adds a real copy of what the release before stored to `test/fixture/`, made with that release itself (set some settings, then copy the `rss-reader:` keys of localStorage), never written by hand. Keep the copies of older releases and their tests: they check that data that missed several releases still goes through every step. The folder is excluded from Prettier, so the files stay exactly as the reader wrote them. The sync keys in `storage-format-1.json`, `storage-format-3.json` and `storage-format-4.json` were made on a dev server (its sync store in memory) and sync nothing; `storage-format-5.json` holds a profile chosen on a device with no sync key. `storage-format-7.json` and `sync-snapshot-format-4.json` were written by the code of the release before (its save functions and steps of the settings, run in a test), with made-up ids and times.

## Manual Check for a Migration

- [ ] Open the release before (built from its commit), change some settings, follow a feed and turn on sync.
- [ ] Keep that tab open, and open the new build in another tab of the same origin: the new tab migrates, and the old tab shows "This page is out of date" at once.
- [ ] In the new tab, check that every setting, feed and the sync key are still there, and that a sync works.
- [ ] Reload the old tab: it is the new build now, with everything still there.
