<h1 align="center">RSS Reader Worker</h1>

<p align="center">
  The feed proxy and sync server of the <a href="../rss-reader-web/">RSS Reader</a>, a Cloudflare Worker.
</p>

A web page may read a feed of another site only when that site allows it (CORS), and most feeds do not. So the reader fetches each feed directly first, and through this small proxy when the browser blocks it. The same Worker is the sync server, which keeps one sealed box per sync key that it cannot open. It runs on the free plan of Cloudflare, enough for a small community.

## Features

- **Feed Proxy**: Answers only the sites in `ALLOWED_ORIGINS`, fetches only public http and https addresses, passes back only feeds, and caches each feed 10 minutes. It sees which feed addresses are fetched, nothing else.
- **Sync Server**: Under `/sync/<id>`, keeps one sealed box per sync key in Cloudflare D1, stored by version so a write that lost a race is refused and merged again. The id is the SHA-256 of the write token of the key, so the server checks writers without keeping anything secret. See [how sync works](../rss-reader-web/README.md#how-sync-works).

---

## Development

While developing, the dev server of the reader runs the same sync handler (`src/sync.ts`) with its boxes in memory, and plays the proxy too, so there is nothing to deploy to try it.

| Command           | Output                                            |
| :---------------- | :------------------------------------------------ |
| `pnpm test`       | The tests of the proxy guard and the sync server. |
| `pnpm run deploy` | Deploys the Worker (`wrangler deploy`).           |

### Deploy

From this folder:

The Worker runs at `https://reader-api.rinn7e.com`, a custom domain in the zone of `rinn7e.com` (`wrangler.toml`). To deploy a change, log in once with `pnpm dlx wrangler login`, then run `pnpm run deploy`.

To set it up on another account:

1. Create the sync database: `pnpm dlx wrangler d1 create rss-reader-sync`, put its id in the `[[d1_databases]]` part of `wrangler.toml`, then create its table with `pnpm dlx wrangler d1 execute rss-reader-sync --remote --file schema.sql`. Without it the proxy still works, and sync answers that it is not set up.
2. Set `routes` in `wrangler.toml` to a domain of your own, and the sites of the reader in `ALLOWED_ORIGINS`, then deploy with `pnpm run deploy`.
3. Add a rate limiting rule for that domain in the Cloudflare dashboard.
4. Build the reader with the address of the Worker in `VITE_PROXY_URL` (see its [environment variables](../rss-reader-web/README.md#environment-variables)).
