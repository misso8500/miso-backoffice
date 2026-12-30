CREATE TABLE IF NOT EXISTS schedule_changes (
  id TEXT PRIMARY KEY,
  month TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  date TEXT NOT NULL,
  kind TEXT NOT NULL,
  before_visit TEXT,
  after_visit TEXT,
  target_id TEXT,
  reason TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES work_members(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_schedule_changes_month ON schedule_changes(month,recipient_id,created_at,id);

CREATE TABLE IF NOT EXISTS schedule_change_shares (
  id TEXT PRIMARY KEY,
  month TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  change_ids TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES work_members(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_schedule_change_shares_month ON schedule_change_shares(month,recipient_id,created_at,id);
