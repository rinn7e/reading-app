# Accounts without login: the sync key

The apps of this repository have accounts, but no login: no email, no password, no "Sign in with Google" or Apple. The account is a key of a few words that the user keeps, and everything synced between their devices is encrypted on the device with it, so the server stores data it cannot read. This document describes the model in general, so another app can reuse it, then how this repository builds it.

## The model

1. The account is a sync key. A device makes one when the user creates the account (random words, made on the device), and it is the only identity the app knows. Whoever holds the key holds the account: they read it, change it, add devices to it and delete it.
2. Nothing identifies the person. The server never sees the key, an email, a name or a device id. It holds one sealed box per key, at an address derived from the key, and nothing links two boxes or a box to a person.
3. Everything is encrypted before it leaves the device. The key is stretched into an encryption key on the device; the server only stores and returns opaque bytes.
4. A new device joins by typing the key. It derives the same address and encryption key, pulls the box, and merges it with what it has.
5. Losing the key loses the account. There is no recovery, by design: a server that could recover the key could read the data. The app says so where it shows the key, and asks the user to keep it in a password manager.
6. The profile belongs to the account. A name and a picture, to tell the readers of one person apart, exist only with an account: creating one makes them (at random, changed at will), joining one takes the ones in its box, and leaving it takes them away. A device with no account has no profile, and names itself after the app.
7. Storage is not identity. When an app needs to keep large files (books), it connects a storage provider (Google Drive, later others) only as a place to put files. The credential of that storage lives inside the encrypted box, so every device of the key uses the same storage without signing in again. The key stays the only account. The app may show which account of the provider holds the files (its email, read from the provider with the storage scopes it already has, never a scope of its own to read the profile), kept in the box next to the credential, so every device shows it; it is there only so the user knows which storage is connected, and the sync server never sees it.

## What the key gives

From the words of the key, the device derives three things with a slow key derivation function, so trying keys one after another costs a lot:

- the encryption key, which never leaves the device;
- a write token, the proof the server asks for before it changes or deletes the box;
- the address of the box on the server, a hash of the write token.

The server checks a write by hashing the token it is given and comparing the hash with the address. It keeps no secret: a database dump shows addresses and sealed boxes, and neither gives the token, the key or the data.

## The box

The box holds one document, the snapshot, with everything the account carries. It is sealed on the device:

1. the snapshot as JSON;
2. compressed (gzip);
3. encrypted with an authenticated cipher (AES-GCM) and a fresh random IV each time, which also detects a box changed on the way or sealed with another key;
4. the IV and the cipher text, as base64.

The server stores that text and a version number per address, nothing else.

## Merging, conflicts and versions

- Every change in the snapshot carries the time it was made, and two snapshots merge with no conflict: for each item, the later change wins, and a tie breaks the same way on every device, so all devices end with the same result whichever merges.
- A removal is kept as a record (with its time) for a while, so a device that still has the item learns it was removed instead of bringing it back. Old marks and removals are dropped after a set time, so the box does not grow for ever.
- Writes use optimistic concurrency: a device sends the new box with the version it last saw. If another device saved in between, the server refuses with the stored version; the device pulls, merges, and tries again. Nothing is overwritten unread.
- The snapshot has a format number of its own. A device upgrades an older box through migration steps in memory, and refuses a box of a newer format: it neither reads it nor pushes over it, and asks to be updated.

## Joining with data on both sides

A device that already has data and joins a key chooses:

- Merge: the data of both, sent to every device of the key.
- Replace: the device takes the data of the key and drops its own, cleared only once the box was read, in the same step as the synced data is written, so a failed pull loses nothing.

## Leaving a device

A device leaves the account in one of three ways, told apart in the sync key card, each but the first after a confirm:

