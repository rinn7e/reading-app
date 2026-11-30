-- The table of the sync server (`src/sync.ts`, `d1Store`): one sealed box
-- per sync key. Create it once with
-- `pnpm exec wrangler d1 execute rss-reader-sync --remote --file schema.sql`
CREATE TABLE IF NOT EXISTS boxes (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
