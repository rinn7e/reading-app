# Agent notes

RSS Reader is a free RSS reader that runs in the browser: feeds and read state stay on the device (IndexedDB), with no account. Follow [`doc/code-convention.md`](doc/code-convention.md).

- Install: `pnpm install`. `pnpm dev` serves the app, and also answers `/proxy?url=` for feeds a page cannot read (CORS), as the Worker does once deployed (`vite.config.ts`).
- The page is one TEA program (`src/type.ts`, `src/update.ts`, `src/view.tsx`, mounted in `src/program.tsx`): feeds on the left (`Selection`: all, unread, one feed), articles on the right (`visibleArticles`). Side effects are `Cmd`s; state changes are pure (`mergeFetched`, `update`), tested in `test/update.test.ts`.
- Feeds (`src/common/feed/`): `parseFeed` reads RSS 2.0, RSS 1.0, Atom and JSON Feed with `DOMParser`, as plain text with only http and https links (`safeUrl`); `loadFeed` fetches directly, then through the proxy on a blocked request (`fetchText`), and follows a site address to its feed (`discoverFeeds`); `parseOpml` and `toOpml` move subscriptions.
- Storage (`src/storage/db.ts`): IndexedDB through `idb`, stores `feeds` (by `url`) and `articles` (by `id`, indexed by `feedUrl`), records decoded with the io-ts codecs of `src/common/type/feed.ts`. A feed keeps its 200 newest articles.
- The proxy (`worker/`): a Cloudflare Worker that answers only `ALLOWED_ORIGINS`, fetches only public http and https addresses (`targetOf`), passes back only feeds (`isFeedLike`), and caches each feed 10 minutes. Not deployed yet.
- Planned: sync between devices (an end-to-end encrypted sync key through the Worker, or the user's own Google Drive app folder). The design of the page is plain for now; a fuller design comes later.
- Before calling a change done: `pnpm run check`, `pnpm run lint`, `pnpm run format:check`, `pnpm test`.