- Turn off on this device: the device stops syncing and keeps what it has, the key words forgotten here. With no account it has no profile: the profile of the account is set aside, shown nowhere, and becomes the profile of an account created on this device later (during a join not synced yet, the device was never in the account, and the profile it took is dropped instead).
- Log out: the device syncs once more, so nothing changed here is lost, then it is cleared of everything the app keeps (its data, the profile, the settings, the key, the connection of storage kept here, with its copies of files) and starts again as new. The box stays on the server, and the other devices of the key go on syncing as before. The credential of storage is forgotten here, never revoked, as the other devices use it. The key words are forgotten here, so the confirm offers to copy them first: joining with them again later brings the account back. A last sync that fails clears nothing, unless the user logs out anyway and loses what changed here since the last sync.
- Delete account: the box is deleted from the server and its address kept as deleted, with no data, so the account cannot come back with the same key: the server refuses any new box there and answers a deleted address apart from one with no box yet, so every other device of the key is logged out at its next sync: cleared as Log out clears it (the files of the user and the credential of storage stay, nothing is revoked), then started again as new with a notice that the account was deleted on another device. A device that only joins the key of a deleted account is not cleared: it was never in that account, and the key is refused. Then this device is cleared the same way. With sync off there is no account, and Delete account only clears this device.

Nothing the user owns is deleted either way: their files stay, here and in the storage. Another open tab of the app learns that the device was cleared (its database deleted, its format gone), stops writing and syncing, and asks to be reloaded, so it never writes the account back.

## What the key carries

The key is the key of the whole account:

- the data of the app (feeds and read marks, books, places and chapters read, later highlights);
- the profile (a name and picture, made at random when the account is created, so several readers can be told apart);
- the settings every device shares (theme, scheme, font sizes, reading settings);
- the settings each device keeps for itself (layout, overrides), under a random id per device with a name the user gives, so a new or cleared device can take the settings of another;
- the credential of connected storage, when there is any.

## Settings of the account and of each device

The settings live on the device, where the app reads them, and the box carries a copy of them in two parts:

- The settings of the account, the same on every device: each setting on its own, with its value and when it last changed, so two devices that changed different settings both keep their change, and the later change wins for the same setting. A setting never changed since the settings synced goes with the time 0, so a box that has none takes it and any real change wins over it, and a device that only has the defaults sends nothing.
- The settings of each device, under a random id made on the device (never linked to the hardware, and cleared with everything else by Log out): its name, which the user can change, the layout of its panels, and the account settings it keeps for itself with its own values. Only that device writes its entry, so the later one wins.

A device that keeps a setting for itself (an override) shows its own value, and a change of that setting on another device does not reach it; switched back, it takes the value of the account again, which it kept for that moment (the default when no device ever changed it), so a value kept on one device never reaches the others. A new or cleared device can take the settings of a listed device ("Set up like"): its layout, and the settings it keeps for itself as overrides of its own, every other setting following the account. Several tabs or windows of one device follow each other: a setting one of them stores is taken by the others, which never save their older copy over it. A join with Replace sends no account settings and takes the ones of the key, a setting the key has none of going back to its default. A device sends each account setting as it knows it from the box, also a value its release cannot show (a theme of a newer release), so an older release never writes over the choice of a newer one.

## A backup file, with or without an account

A file is the offline way to what a box carries: a device with no account (or one that wants a copy of its own) exports it, and imports it on a new or cleared device.

- The file holds the snapshot of the box of the app, as the box would hold it, with no other device of the key, plus what a box leaves out because it stays on one device: the settings of this device (its name, the layout of its panels and the settings it keeps for itself), what each app keeps here alone (the library folders of the ebook reader and the scroll of the contents of each book), and in the snapshot the data the box leaves out for the same reason (the places of the books of those folders).
- It never holds the sync key, the credential of a connected storage, nor a file of the user (a book): a lost file opens neither the account nor the storage.
- The file has a format number of its own, apart from the format of the snapshot inside it. A file of a newer format of either is refused; a snapshot of an older format goes through the migration steps of the box.
- Import asks the same question as a join: Merge (the data of both, with the merge of the snapshot, the later change winning) or Replace (the file alone, after a confirm; the RSS reader clears its database in the same transaction as it writes the file, and the ebook reader starts every book only here again, then the app takes the library folders of the file). The profile belongs to the account, so it is taken only on a device with one; the settings of the device the file was made on are taken with Replace, and with Merge when they changed later than the ones here. A device with a key then syncs as usual, so after Replace it merges with the account again.

