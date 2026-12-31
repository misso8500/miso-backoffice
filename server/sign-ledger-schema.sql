CREATE TABLE IF NOT EXISTS work_sign_ledgers (
 id TEXT PRIMARY KEY,title TEXT NOT NULL,payload TEXT NOT NULL,version INTEGER NOT NULL,
 created_by TEXT NOT NULL,updated_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sign_ledgers_updated ON work_sign_ledgers(updated_at DESC);
