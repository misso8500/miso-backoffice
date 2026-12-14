CREATE TABLE IF NOT EXISTS inbox_senders (
  id TEXT PRIMARY KEY,
  pattern TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS inbox_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN ('mail','notice')),
  source_key TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  sender TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  link_url TEXT,
  received_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unreviewed' CHECK(status IN ('unreviewed','no_deadline','scheduled')),
  reviewed_by TEXT,
  reviewed_at TEXT,
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_inbox_items_status ON inbox_items(status,received_at DESC);
CREATE TABLE IF NOT EXISTS inbox_attachments (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES inbox_items(id),
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  content BLOB,
  skipped_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_inbox_attachments_item ON inbox_attachments(item_id);
CREATE TABLE IF NOT EXISTS inbox_runs (
  source TEXT PRIMARY KEY CHECK(source IN ('mail','notices','digest')),
  cursor TEXT,
  last_success_at TEXT,
  last_failure_at TEXT,
  last_error TEXT
);
