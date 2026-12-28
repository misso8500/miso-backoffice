CREATE TABLE IF NOT EXISTS work_memo_transfers (
  id TEXT PRIMARY KEY,
  memo_id TEXT NOT NULL REFERENCES work_quick_memos(id),
  destination TEXT NOT NULL CHECK(destination IN ('task','journal','rfid','payroll')),
  target TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  undone_at TEXT,
  undone_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS work_memo_transfers_live ON work_memo_transfers(memo_id) WHERE undone_at IS NULL;
