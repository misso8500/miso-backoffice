CREATE TABLE IF NOT EXISTS payroll_months (
  month TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payroll_settings (
  year INTEGER PRIMARY KEY,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payroll_worker_profiles (
  worker_key TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payroll_requests (
  id TEXT PRIMARY KEY,
  month TEXT NOT NULL,
  worker_key TEXT NOT NULL,
  worker_name TEXT NOT NULL,
  item TEXT NOT NULL,
  amount INTEGER,
  note TEXT NOT NULL,
  source_memo_id TEXT,
  status TEXT NOT NULL CHECK(status IN ('requested','applied','checked')),
  requested_by TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  applied_by TEXT,
  applied_at TEXT,
  checked_by TEXT,
  checked_at TEXT,
  version INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS payroll_requests_month ON payroll_requests(month,requested_at);
