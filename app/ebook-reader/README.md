<p align="center">
  <img src="src/renderer/public/logo/variant-2.svg" alt="R7E Ebook Reader logo" width="128" height="128">
</p>

<h1 align="center">R7E Ebook Reader</h1>

<p align="center">
  A desktop and iPhone app that reads your EPUB books in the same calm reader as the <a href="../rss-reader-web/">R7E RSS Reader</a>.
</p>

<p align="center">
  <a href="https://github.com/rinn7e/reading-app/actions/workflows/ci.yml"><img src="https://github.com/rinn7e/reading-app/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
</p>

Most ebook apps lock your books to their store, or show them their own way with few choices. This one reads the EPUB files you own, on your computer, in the reader of the R7E RSS Reader: panels you arrange, text you size and place, and one sentence per line if it helps you follow. Your books and the place you reached in each stay on your computer, with no account; create a sync account, a key of 6 words with no email or password, to carry them to your other devices.

## Screenshot

The books of a library folder, the reader and the table of contents side by side (public domain books from [Standard Ebooks](https://standardebooks.org/)).

![R7E Ebook Reader screenshot](doc/images/readme-screenshot.png)

## Features

- **Library Folders**: Like the library folders of a game store: your books are the EPUB files in the folders you pick (the Local Library of Settings, Library, with the count of their books), in their subfolders too, read where they are, with no hidden copies. `~/Books` is the first one. The library keeps at least one folder: add another before removing the last, and a library left with none gets `~/Books` back on start. Books added with the + or dropped on the window go to the one place marked Folder for new books in Settings, Library: a library folder, or the R7E Ebook Reader folder of Google Drive while it is connected; every other place has a Use for new books button. Connecting Drive chooses it, disconnecting it gives the books back to the folder chosen last, and each device keeps its own choice (in `library.json`, not in the sync key). A book put in a library folder with Finder shows when you come back to the app.
- **Books by Folder**: The Books panel groups your books by where they are kept, as the R7E RSS Reader groups feeds in folders: a group per library folder (by its name, Apple Books for the folder of Apple Books, and a bit more of the path when two folders share a name), with its subfolders nested inside as they are on disk (the books right in a folder first, then each subfolder that holds a book), and a Google Drive group while Drive is connected and set up in this build (or still lists a book), a line between each. The chevron of a group opens and closes it, and the app remembers which are closed. Every book row has the same two lines: its title, then its author (or Unknown author), and how many of its chapters are left. A book of Google Drive not downloaded on this device is drawn muted, with a cloud and Not downloaded with its size in Drive (`Not downloaded, 329 MB`) in place of its author and no count of chapters, and while it downloads that line shows how far it is. A library folder inside another one holds its own books.
- **Read**: Chapter by chapter, with the table of contents beside the book (numbered, with the bold and italic of the book, in the font and text size you read it in), and links inside a book that go to their chapter. Images of the book show too.
- **Search**: The search icon of the top bar searches your books: their titles and authors, the chapters of their table of contents, and their text. Every word you type must be found, whatever its case and accents and in any order. Search every book or one (it opens on the book open), in the titles, the text or both, with a line saying how many books are searched so far as the results come in. A result opens the book where you left it, or its chapter at the entry of the contents found or at the first word found, marked, and on a computer back returns to where you were. The app reads a book for the search one chapter at a time and keeps none of it, so the window stays light, on an iPhone too; a book of Google Drive not downloaded on this device, or a file that cannot be read, is searched by its title only.
- **Copy Reference**: The link button of the reader copies a reference to the chapter on screen, to paste to an AI agent that can read the files of your computer (such as Claude Code): the book and the chapter, the file of the book, the file of the chapter inside it, and the command that reads it (`unzip -p` for an EPUB file, the file itself for a book kept as a folder).
- **Where You Left Off**: Each book opens at the place you reached in it, and the app opens again where you left it: the book open last, at its place, and on an iPhone the same pages (its table of contents, or the reader over it), or the library when you were there. The table of contents of each book opens scrolled where you left it, after a restart too. The book you read last has a Last read mark in the Books panel, and in the table of contents of a book the entry that holds the place you reached in it has one too: pick it to go on at that place, where any other entry opens at its top. A place reached on another device of your sync key, in a book of Google Drive, moves the marks here.
- **What Is Left To Read**: A chapter not read yet has a dot before it in the table of contents, as an article not read in the R7E RSS Reader, and a heading has one while any chapter under it is not read. A chapter counts as read once you scroll to its end, once it is shown whole when it fits on the screen, when you leave it with Next, or when you pick it in the table of contents, as opening an article in the R7E RSS Reader reads it (a link inside the book does not, nor the entry marked Last read, which goes on at the place you reached). The control at the right of an entry of a chapter marks it read or not read, the buttons of the header of the table of contents the whole book, and the Books panel shows how many of the chapters the table of contents names are left (all the chapters of a book without one), so a book read through its contents shows as finished.
- **Touch Screens**: On a phone or a tablet, with no pointer to hover, the `...` button at the right of a book or an entry of the table of contents, or a long press on the row, opens its actions in a sheet from the bottom of the screen (Move to Google Drive and Remove for a book, Delete on the iPhone, Mark as read or Mark as unread for an entry), instead of the buttons a mouse finds on hover; a short tap on the row still opens the book or goes to the entry. Drag the sheet down, tap outside it or press Escape to close it. With a mouse, the buttons show on hover as before.
- **Back and Forward**: The arrows at the start of the top bar, Command [ and ] (or the side buttons of a mouse) go back to the chapter and place you left, after following a link inside a book, picking a chapter or opening another book, and forward again; each arrow is greyed out when there is nowhere to go that way. A reload keeps the book, the chapter and the place.
- **Read Your Way**: The Aa button sets the size of the text, the space between lines, the width of the column, its position, the font (San Francisco, Iowan, Palatino or New York, each button drawn in its own font), and one sentence per line.
- **Your Layout**: Show, hide, move and resize the panels (books, reader, table of contents), lock them in place, or focus on the reader with the others floating over it.
- **One Bar on macOS**: The window buttons sit in the top bar of the app, with no title bar above it. Drag its empty parts to move the window, and double click them to zoom it.
- **Your Profile**: A name and a picture tell your readers apart (one for work, one for personal): the name titles the window, and the top bar shows both. The profile belongs to the sync account, as in the R7E RSS Reader: Create sync account makes it at random with the key (Settings, Profile changes it), Join with a key takes the one of the account, and Log out and Delete account take it away. With no account there is no profile: the top bar says Settings and the window has the name of the app. A profile kept before it belonged to the account, or the one of an account turned off on this device, is set aside for the account created here later.
- **Sync Without a Login**: Create sync account, in Settings, Profile, makes a key of 6 words, as in the R7E RSS Reader: type it on another device to bring your name and picture, the places you reached and the chapters you read in your books of Google Drive (books of a library folder stay on their computer, until you move them to Drive) and your settings there. The look and the reading settings are the same on every device, the later change winning, unless a device keeps one for itself (Kept on this device, in the Sync section), and the Sync section lists the devices of the key by name, with Set up like this to give this device the layout and the settings of another one. Everything is encrypted on your device before it leaves, so the sync server keeps a sealed box it cannot open, and nobody can recover the key for you (see [the account model](../../doc/account-model.md)). Log out sends what changed here, then clears this device (the places and chapters read, the profile, the connection of Google Drive kept here and the copies of its books, the library settings) and leaves the account and Google Drive to your other devices. Delete account removes the account from the sync server for good, logs out and clears every other device of the key at its next sync (each says why when it starts again), then clears this device the same way; with sync off it clears this device alone. Your book files and your files in Drive always stay.
- **Google Drive as Storage**: Connect Google Drive once, and your books live in an R7E Ebook Reader folder of your own Drive (found by a mark of the app, so you may rename it or move it): the other devices of your sync key list them, download a book when you open it (and keep it to read offline), showing how far the download is in the second line of the row of the book and in the reader (`123 of 329 MB`, with Cancel, and Retry when it fails), and keep the same place and chapters read, with no Google sign in of their own. Books you add while it is connected are uploaded, unless you chose a library folder for new books in Settings, Library; the cloud button of a book of a library folder moves it there with its place. Import from Google Drive (in the Books panel and the Google Drive section) opens the Google Picker: the EPUB books you pick anywhere in your Drive join the library where they are, with no copy, and removing one leaves the file in your Drive. The app asks only for the files it makes or you pick for it (`drive.file`) and its hidden folder (`drive.appdata`), and the access is kept in your sync key, encrypted, with the email of the account, which the settings show only so you know which Drive is connected. Disconnecting stops Drive on every device. While Drive is connected, Settings, Library shows a Cloud Library section beside the Local Library: the account connected, the R7E Ebook Reader folder and the books imported from elsewhere in your Drive, each with its count, and Import from Google Drive; connecting and disconnecting stay in Settings, Profile, which the section points to.
- **On the iPhone**: The same reader, one page at a time, as an iPhone app moves: a book you pick slides its table of contents in from the right, an entry slides the reader in over it, and the Aa of the reader opens its reading settings as a sheet from the bottom, under the chapter you see change as you adjust them. While you read, the bar of the page and the header of the reader float over the chapter, in the color of the page, and slide up out of the way as you scroll down, as in Safari and Apple Books; scroll up a little or tap the text (not a link) and they come back, and they always show at the top of a chapter and while the reading settings, the search or a sheet is open. The library and the table of contents do the same with their bars as their lists scroll, each page with bars of its own, which show again when the page comes back on top, at the top of its list, on a tap beside its rows, and while a sheet, the search, a dialog or the actions of a row are open. While the bars are hidden, the strip at the top of the screen behind the clock is frosted glass, as in Safari: what scrolls goes on under it, blurred and dimmed (a solid strip when the system asks for less transparency). Swipe from the left edge to the right to go back a page (the page follows your finger, and a short swipe springs back), or tap Back: both go back in the history, so the back and forward of the app stay in step. The settings and the questions before removing or moving a book open as sheets from the bottom, which you swipe down to close. All held upright and clear of the notch, the lists scrolling down to the bottom edge and ending above the home indicator, in the sizes of iOS: text at 17 points that follows the text size you set for the system (Dynamic Type), a top bar of 44 points, and every button and row at least 44 points tall; the same in a browser window as narrow as a phone, and with less motion asked for in the settings of the system, the pages show without sliding. Your books are the EPUB files of the R7E Ebook Reader folder of the Files app, under On My iPhone: put books there from the Files app, or add them with the +, which opens the document picker and copies the books you pick. Removing a book deletes its file (a phone has no Trash). The sync key works as on the desktop, and brings Google Drive with it: once you join the sync key of a computer connected to Drive, the Books panel lists the books of your Drive, downloads a book when you open it (then reads it offline; a book over 100 MB asks first, with its size), keeps the same place and chapters read, and uploads the books you add, unless you chose the Files app for new books in Settings, Library; moving a book of the Files app to Drive deletes its file here once it is uploaded. Connecting Drive and importing from it stay on the computer for now, since their Google pages answer on a loopback address of the computer, which a phone cannot take; the Google Drive section of the iPhone shows the account connected and says so.
- **Customize**: Plain, Solarized or One, each light, dark or following your system, Darker text (off by default), which draws the text of every theme near black, or near white in the dark, as a book in Apple Books, and the font size of the app (on the desktop: on the iPhone the app follows the text size of the system).
- **Safe With Any Book**: A book is HTML written by anyone, so it shows only through DOMPurify (no scripts, styles or frames), in a window that can call only the few commands the app allows it.

### From Apple Books

Add the Apple Books folder (in the Books panel, or Settings, Library) opens the dialog in the folder where Apple Books keeps the books you added to it (`~/Library/Mobile Documents/iCloud~com~apple~iBooks/Documents` with Books in iCloud): pick it, and its books show where they are, the new ones too. Apple Books keeps each book as a folder, which the app reads as one book. Books bought in the Apple Books store are protected by Apple (FairPlay DRM), so only Apple Books can open them: they show greyed.

Removing a book moves its file to the Trash, where you can take it back from; in the folder of Apple Books it leaves Apple Books too. Removing a folder from the library leaves its files where they are.

---

## Development

Built with **Tauri 2** (Rust), **React**, **Vite**, **TypeScript**, **Tailwind CSS**, **react-tea-cup**, **fp-ts** and **io-ts**, on the shared reader of [`package/reader-ui`](../../package/reader-ui/). See [CONTRIBUTING.md](../../CONTRIBUTING.md) for the checks to run before opening a pull request.

### Build from Source

You need [Node.js](https://nodejs.org/) 24+, [pnpm](https://pnpm.io/), [Rust](https://www.rust-lang.org/tools/install) (stable, through rustup) and, on macOS, the Xcode command line tools (`xcode-select --install`; Xcode 26 to compile the Icon Composer icon, otherwise the app keeps `icon.icns`), and a GitHub token for the `@rinn7e` packages of GitHub Packages ([CONTRIBUTING.md](../../CONTRIBUTING.md#installing)). From the root of the repository:

```bash
pnpm install
pnpm --filter ebook-reader dev
```

| Command              | Output                                                                                                                                                                                                                                |
| :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm dev`           | The app with hot reload (run in this folder); the first run compiles the Rust side.                                                                                                                                                   |
| `pnpm run build`     | The window built into `out/` (the type check, then Vite).                                                                                                                                                                             |
| `pnpm run package`   | A macOS app in `src-tauri/target/release/bundle/macos/`, for this Mac (not signed).                                                                                                                                                   |
| `pnpm run ios:dev`   | The iPhone app on the iOS Simulator or an iPhone, with hot reload (see [iPhone](#iphone)).                                                                                                                                            |
| `pnpm run ios:build` | The iPhone app as an `.ipa`, signed for your development team (see [iPhone](#iphone)).                                                                                                                                                |
| `pnpm test`          | The tests of the EPUB reader, the URL, the update, the drop, the calls to the app, the storage migration, sync, the search and the Library tab of the settings.                                                                       |
| `cargo test`         | The tests of the library folders, the ids, the copy, the settings, the files of a book read one at a time, the search of a book, and Google Drive on a fake Drive, its downloads streamed, cancelled and failed too (in `src-tauri`). |

The dev server listens on port 5311; set `EBOOK_READER_PORT` to use another one (another checkout already on it). To try the app with sample books and leave your own library alone, point a debug build at another data folder, and write its `library.json` first with your sample folder (`{"folders": ["/tmp/ebook-books"], "addTo": "/tmp/ebook-books"}`; `"addToDrive": false` keeps new books in that folder while Drive is connected): a data folder with none, or a `library.json` with no folder, starts with `~/Books`. The localStorage of the window is kept apart too (macOS 14 and later).

```bash
EBOOK_READER_DATA_DIR=/tmp/ebook-try pnpm dev
```

### iPhone

The iPhone app is the iOS target of Tauri 2, built from the same code: the Rust side leaves out what a phone does not have (the Trash, the macOS title bar, the Reload menu, the folder dialogs) with `cfg(mobile)` and `cfg(desktop)`, and Google Drive there only reads the connection the sync key brings (`without_loopback` of `DriveStore`: no Connect, no Import), and its library is the Documents folder of the app (`documents` of `App` in `src-tauri/src/lib.rs`), where a book is named by its path inside Documents (`phone_id_of`), since iOS moves the folder of an app when it is updated. You need Xcode (with an iOS Simulator runtime, Xcode, Settings, Components), the iOS targets of Rust and its `llvm-tools` component:

```bash
rustup target add aarch64-apple-ios aarch64-apple-ios-sim
```

```bash
rustup component add llvm-tools
```

Xcode 27 builds the Swift part of Tauri with its entry points (`register_plugin`, `run_plugin_command`, ...) hidden, and a build for an iPhone then fails to link ("Undefined symbols for architecture arm64"); the `swift-rs` crate makes them visible again with the `llvm-objcopy` of `llvm-tools`, so `ios:dev` and `ios:build` stop first when it is missing (`script/ios-tools.ts`).

Run it on the Simulator (any name of `xcrun simctl list devices available`, by its name, not its id, which makes Tauri open Xcode instead; with none, Tauri asks):

```bash
pnpm --filter ebook-reader run ios:dev "iPhone 17 Pro"
```

The Simulator needs no signing. To put sample books in its library, open the Files app of the Simulator and drop them in On My iPhone, R7E Ebook Reader, or copy them into the Documents folder of the app on the Mac (`xcrun simctl get_app_container booted technology.rinn7e.ebook-reader data`, then its `Documents`).

#### Install it on your iPhone

An iPhone runs only apps signed for it. The Apple development team that signs it comes from the environment (`APPLE_DEVELOPMENT_TEAM`, which Tauri reads) and is never committed, so each developer signs with their own:

1. Sign in to Xcode with your Apple ID (Xcode, Settings, Accounts, +). A free Apple ID gets a Personal Team; a paid Apple Developer Program membership has its own team.
2. Find the team id (10 characters): for a paid team on [the Membership page](https://developer.apple.com/account) of your account; for a Personal Team, it is the one next to `isFreeProvisioningTeam = 1` in `defaults read com.apple.dt.Xcode IDEProvisioningTeamByIdentifier`.
3. On the iPhone, turn on Developer Mode (Settings, Privacy and Security, Developer Mode, then restart it), connect it to the Mac with a cable and answer Trust.
4. Build the app for the iPhone and install it. `ios:build` signs it for the team and writes `app/ebook-reader/src-tauri/gen/apple/build/arm64/R7E Ebook Reader.ipa`; unzip it and install the app inside with `devicectl` (the name of your iPhone as Finder shows it, or its id from `xcrun devicectl list devices`):

```bash
APPLE_DEVELOPMENT_TEAM=<team id> pnpm --filter ebook-reader run ios:build
```

```bash
cd app/ebook-reader/src-tauri/gen/apple/build/arm64 && unzip -o "R7E Ebook Reader.ipa" && xcrun devicectl device install app --device "<iPhone name>" "Payload/R7E Ebook Reader.app"
```

5. With a Personal Team, allow the app once on the iPhone: Settings, General, VPN and Device Management, your Apple ID, Trust. Its signature lasts 7 days (a year with a paid team): build and install again to keep it, your books and places stay.

The app id, `technology.rinn7e.ebook-reader`, belongs to the team that registered it first; Apple refuses it to another team. Signing with another team, give the build an id of your own, for `ios:build` and `ios:dev` alike:

```bash
APPLE_DEVELOPMENT_TEAM=<team id> pnpm --filter ebook-reader run ios:build --config '{"identifier":"<your reverse domain>.ebook-reader"}'
```

Tauri writes the team and the app id into the Xcode project on every iOS run, and `ios:build` and `ios:dev` put the project back when they end (`runIos` in `script/ios-tools.ts`), even when stopped with Control C, a closed terminal or a kill; they refuse to start while the project has changes of its own, and name the `git checkout` that puts back the team a run cut shorter still (a crash of the computer) left in it. CI also fails when `DEVELOPMENT_TEAM` shows up in `project.pbxproj`, as the repository is public.

The build talks to the deployed Worker for sync, as the desktop app does. To try a change on the iPhone with hot reload instead, run `ios:dev` with the team and the name of the iPhone; the iPhone then loads the page from this Mac over the network (Tauri gives Vite the address of the Mac, `TAURI_DEV_HOST`), so both must be on one network, and the app works only while the command runs:

```bash
APPLE_DEVELOPMENT_TEAM=<team id> pnpm --filter ebook-reader run ios:dev "<iPhone name>"
```

#### The Xcode project

`tauri ios init` made the Xcode project in `src-tauri/gen/apple`, and it is committed, as the iOS app is defined there and nowhere else: `project.yml` (the spec XcodeGen builds `ebook-reader.xcodeproj` from), the project itself, `Info.plist` (with `UIFileSharingEnabled` and `LSSupportsOpeningDocumentsInPlace`, which show the Documents folder in the Files app, and the scene life cycle the iOS 27 SDK requires), the app icon in `Assets.xcassets` (the logo on its green tile, full bleed, as iOS rounds the corners itself), the launch screen and the entry point in `Sources`. What a build makes is ignored (`.gitignore` there: `build/`, the Rust libraries in `Externals/`, the window copied into `assets/`, and the settings of each user in `xcuserdata/`). After a change of `project.yml`, run `xcodegen generate` in `src-tauri/gen/apple`: it needs the `Externals` and `assets` folders a build makes, so in a fresh clone run `mkdir -p Externals assets` there first. The project holds no development team: Tauri passes `APPLE_DEVELOPMENT_TEAM` to Xcode on each build.

### Google Drive

Drive needs an OAuth client of Google, given to the build; without one, the Google Drive section of the Profile tab of the settings says Drive is not set up. One client serves every platform, since a refresh token belongs to the client that made it. To make it:

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project and enable the Google Drive API (APIs and services, Library).
2. Set up the OAuth consent screen (Google Auth Platform, Branding and Audience): an external app, its name, support email and the home page `https://reader.rinn7e.com`; under Data access, add only the scopes `https://www.googleapis.com/auth/drive.file` and `https://www.googleapis.com/auth/drive.appdata`, both non-sensitive.
3. Publish the app to production (Audience, Publish app). In testing, only test users can connect, and their refresh tokens expire after 7 days.
4. Create an OAuth client of type Desktop app (Clients, Create client). Google shows its client id and a client secret; a desktop secret ships in every copy of the app and is not treated as secret, but keep it out of the repository all the same.
5. For Import from Google Drive, enable the Google Picker API (APIs and services, Library), and create an API key (APIs and services, Credentials, Create credentials, API key) restricted to the Google Picker API (API restrictions); the page of the Picker runs on a loopback address (`http://127.0.0.1` with a port of its own each time), so leave the application restriction at none. The app id of the Picker is the project number (the Dashboard of the project, Project info), which lets the files picked be opened under `drive.file`. Without both, the app does not offer the import.
6. Build with them set in the environment:

```bash
EBOOK_READER_GOOGLE_CLIENT_ID=<client id> EBOOK_READER_GOOGLE_CLIENT_SECRET=<client secret> EBOOK_READER_GOOGLE_API_KEY=<API key> EBOOK_READER_GOOGLE_APP_ID=<project number> pnpm run package
```

The iPhone app is built with the same client, which renews the refresh token the sync key brings from the computer (a token of another client would be refused). It needs only the client id and secret, as it neither connects nor imports:

```bash
EBOOK_READER_GOOGLE_CLIENT_ID=<client id> EBOOK_READER_GOOGLE_CLIENT_SECRET=<client secret> APPLE_DEVELOPMENT_TEAM=<team id> pnpm --filter ebook-reader run ios:build
```

The folder of the books is made as "R7E Ebook Reader" and found by the property the app sets on it (`appProperties`, `r7EbookReader: library`), so the user may rename or move it; a folder "R7E Ebook Reader" made by an earlier release is renamed and marked on the next connect or scan, with its books. Import from Google Drive opens a page of the app on a loopback address in the browser, which loads the Google Picker with the access token of the app (so it shows the Drive of the account connected, EPUB files only) and sends the ids picked back; the app marks each book picked (`r7EbookReader: book`), so every device of the key lists it with the folder. The email shown in the Google Drive section comes from `about` of the Drive API, which the two scopes already allow.

To try Drive with no Google project, run the fake Google server of `script/fake-google.ts` (the consent page agrees at once, its Drive is kept in memory and shows the app only the files it made or was given in the Picker, and its Picker, `script/fake-picker.js`, lists every EPUB file of that Drive to pick from; the books named are put in the folder of the books, the books after `--elsewhere` in My Drive, for the import; `--rate 5` sends a book at 5 MB a second, to watch the progress of its download and cancel it) and point a debug build at it, which then offers the import with a fake API key:

```bash
node script/fake-google.ts --port 5390 test/fixture/sample-book.epub --elsewhere /tmp/elsewhere.epub
```

```bash
EBOOK_READER_DATA_DIR=/tmp/ebook-try EBOOK_READER_GOOGLE_URL=http://127.0.0.1:5390 pnpm dev
```

The app on the iOS Simulator is started with no environment of its own, so a debug build for it takes `EBOOK_READER_GOOGLE_URL` from the environment of the build instead. It reaches Drive once it joins a sync key whose box (kept by the dev server of that run, on port 5311) holds a connection made with the fake server:

```bash
EBOOK_READER_GOOGLE_URL=http://127.0.0.1:5390 pnpm --filter ebook-reader run ios:dev "iPhone 17 Pro"
```

Sync goes through the dev server while developing (`/sync`, boxes kept in memory), so two debug windows with two data folders share one key; a build talks to the deployed Worker, or to `VITE_SYNC_URL`, whose origin must be in `connect-src` of `src-tauri/tauri.conf.json` (the build says so when it is not).

### How It Works

The app (`src-tauri/`, Rust) keeps the library folders and the place chosen for new books (`library.json` of the data folder of the app) and reads the books in them where they are. Each book is named by an id made from its path, and the app keeps the path of each id from the last scan, so the window can never name a path of its own. The window reaches the app only through a few commands (`src/renderer/books.ts`), each allowed in `src-tauri/capabilities/default.json`; a book dropped on the window is read by the page and sent as its bytes (a book kept as a folder zipped into one file first), never its path, and links of a book never open inside the window. The window (`src/renderer/`) reads a book itself, one file at a time: an EPUB is a zip, whose package file lists its chapters and whose table of contents is a nav page (EPUB 3) or an NCX file (EPUB 2). The app answers the names of the files of a book and one file when asked (`book_entries` and `book_entry`, from the zip of the book file, the copy of a book of Drive or the files of a folder book), so the window reads the package and the contents on opening, then a chapter and its images when it shows them, and lets the images go when it leaves the chapter: a book of several hundred MB never sits whole in the memory of the window. Each chapter goes through the sanitizer of the shared reader in its book mode, which keeps the images of the book (as `blob:` addresses of their bytes) and the anchors of its table of contents. What was read from each book (its title, its author and the chapters its table of contents names, which the count of the Books panel is over), the place reached in it and the chapters read (by their index in the spine) are kept in localStorage by its id (`ebook-reader:library:v1`), with the storage migration of the shared reader (`src/renderer/storage/schema.ts`): format 2 added the chapters read, starting every book kept before with none read, and the chapters it counts come once the next scan reads the book again; format 3 added when each place was reached and each chapter last marked, so the later one wins when devices sync; format 4 added the profile, format 5 named the fonts of the reader, a serif kept before read as Iowan, and format 6 made the profile part of the sync account, a profile kept with no sync key, or with a key joined whose first sync never went well, set aside (`ebook-reader:profile-aside:v1`) for the account created later, format 7 came with the settings of the sync account (`ebook-reader:settings-sync:v1`), changing nothing kept but asking a window of the release before to reload, and format 8 added how far down the table of contents of each book was scrolled, at its top for every book kept before. The settings open on the Profile tab, as in the R7E RSS Reader: who this reader is (a name and a picture, shared with the R7E RSS Reader, `reader-ui/profile`, so several readers are told apart; the name titles the window), then Sync with the sync key and Google Drive, then About (the app version, the app data format, the Worker version and the Worker data format); the other tabs are Library and Customize. The profile belongs to the sync account: made at random by Create sync account, taken from the box by a join, and with no account there is none, so the tab starts with Sync and the top bar shows Settings, then the picture and name once there is an account. The URL of the window follows where the reader is, as in the R7E RSS Reader (`src/renderer/url.ts`): `?book=<id>&chapter=<n>`, then `&at=<progress>` for how far down the chapter, or `#<id>` for a place a link or the table of contents went to. It is read from the model after every step, never stored: following a link, picking a chapter or opening a book adds an entry to the history, and the rest (a scroll, once it stops) corrects the entry shown. Each entry keeps its place and its index in the history as its state, so the back and forward arrows of the top bar know whether there is an entry before or after the one shown. On Reload (Command R) and on back or forward the window goes to the place of its URL, and a book that is no longer in the library shows the library. A start of the app has no URL of its own: the window opens on the book and the page of a phone left open (`ebook-reader:last-open:v1`, kept with each place written to the URL), at the place reached in the book. Sync (`src/renderer/sync/`) is the one of the R7E RSS Reader (`reader-ui/sync`), with a salt of its own: the snapshot carries the profile (the name and picture chosen last win, the random ones made with an account stamped 0, and Replace takes the synced one), the connection of Google Drive, for each book of Drive its place and its chapters marked read or not read, each with the time it was made, and the settings of the account and of each device (`reader-ui/sync/settings`, since its format 3), and two devices merge to the later one. Google Drive (`src-tauri/src/drive.rs`) is reached by the app, never by the window: the window gives it the refresh token from the box (which also carries the email of the account), and names a book of Drive by its Drive file id (`drive:<id>`), the same on every device, while a book of a library folder keeps an id made from its path on this computer. A device with no hover (`(hover: none)` or `(pointer: coarse)`, asked once on start) gets the actions of a row from a drawer (`src/renderer/actions.tsx`, with `@rinn7e/tea-cup-drawer`, a TEA port of vaul whose phases are model state): the actions button of the row, or a long press on it (`src/renderer/long-press.ts`), opens it with that row, and an action picked closes it and does what the hover button does. On macOS the window is built with an overlay title bar (`create_window` in `src-tauri/src/lib.rs`): the window buttons are placed in the top bar of the page, which leaves them room on its left (`TITLE_BAR` in `src/renderer/app.ts`), and whose empty parts move the window (`data-tauri-drag-region`).
