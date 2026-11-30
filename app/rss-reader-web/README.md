# RSS Reader

A free RSS reader that runs in your browser. Your feeds and what you have read stay on your device, with no account.

## Run it

From the root of the repository:

```bash
pnpm install
pnpm dev
```

The dev server also plays the feed proxy (`/proxy?url=`) and the sync server (`/sync/`), so everything works locally. `pnpm run build` writes the site to `dist/`, with relative paths so it works under any path, such as a GitHub Pages subpath.

## Features

- **Follow feeds**: paste the address of a feed (RSS 2.0, RSS 1.0, Atom or JSON Feed) or of a site, which is followed to the feed its page points to.
- **Read**: all articles, the unread ones or one feed, newest first, and the whole article in the reader when the feed gives it (sanitized: no scripts, styles or frames), with a link to the original. Reading an article marks it read; mark one or all on screen read or unread.
- **Copy an article**: the copy button of the reader copies the whole article, its title, link and text in paragraphs (and the formatted article where the clipboard takes it).
- **Themes**: the Theme tab of the settings (the gear of the top bar) picks a color theme for the whole page, Plain (white or black), Solarized (Solarized Light and Dark) or One (One Light and One Dark Pro), each light, dark or following the system.
- **Read your way**: the Aa button of the reader sets the size of the text, the space between lines, the width of the column, its position (a slider from the left edge to the right one, for a screen that is not straight ahead of you; focus mode keeps its own), a sans or serif font, and one sentence per line (each sentence of a paragraph on a line of its own behind a dot, to see at a glance where a sentence starts and ends), kept on this device.
- **Your layout, on a desktop**: the page is made of panels (feeds, articles, reader). The icons of the top bar show and hide them; drag a panel by its header (or its icon) onto another to move it, and the line between two panels to resize them. The lock of the top bar keeps the layout as it is. Focus gives the whole page to the reader, and the other panels float over it from their icons until you leave focus. On a phone the layout is fixed: feeds, then articles, then the reader, with a Back button.
- **Kept on your device**: feeds and articles live in IndexedDB in your browser. A feed is read again when the page opens, once it is older than 15 minutes, or with Refresh.
- **Move your feeds**: import an OPML file from another reader (NetNewsWire: File, Export Subscriptions) and export yours, from the settings.
- **Safe with feeds written by strangers**: titles and summaries are shown as plain text, the content of an article only through DOMPurify, and only http and https links are kept.
- **Links to where you are**: the address of the page follows what is on screen (`?feed=...`, `?unread`, `&article=...`), so the back and forward of the browser move between feeds and articles, and a reload or a bookmark opens the same place.
- **Sync, with no account**: the Sync tab of the settings makes a sync key of 6 words. Type it on another device to share your feeds and what you have read. Everything is encrypted on the device with the key before it leaves, so the sync server only keeps a sealed box it cannot open, and nobody can recover a lost key. Google Drive, the other way to sync, is not set up yet.

## How sync works

The words of the key (from the large word list of the EFF) go through PBKDF2 on the device to give three things: the key that encrypts what is synced (AES-GCM, after gzip), a write token, and the address of the box on the server, which is the SHA-256 of the token. So the server can check that a writer has the key without keeping anything secret, and never sees the key itself.

What is synced is a snapshot: the feeds followed and removed, and when each article was marked read or unread (not the articles: each device reads the feeds from the web). Two snapshots merge with nothing to settle, the later change winning; a write that lost a race to another device is refused by version, merged with the other one, and sent again. Syncing runs a moment after each change, every few minutes, and when the page comes back.

The server is the Cloudflare Worker of [`app/rss-reader-worker`](../rss-reader-worker/), which is also the feed proxy.

## Publish it

Build with the address of the deployed Worker, so the published site has its proxy and sync server:

```bash
VITE_PROXY_URL=https://<worker>.<account>.workers.dev pnpm run build
```

Sync then goes to `<that>/sync` (or set `VITE_SYNC_URL`). Publish `dist/` on any static host, such as GitHub Pages.

## Credits

The words of the sync key are the large word list of the [Electronic Frontier Foundation](https://www.eff.org/dice), under CC BY 3.0 US.
