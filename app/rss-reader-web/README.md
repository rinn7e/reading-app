<p align="center">
  <img src="public/logo/variant-2.svg" alt="R7E RSS Reader logo" width="128" height="128">
</p>

<h1 align="center">R7E RSS Reader</h1>

<p align="center">
  A free RSS reader that runs in your browser, with your feeds kept on your device.
</p>

<p align="center">
  <a href="https://github.com/rinn7e/reading-app/actions/workflows/ci.yml"><img src="https://github.com/rinn7e/reading-app/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
</p>

Most RSS readers want an account, a subscription, or a server of theirs holding your feeds. This one runs entirely in your browser: your feeds and what you have read stay on your device, and an optional sync between your devices is encrypted before it leaves, so nobody else can read it. The reader itself is built for long reading: panels you arrange, text you size and place, and one sentence per line if it helps you follow.

## Try It

Open [reader.rinn7e.com/rss](https://reader.rinn7e.com/rss/) in your browser: there is nothing to install. Its [Worker](../rss-reader-worker/) at `reader-api.rinn7e.com` reads the feeds that block other sites, and keeps the sync boxes.

## Screenshot

![R7E RSS Reader screenshot](doc/images/readme-screenshot.png)

## Features

- **Follow Feeds**: Paste the address of a feed (RSS 2.0, RSS 1.0, Atom or JSON Feed) or of a site, which is followed to the feed its page points to.
- **Folders**: Keep feeds in folders, one level as in NetNewsWire: make, rename and delete a folder (its feeds stay), and move a feed in or out by dragging it onto a folder or from its menu. A folder shows the articles of all its feeds, with their unread count, and opens and closes to show them.
- **Read**: All articles, the unread ones, a folder or one feed, newest first, and the whole article in the reader when the feed gives it, with a link to the original. Reading an article marks it read. Each article in the list shows where it comes from first, the icon and name of its feed with its date at the right, then its title, then its summary, left out when it only repeats the title, is a link label such as Comments or is a bare address. The icon is the favicon of the site the feed names, asked of that site and of no other service, or the first letter of the feed when there is none or it fails to load; the reader shows the same line above the title.
- **Search**: The search icon of the top bar searches the articles kept on your device. Type a few words: every article that holds them all, whatever their case and accents and in any order, shows with its feed and a piece of its text, the words marked. Search every feed or one (it opens on the feed on screen), in the titles, the text or both. A click, or Enter for the first result, opens the article at the first word found, marked, and back returns to where you were.
- **Read Your Way**: The Aa button sets the size of the text, the space between lines, the width of the column, its position (for a screen that is not straight ahead of you), the font (San Francisco, Iowan, Palatino or New York, each button drawn in its own font), and one sentence per line.
- **Your Layout**: On a desktop, show, hide, move and resize the panels (feeds, articles, reader), lock them in place, or focus on the reader with the others floating over it. On a phone, one panel at a time, and the dialogs open as sheets from the bottom, which you swipe down to close, all in the sizes of iOS: text at 17 points that follows the text size of the system on an iPhone, and every button and row at least 44 points tall.
- **Themes**: Plain, Solarized or One, each light, dark or following your system, and Darker text (off by default), which draws the text of every theme near black, or near white in the dark, as a book in Apple Books.
- **Sync, With No Login**: Create sync account in Settings, Profile makes your account: a key of 6 words, with no email or password, and a profile, a name and a picture made at random that you can change, to tell your readers apart (the name titles the page and names an exported file). The key shares your feeds, what you have read, the profile and your settings between your devices, and Join with a key on another device takes the profile of the account. With no account there is no profile: the top bar says Settings, and the page and an export are named after the app. Turn off on this device keeps the profile aside for an account created here later, as an update keeps a profile made before the profile belonged to the account. Everything is encrypted on the device first, so the sync server only keeps a sealed box it cannot open. Your settings travel with the key: the theme, the light or dark appearance, the font size of the app and the darker text are the same on every device, and the reading settings (text size, line spacing, width, position, font, sentences) are the same on every device of one kind, phones (a phone sized touch screen) or computers, so the text you pick on a computer leaves your phone as it was; the later change wins, unless a device keeps one for itself (Kept on this device, in the Sync section, whose Reader group names the kind of this device). The Sync section also lists the devices of the key by name and kind (rename this one in its field), and Set up like this gives this device the layout of the panels and the settings of another one, its reading settings only from a device of the same kind. Log out sends what changed here, then clears this device and leaves the account to your other devices. Delete account removes the account from the sync server for good, logs out and clears every other device of the key at its next sync (each says why when it starts again), then clears this device; with sync off it clears this device alone.
- **Back Up Your Reader, With or Without an Account**: Export backup, in the Import and export section of Settings, Profile, writes one file named after the app and the day (`R7E RSS Reader backup 2026-12-02.json`): your feeds and folders, what you have read and the feeds and folders you removed, the settings of the account and of this device (its name, its layout and the settings it keeps for itself), and the profile when you have a sync account. The section lists what the file holds and what it leaves out: the articles (read again from the feeds), your sync key (so a lost file never opens your account) and the other devices of the key. On a phone (a narrow touch screen) the file goes to the share sheet of the system (save to Files, AirDrop); elsewhere the browser downloads it. Import backup reads such a file and asks, as joining a sync key does: Merge keeps what is here and what is in the file, the later change winning, and Replace (after a confirm) clears this device and keeps the file alone. A file of a newer release is refused, and one of an older release is read through the steps of the sync snapshot. The file is not encrypted, so keep it where you keep your own files.
- **Move Your Feeds**: Import an OPML file from another reader (NetNewsWire: File, Export Subscriptions) and export yours, folders included: each feed comes in its folder (a folder nested deeper goes into the one at the top), and a feed you follow already keeps its own. Remove all feeds, next to them, starts over: every feed and folder goes at once, on every device of your sync key too, while the key, the profile, the settings and what you have read stay, so importing again brings the feeds back everywhere with the articles read before still read.
- **Copy an Article**: Copy the whole article, its title, link and text, to paste anywhere.
- **Links to Where You Are**: The address follows what is on screen, so back, forward, reload and bookmarks all work.
- **Safe With Strangers**: Feeds are written by anyone, so their content shows only through DOMPurify (no scripts, styles or frames), and only http and https links are kept.
- **Stays Off Your Network**: The published reader does not reach your device or home network because of a feed: a feed at `localhost`, a `.local` or one-word name, or a private address (`192.168.x.x`, `10.x.x.x` and the like) is refused with a message, and an image or link in an article that points there is dropped (the link stays as plain text), as is the favicon of such a site, so a feed cannot make the page probe the services around you. The check reads the address as it is written, so a public name that leads to a private address is not caught. Run the reader locally (`pnpm dev`) to follow a local feed.

---

## Development

Built with **React**, **Vite**, **TypeScript**, **Tailwind CSS**, **react-tea-cup**, **fp-ts** and **io-ts**, with IndexedDB for storage. See [CONTRIBUTING.md](../../CONTRIBUTING.md) for the checks to run before opening a pull request.

### Build from Source

You need [Node.js](https://nodejs.org/) 24+, [pnpm](https://pnpm.io/) and a GitHub token for the `@rinn7e` packages of GitHub Packages ([CONTRIBUTING.md](../../CONTRIBUTING.md#installing)). From the root of the repository:

```bash
pnpm install
pnpm dev
```

| Command          | Output                                                                                                                                                                      |
| :--------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`       | Vite dev server, which also plays the feed proxy (`/proxy?url=`) and the sync server (`/sync/`), so everything works locally (`WORKER=local`).                              |
| `pnpm dev:prod`  | The same dev server, talking to the deployed Worker for the proxy and sync (`WORKER=prod`), so it can sync with the published reader.                                       |
| `pnpm run build` | The site in `app/rss-reader-web/dist/`, with relative paths so it works under any path. Each push to `master` publishes it on GitHub Pages (`.github/workflows/pages.yml`). |
| `pnpm test`      | The tests of every package.                                                                                                                                                 |

### Environment Variables

Set at build time, so the published site finds the deployed [Worker](../rss-reader-worker/). The Pages workflow takes `VITE_PROXY_URL` from the repository variable of the same name.

| Variable         | Description                                                                                                    | Default                             |
| :--------------- | :------------------------------------------------------------------------------------------------------------- | :---------------------------------- |
| `WORKER`         | While developing, the Worker to talk to: `local` (the dev server) or `prod` (`https://reader-api.rinn7e.com`). | `local`                             |
| `VITE_PROXY_URL` | The feed proxy, for the feeds a page cannot read directly (CORS). Wins over `WORKER`.                          | `/proxy` (the dev server)           |
| `VITE_SYNC_URL`  | The sync server.                                                                                               | `<VITE_PROXY_URL>/sync`, or `/sync` |

### How Sync Works

The words of the key go through PBKDF2 on the device to give three things: the key that encrypts what is synced (AES-GCM, after gzip), a write token, and the address of the box on the server, which is the SHA-256 of the token. So the server can check that a writer has the key without keeping anything secret, and never sees the key itself.

What is synced is a snapshot: the feeds followed and removed, the folders and the folder of each feed, when each article was marked read or unread (not the articles: each device reads the feeds from the web), the profile, the settings of the account and the reading settings of each kind of device (each with when it changed) and, for each device under a random id, its name, its kind, the layout of its panels and the settings it keeps for itself. Two snapshots merge with nothing to settle, the later change winning; a write that lost a race to another device is refused by version, merged with the other one, and sent again. Syncing runs a moment after each change, every few minutes, and when the page comes back.

### Project Docs

- [Code Convention](../../doc/code-convention.md): design principles and style rules.
- [Storage Migration](doc/storage-migration.md): how stored data and the sync box change format without losing anything.
- [Agent Notes](../../AGENTS.md): a map of the code, for people and agents alike.

## Credits

The words of the sync key are the large word list of the [Electronic Frontier Foundation](https://www.eff.org/dice), under CC BY 3.0 US.