## Threat model

- The server, or anyone who copies its database, sees the number and size of boxes and when they change, never their content.
- Anyone who learns the key owns the account and its connected storage. The key is shown hidden by default, copied on request, and the app tells the user to keep it safe.
- Guessing a key: 6 words of a list of 7,772 give about 77 bits, and each guess costs a slow key derivation (210,000 rounds of PBKDF2), so guessing is out of reach.
- The salt is fixed for every user: a salt per user would have to be stored somewhere before the key could open it. The strength comes from the random words, not from a human password, so a fixed salt is acceptable here; it would not be for passwords a person chose.
- A backup file is not encrypted: whoever has it reads the data of the app in it (what was read, the profile, the paths of library folders), but it opens neither the account nor the storage. It is kept as the user keeps their own files.
- There is no recovery and no reset. That is the price of a server that cannot read the data.

## Prior art

The parts are old ideas, put together:

- Words as a key: Diceware (Arnold Reinhold, 1995), the word lists of the Electronic Frontier Foundation (2016, the list used here), and the 12 or 24 recovery words of Bitcoin wallets (BIP39, 2013).
- Stretching a key: PBKDF2 (PKCS #5, RFC 2898, 2000).
- Authenticated encryption: AES-GCM (McGrew and Viega, 2004).
- A server that cannot read what it keeps: password managers such as 1Password and Bitwarden.
- Sync with no account: Firefox Sync (first called Weave) used a sync key that never left the devices, and Brave Sync (2020) is the closest to this model: no account, a code of 24 words typed on the next device, and an encrypted store on the server.
- Signal is different: its account is a phone number, and its messages are encrypted per message between devices with the Signal Protocol. Its backup recovery key is the same idea as the sync key: a key only the user holds, a backup on the server it cannot read, and no recovery when the key is lost. Signal links a new desktop by scanning a QR code, which this model could offer too, instead of typing the words.

## In this repository

Both apps build the model on one shared implementation (`package/reader-ui/src/sync/`), each with its own salt, snapshot and box: the RSS reader (`rss-reader-sync-v1`) and the ebook reader (`ebook-reader-sync-v1`), so the same words open a different box in each app.

| Part                                                                                                                                                                                                                                                                                                 | Where                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Making and reading a key: 6 words of the EFF list, joined by hyphens, shown with spaces                                                                                                                                                                                                              | `package/reader-ui/src/sync/sync.ts` (`createKey`, `readKey`, `keyText`), `package/reader-ui/src/sync/words.ts`                                                                                                                                                                                                                                                                                         |
| Deriving the keys: PBKDF2 with SHA-256, 210,000 rounds, 512 bits split into the AES-GCM key and the write token; the address is the SHA-256 of the token                                                                                                                                             | `package/reader-ui/src/sync/crypto.ts` (`deriveSyncKeys`, given the salt of the app)                                                                                                                                                                                                                                                                                                                    |
| Sealing and opening a box: gzip, AES-GCM with a 12 byte IV, base64                                                                                                                                                                                                                                   | `package/reader-ui/src/sync/crypto.ts` (`seal`, `open`)                                                                                                                                                                                                                                                                                                                                                 |
| Reading a snapshot of any format: steps up to the current one, a newer one refused                                                                                                                                                                                                                   | `package/reader-ui/src/sync/snapshot.ts` (`readSnapshotOf`, `SnapshotFormat`)                                                                                                                                                                                                                                                                                                                           |
| The client of the server                                                                                                                                                                                                                                                                             | `package/reader-ui/src/sync/remote.ts` (`SyncServer`)                                                                                                                                                                                                                                                                                                                                                   |
| The sync key card: make, show, copy, join with Merge or Replace, turn off, log out, delete the account                                                                                                                                                                                               | `package/reader-ui/src/sync/view.tsx` (`syncKeyView`)                                                                                                                                                                                                                                                                                                                                                   |
| Log out and Delete account: what the app keeps elsewhere, then every key of its prefix, then a start as new                                                                                                                                                                                          | `package/reader-ui/src/storage/clear.ts` (`clearDevice`), `clearThisDevice` of each app, `reset_device` of the ebook reader                                                                                                                                                                                                                                                                             |
| The snapshot of the RSS reader: the feeds followed and removed, the read marks, the profile, the folders and the settings (format 4)                                                                                                                                                                 | `app/rss-reader-web/src/sync/snapshot.ts` (`SnapshotCodec`, `SNAPSHOT_VERSION`, `SNAPSHOT_STEPS`, `mergeSnapshots`, `KEEP_MARKS_MS`, `KEEP_REMOVALS_MS`)                                                                                                                                                                                                                                                |
| The snapshot of the ebook reader: the profile, the connection of Google Drive, for each book of Drive its place and the chapters marked read or not read, and the settings (format 3)                                                                                                                | `app/ebook-reader/src/renderer/sync/snapshot.ts` (`SnapshotCodec`, `SNAPSHOT_VERSION`, `SNAPSHOT_STEPS`, `mergeSnapshots`, `booksOf`)                                                                                                                                                                                                                                                                   |
| The settings in a box: the account settings, each with when it changed, the later change winning per setting; each device by a random id with its name, its layout and the settings it keeps for itself; the card of the devices in the Sync section (rename, Set up like this, Kept on this device) | `package/reader-ui/src/sync/settings.ts` (`SettingsBoxCodec`, `mergeSettingsBox`, `settingsBoxOf`, `applySettingsBox`, `settingsSyncUpdate`), `package/reader-ui/src/sync/devices.tsx` (`devicesView`)                                                                                                                                                                                                  |
| The profile in a box: the name and picture chosen last win, the random ones made with an account stamped 0                                                                                                                                                                                           | `package/reader-ui/src/profile/sync.ts` (`ProfileEntryCodec`, `laterProfile`, `profileEntryOf`)                                                                                                                                                                                                                                                                                                         |
| The profile of the account: none without one, made with the key (or the one set aside here) by Create sync account, taken from the box by a join (made when the box has none, dropped when the join is refused), set aside when sync is turned off, cleared by Log out and Delete account            | `package/reader-ui/src/profile/profile.ts` (`ProfileState`, `loadProfile`, `Make`, `SetAside`, `Drop`, `Joined`), `package/reader-ui/src/profile/account.ts` (`accountProfileMsg`, run by `followAccount` of the `update.ts` of each app), `profileOfAccount` of `package/reader-ui/src/storage/steps.ts`                                                                                               |
| When a sync runs: soon after a burst of changes, every few minutes and when the window comes back                                                                                                                                                                                                    | `app/rss-reader-web/src/update.ts`, `app/ebook-reader/src/renderer/update.ts` (`SYNC_DELAY_MS`, `SYNC_EVERY_MS`)                                                                                                                                                                                                                                                                                        |
| Storage connected as storage: Google Drive for the books of the ebook reader, OAuth with PKCE, scopes `drive.file` and `drive.appdata` only, the refresh token and the email of the account (`about`) kept in the box                                                                                | `app/ebook-reader/src-tauri/src/drive.rs`, `app/ebook-reader/src/renderer/drive.ts`                                                                                                                                                                                                                                                                                                                     |
| The server: `GET`, `PUT` with a version, `DELETE` under `/sync/<address>`, the token in `X-Sync-Token`, a box up to 1,000,000 characters; 410 for an account deleted                                                                                                                                 | `app/rss-reader-worker/src/sync.ts` (`handleSync`)                                                                                                                                                                                                                                                                                                                                                      |
| A backup file: the snapshot of the box, the settings of this device and what the app keeps here alone, with a format of its own, read back with Merge or Replace; never the key nor a credential                                                                                                     | `package/reader-ui/src/sync/backup.ts` (`readBackup`, `backupText`, `backupSettingsOf`, `deviceToTake`, `saveFile`), `package/reader-ui/src/sync/backup-view.tsx` (`backupView`, `importBackupDialogParts`), `backupOf` and `restoreBackup` of the `update.ts` of each app, `sync/backup.ts` of each app, `open_backup`, `save_backup` and `restore_library` of `app/ebook-reader/src-tauri/src/lib.rs` |
| The storage of the server                                                                                                                                                                                                                                                                            | Cloudflare D1, tables `boxes` and `deleted_boxes` (`app/rss-reader-worker/schema.sql`)                                                                                                                                                                                                                                                                                                                  |

The tables hold one row per key and app, and nothing else, and every deploy of the Worker runs `schema.sql`, whose statements create only what is missing:

```sql
CREATE TABLE boxes (
  id TEXT PRIMARY KEY,      -- the address: SHA-256 of the write token, 64 hex digits
  version INTEGER NOT NULL, -- one more on every write
  data TEXT NOT NULL,       -- the sealed box, base64
  updated_at INTEGER NOT NULL
);

-- An account deleted: its address only, so no box is made there again
CREATE TABLE deleted_boxes (
  id TEXT PRIMARY KEY,
  deleted_at INTEGER NOT NULL
);
```

The ebook reader names a book of Google Drive by its Drive file id (`drive:<id>`), the same on every device, so its place and chapters read sync; a book of a library folder is named by its path on one computer and stays on it, until it is moved to Drive, which takes its place and chapters read along. Each place and mark carries the time it was made (app data format 3 of the ebook reader), so the later one wins. Both apps carry the profile the same way (since snapshot format 2 of each): the name and picture chosen last win, and a join with Replace takes the synced one. Both carry the settings the same way too (since snapshot format 4 of the RSS reader and 3 of the ebook reader), each app in its own box, so the RSS reader and the ebook reader of one person keep their own look. The ebook reader keeps no removal records yet: a book trashed in Drive stays in the box with its place, unlike the feeds of the RSS reader, whose removals are dropped after a set time. Books picked anywhere in Drive with the Google Picker (Import from Google Drive) are marked by the app (`appProperties`), so every device of the key lists them where they are, with no copy; removing one takes the mark away and leaves the file. Disconnecting Drive revokes the token at Google and takes it out of the box, so every device of the key stops.

## Reusing it in another app

1. Copy the key making (word list included), the derivation and the sealing; keep the parameters, or raise the rounds of the derivation, and give the app its own fixed salt, so its keys never open the boxes of another app.
2. Define the snapshot of the app: every item with the time it changed, removals kept as records, and a format number with migration steps from the first release.
3. Write the merge as a pure function with tests: the later change wins, ties break the same way everywhere, old records are dropped after a set time.
4. Run the same server: three routes, the token checked against the address, optimistic concurrency on the version, a size limit, and a deleted address kept so the account stays deleted. Any storage with an atomic compare and set fits (D1 here).
5. In the app: make a key when the user creates the account, with its profile, show it hidden with Show and Copy and the warning that it cannot be recovered, join with Merge or Replace, offer Log out (a last sync, then the device cleared) apart from Delete account (the box deleted, then the device cleared), sync after a burst of changes, on a timer and when the app comes back, and refuse a box of a newer format.
6. For large files, connect a storage provider as storage only, its credential sealed in the box.
