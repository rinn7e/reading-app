# Reading App

A monorepo of free reading apps that share one reader: the same panels, reading settings, themes and sync, whatever you read. Everything stays on your device, with no account and no server of ours holding your data.

| App                                                                | Folder                       | State                             |
| ------------------------------------------------------------------ | ---------------------------- | --------------------------------- |
| RSS Reader, a web app                                              | `app/rss-reader-web/`        | Ready (described below)           |
| Its feed proxy and sync server, a Cloudflare Worker                | `app/rss-reader-worker/`     | Ready, not deployed yet           |
| Ebook reader, a desktop app                                        | `app/ebook-reader/`          | Planned (an empty folder for now) |
| Reader mode, a browser extension that opens any page in the reader | `app/reader-mode-extension/` | Planned (an empty folder for now) |

Code the apps share goes into packages in `package/`, starting with the reader UI once a second app needs it.

## RSS Reader

A free RSS reader that runs in your browser. Your feeds and what you have read stay on your device.

### Features

- **Follow feeds**: paste the address of a feed (RSS 2.0, RSS 1.0, Atom or JSON Feed) or of a site, which is followed to the feed its page points to.
- **Read**: all articles, the unread ones or one feed, newest first, and the whole article in the reader when the feed gives it (sanitized: no scripts, styles or frames), with a link to the original. Reading an article marks it read; mark one or all on screen read or unread.
- **Copy an article**: the copy button of the reader copies the whole article, its title, link and text in paragraphs (and the formatted article where the clipboard takes it).
- **Themes**: the Theme tab of the settings (the gear of the top bar) picks a color theme for the whole page, Plain (white or black), Solarized (Solarized Light and Dark) or One (One Light and One Dark Pro), as the presets of the Claude Desktop Theme Tuner tune them, each light, dark or following the system.
- **Read your way**: the Aa button of the reader sets the size of the text, the space between lines, the width of the column, its position (a slider from the left edge to the right one, in the middle by default, for a screen that is not straight ahead of you; a double click or the reset button beside it centres it; focus mode keeps its own, "Position (focus)"), a sans or serif font, and one sentence per line (each sentence of a paragraph on a line of its own behind a dot, a wide gap between paragraphs, to see at a glance where a sentence starts and ends), kept on this device. Links in an article are blue.
- **Your layout, on a desktop**: the page is made of panels (feeds, articles, reader). The icons of the top bar show and hide them. To move a panel, drag it by its header onto another panel, which shows where it goes (or drag its icon in the top bar onto another icon, or use Alt with an arrow key on the icon); drag the line between two panels to resize them. The lock of the top bar keeps the layout as it is: while it is on, no panel moves or resizes. Focus (its button in the top bar) gives the whole page to the reader: the other panels turn into floating panels, closed at first, that their icons drop over the reader from its side (a click outside or Escape closes them; picking a feed brings out its articles, and picking an article puts them away); the button again puts them back in their places. The gear of the top bar opens the settings, a dialog with a tab each for the theme, sync, and importing and exporting your feeds as OPML; the reading settings float over the page (their button or a click outside closes them); adding a feed (the + of the Feeds panel) and removing one open a dialog. On a phone the layout is fixed: feeds, then articles, then the reader, with a Back button.
- **Kept on your device**: feeds and articles live in IndexedDB in your browser. A feed is read again when the page opens, once it is older than 15 minutes, or with Refresh.
- **Move your feeds**: import an OPML file from another reader (NetNewsWire: File, Export Subscriptions) and export yours.
- **Safe with feeds written by strangers**: titles and summaries are shown as plain text, the content of an article only through DOMPurify, and only http and https links are kept.
- **Links to where you are**: the address of the page follows what is on screen (`?feed=...`, `?unread`, `&article=...`), so the back and forward of the browser move between feeds and articles (and on a phone, back from an article to its list), and a reload or a bookmark opens the same place.
- **Sync, with no account**: the Sync tab of the settings (the gear of the top bar) makes a sync key of 6 words (from the word list of the EFF). Type it on another device to share your feeds and what you have read. Everything is encrypted on the device with the key before it leaves, so the sync server only keeps a sealed box it cannot open, and nobody can recover a lost key. Syncing runs a moment after each change, every few minutes, and when the page comes back. Google Drive, the other way to sync, is not set up yet.

### How sync works

The words of the key go through PBKDF2 (on the device) to give three things: the key that encrypts what is synced (AES-GCM, after gzip), a write token, and the address of the box on the server, which is the SHA-256 of the token. So the server can check that a writer has the key without keeping anything secret, and never sees the key itself. What is synced is a snapshot: the feeds followed and removed, and when each article was marked read or unread (not the articles: each device reads the feeds from the web). Two snapshots merge with nothing to settle, the later change winning; a write that lost a race to another device is refused by version, merged with the other one, and sent again. The server is the same Cloudflare Worker as the proxy, with its boxes in D1; while developing, the dev server plays it, its boxes in memory.

### Why a proxy

A web page may read a feed of another site only when that site sends a CORS header, and most feeds do not. The reader fetches each feed directly first, and through a small proxy when the browser blocks it. The proxy is a Cloudflare Worker (`app/rss-reader-worker/`), free for a small community: it sees which feed addresses are fetched, nothing else. While developing, the dev server plays the proxy.

## Development

The monorepo is a pnpm workspace: each folder of `app/` and `package/` with a `package.json` is a package, with its own scripts, and the root runs them all.

```
app/
  rss-reader-web/          the RSS reader, a web app (Vite, React, react-tea-cup)
  rss-reader-worker/       its feed proxy and sync server, a Cloudflare Worker
  ebook-reader/            the ebook reader, a desktop app (planned, empty)
  reader-mode-extension/   the reader mode browser extension (planned, empty)
package/                   shared packages (none yet)
```

```bash
pnpm install
pnpm dev
```

Before calling a change done (each runs in every package):

```bash
pnpm run check
pnpm run lint
pnpm run format:check
pnpm test
```

`pnpm run build` writes the site to `app/rss-reader-web/dist/`, with relative paths so it works under a GitHub Pages subpath.

## Deploying

1. The sync database: `pnpm dlx wrangler d1 create rss-reader-sync`, put its id in the `[[d1_databases]]` part of `app/rss-reader-worker/wrangler.toml` (and uncomment it), then create its table with `pnpm dlx wrangler d1 execute rss-reader-sync --remote --file app/rss-reader-worker/schema.sql`. Without it the proxy still works, and sync answers that it is not set up.
2. The proxy and sync server: `pnpm run deploy` in `app/rss-reader-worker/`, with the sites of the reader in `ALLOWED_ORIGINS`. Add a rate limiting rule for the Worker in the Cloudflare dashboard.
3. The site: build with `VITE_PROXY_URL=https://<worker>.<account>.workers.dev pnpm run build` (sync goes to `<that>/sync`, or set `VITE_SYNC_URL`), and publish `app/rss-reader-web/dist/` on GitHub Pages.

GitHub Pages serves a private repository only on a paid plan, and every project site of one account shares the origin `<account>.github.io` (and so its storage): a GitHub organization of its own gives the reader its own origin for free.

## License

[MIT](LICENSE): use, change and share the code however you like. The words of the sync key are the large word list of the [Electronic Frontier Foundation](https://www.eff.org/dice), under CC BY 3.0 US.
