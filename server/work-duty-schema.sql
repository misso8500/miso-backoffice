CREATE TABLE IF NOT EXISTS work_duty_checks (
  month TEXT NOT NULL,
  duty TEXT NOT NULL,
  ref TEXT NOT NULL DEFAULT '',
  done_at TEXT NOT NULL,
  done_by TEXT NOT NULL,
  PRIMARY KEY(month,duty,ref)
);
CREATE TABLE IF NOT EXISTS work_quick_memo_dismissals (
  memo_id TEXT PRIMARY KEY REFERENCES work_quick_memos(id),
  reason TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
