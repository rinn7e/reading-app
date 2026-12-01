-- The tables of the sync server (`src/sync.ts`, `d1Store`): one sealed box
-- per sync key, and the addresses whose account was deleted. Every
-- statement is safe to run again: each deploy runs this file
-- (`.github/workflows/worker.yml`), which creates what is missing; by hand,
-- `pnpm exec wrangler d1 execute rss-reader-sync --remote --file schema.sql`
CREATE TABLE IF NOT EXISTS boxes (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- An account deleted (Delete account): its address only, with no data, so
-- no device of the key makes a box there again (the server answers 410)
CREATE TABLE IF NOT EXISTS deleted_boxes (
  id TEXT PRIMARY KEY,
  deleted_at INTEGER NOT NULL
);
