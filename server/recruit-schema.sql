CREATE TABLE IF NOT EXISTS recruit_profiles (
  recipient_id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS recruit_copies (
  id TEXT PRIMARY KEY,
  recipient_id TEXT NOT NULL,
  site TEXT NOT NULL CHECK (site IN ('goyong24','daangn')),
  day TEXT NOT NULL,
  copied_at TEXT NOT NULL,
  copied_by TEXT NOT NULL,
  UNIQUE (recipient_id, site, day)
);
CREATE INDEX IF NOT EXISTS recruit_copies_recipient ON recruit_copies(recipient_id, day);
