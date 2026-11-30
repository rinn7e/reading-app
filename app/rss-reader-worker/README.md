# RSS Reader Worker

The feed proxy and sync server of the [RSS reader](../rss-reader-web/), a Cloudflare Worker, free for a small community.

## Why a proxy

A web page may read a feed of another site only when that site sends a CORS header, and most feeds do not. The reader fetches each feed directly first, and through this proxy when the browser blocks it. The proxy answers only the sites in `ALLOWED_ORIGINS`, fetches only public http and https addresses, passes back only feeds, and caches each feed 10 minutes. It sees which feed addresses are fetched, nothing else.

## The sync server

Under `/sync/<id>` it keeps one sealed box per sync key, in Cloudflare D1. The reader encrypts the box with the key before sending it, so the server cannot open it; the id is the SHA-256 of the write token of the key, so the server checks writers without keeping anything secret. See [how sync works](../rss-reader-web/README.md#how-sync-works).

While developing, the dev server of the reader runs the same sync handler (`src/sync.ts`) with its boxes in memory, so there is nothing to deploy to try it.

## Deploy

From this folder:

1. Create the sync database: `pnpm dlx wrangler d1 create rss-reader-sync`, put its id in the `[[d1_databases]]` part of `wrangler.toml` (and uncomment it), then create its table with `pnpm dlx wrangler d1 execute rss-reader-sync --remote --file schema.sql`. Without it the proxy still works, and sync answers that it is not set up.
2. Deploy: `pnpm run deploy`, with the sites of the reader in `ALLOWED_ORIGINS` (`wrangler.toml`).
3. Add a rate limiting rule for the Worker in the Cloudflare dashboard.
4. Build the reader with the address of the Worker (see [publish it](../rss-reader-web/README.md#publish-it)).
