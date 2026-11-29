-- The table of the sync server (`worker/sync.ts`, `d1Store`): one sealed box
-- per sync key. Create it once with
-- `pnpm dlx wrangler d1 execute rss-reader-sync --remote --file worker/schema.sql`
CREATE TABLE IF NOT EXISTS boxes (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
