<h1 align="center">R7E RSS Reader Worker</h1>

<p align="center">
  The feed proxy of the <a href="../rss-reader-web/">R7E RSS Reader</a>, the book route of the web release of the <a href="../ebook-reader/">R7E Ebook Reader</a>, and the sync server of both, a Cloudflare Worker.
</p>

A web page may read a feed of another site only when that site allows it (CORS), and most feeds do not. So the reader fetches each feed directly first, and through this small proxy when the browser blocks it. The same Worker is the sync server, which keeps one sealed box per sync key and app that it cannot open. It runs on the free plan of Cloudflare, enough for a small community.

## Features

- **Feed Proxy**: Answers only the sites in `ALLOWED_ORIGINS`, fetches only public http and https addresses, passes back only feeds, and caches each feed 10 minutes. It sees which feed addresses are fetched, nothing else.
- **Book Route**: `GET /book?url=<address>` streams an EPUB book to the web release of the R7E Ebook Reader, which a page cannot read from most sites (CORS). It answers only the sites in `ALLOWED_ORIGINS`, fetches only public `https` addresses on the usual port, also at each redirect, refuses a book over 100 MB before any byte when its server says its size and cuts it off past 100 MB when it does not, and checks its first bytes (a zip whose first entry is the stored `mimetype`, `application/epub+zip`) before it passes anything on. Nothing is kept: the body is streamed through, never read whole, never cached (`Cache-Control: no-store`, and its own fetch with `cache: 'no-store'`) and never written to D1. A refusal that means the link no longer gives the book (404, 410, 451, not an EPUB, a redirect to an address refused) is marked `X-Book-Dead`, and the size of the book is `X-Book-Size`, as the client of the routes reads them (`reader-ui/web/worker`).
- **Version**: `/version` answers the release and commit deployed (`VERSION` and `COMMIT`, set by `pnpm run deploy`), shown in the About section of the settings of the reader.
- **Sync Server**: Under `/sync/<id>`, keeps one sealed box per sync key and app in Cloudflare D1 (each app derives the address with a salt of its own), stored by version so a write that lost a race is refused and merged again. Delete account deletes the box and keeps its address as deleted (`deleted_boxes`, no data), answered with 410 Gone, so no device of the key makes the account again: each one that gets it logs out and clears itself. The id is the SHA-256 of the write token of the key, so the server checks writers without keeping anything secret. See [how sync works](../rss-reader-web/README.md#how-sync-works).

---

## Development

While developing, the dev servers of the R7E RSS Reader and the R7E Ebook Reader run the same sync handler (`src/sync.ts`) with its boxes in memory, the one of the R7E RSS Reader plays the proxy too, and the one of the web release of the R7E Ebook Reader runs the book route (`src/book.ts`), so there is nothing to deploy to try it. To try the Worker itself, `pnpm exec wrangler dev --local` runs it on this computer with a local D1 (create its tables once with `pnpm exec wrangler d1 execute rss-reader-sync --local --file schema.sql`).

| Command           | Output                                                            |
| :---------------- | :---------------------------------------------------------------- |
| `pnpm test`       | The tests of the proxy guard, the book route and the sync server. |
| `pnpm run deploy` | Deploys the Worker (`wrangler deploy`).                           |

### Deploy

Each push to `master` that changes this folder deploys the Worker (`.github/workflows/worker.yml`): after its checks and tests pass, it creates the sync table if missing and runs `wrangler deploy`. It can also be run by hand from the Actions tab (Worker, Run workflow). It signs in with two settings of the repository:

| Setting                          | Kind     | Value                                               |
| :------------------------------- | :------- | :-------------------------------------------------- |
| `RSS_READER_WORKER_DEPLOY_TOKEN` | Secret   | An API token of Cloudflare, made as described below |
| `CLOUDFLARE_ACCOUNT_ID`          | Variable | The id of the Cloudflare account (not a secret)     |

The workflow hands the token to wrangler as `CLOUDFLARE_API_TOKEN`, the name wrangler reads.

Its `pnpm install` also needs the `@rinn7e` packages of GitHub Packages: it logs in with the secret `INSTALL_GITHUB_PACKAGE_TOKEN` of the repository, or the `GITHUB_TOKEN` of the workflow when the package grants this repository read access ([CONTRIBUTING.md](../../CONTRIBUTING.md#installing)).

#### Set Up the Deploy Token

The token expires after a year (30 Nov 2027 for the current one). When it does, the Worker workflow fails to sign in: make a new one the same way, or use Roll on the token page of Cloudflare and save the new value.

1. In the Cloudflare dashboard, open My Profile, API Tokens, then Create Token, and give it a name such as `reading-app GitHub deploy`.
2. Pick the template "Edit Cloudflare Workers".
3. Edit its account policy: keep the account, and add the permission D1 Edit (for the sync table).
4. Edit its zone policy: set the zone to `rinn7e.com` only, and add the permission Zone Read next to Workers Routes Edit (for the custom domain).
5. Set the expiration to 1 year, leave IP filtering empty (the runners of GitHub change address), then Continue to summary. It should list Workers Scripts Edit and D1 Edit for the account, and Workers Routes Edit and Zone Read for `rinn7e.com`.
6. Create Token and copy it: Cloudflare shows it only once.
7. Save it as the secret of the repository, from the clipboard so it never shows (or on GitHub: Settings, Secrets and variables, Actions, New repository secret):

   ```bash
   pbpaste | gh secret set RSS_READER_WORKER_DEPLOY_TOKEN --repo rinn7e/reading-app
   ```

8. The account id, once: `gh variable set CLOUDFLARE_ACCOUNT_ID --repo rinn7e/reading-app --body <account id>` (the id is in the URL of the dashboard, or in `pnpm exec wrangler whoami`).
9. Check it: run the Worker workflow from the Actions tab, and look for `reader-api.rinn7e.com (custom domain)` in its deploy step.

#### Deploy by Hand

[Wrangler](https://developers.cloudflare.com/workers/wrangler/) is the command line tool of Cloudflare for Workers: it uploads the code, creates the D1 database and runs SQL on it. To deploy by hand, from this folder, log in once with `pnpm exec wrangler login` (it opens Cloudflare in the browser to approve it), then run `pnpm run deploy`. Only these scopes are needed, so the login can be limited to them:

```bash
pnpm exec wrangler login --scopes account:read user:read workers:write workers_scripts:write workers_routes:write workers_tail:read d1:write zone:read ssl_certs:write
```

To set it up on another account:

1. Create the sync database: `pnpm exec wrangler d1 create rss-reader-sync`, put its id in the `[[d1_databases]]` part of `wrangler.toml`, then create its tables with `pnpm exec wrangler d1 execute rss-reader-sync --remote --file schema.sql`. Without it the proxy still works, and sync answers that it is not set up.
2. Set `routes` in `wrangler.toml` to a domain of your own, and the sites of the reader in `ALLOWED_ORIGINS`, then deploy with `pnpm run deploy`.
3. Add a rate limiting rule for that domain in the Cloudflare dashboard (Security, Security rules).
4. Build the reader with the address of the Worker in `VITE_PROXY_URL` (see its [environment variables](../rss-reader-web/README.md#environment-variables)).

## Hosting

What runs where, for the published reader:

| Part                                     | Where                                                                                                        |
| :--------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| The site (`reader.rinn7e.com`)           | GitHub Pages, published by `.github/workflows/pages.yml`                                                     |
| The Worker `rss-reader-proxy`            | `https://reader-api.rinn7e.com`, a custom domain of the Worker, no `workers.dev` address                     |
| The D1 database `rss-reader-sync`        | Cloudflare D1, region APAC, tables `boxes` and `deleted_boxes` (`schema.sql`, run on every deploy)           |
| The rate limiting rule                   | Zone `rinn7e.com`: 50 requests per 10 seconds per IP to `reader-api.rinn7e.com`, then blocked for 10 seconds |
| The address of the Worker, for the build | The repository variable `VITE_PROXY_URL`                                                                     |

### Costs

Everything runs on free plans, and none of them can bill:

- The Cloudflare account is on the Workers Free plan, with no card needed for it. Past its limits (100,000 requests a day for Workers, and the daily row limits and 5 GB of D1), requests fail until the next day instead of being charged.
- The rate limiting rule is the one rule the Free plan of a zone includes. It also keeps a single visitor from using up the daily limit for everyone.
- GitHub Pages is free for a public repository.

Moving the account to the Workers Paid plan would turn on billing by usage, so keep it on Free unless the reader outgrows it.
