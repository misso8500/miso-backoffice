CREATE TABLE IF NOT EXISTS work_manager_rfid_imports (
  month TEXT NOT NULL,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  file_name TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(month,version)
);

CREATE TABLE IF NOT EXISTS work_claim_prep_notes (
  month TEXT NOT NULL,
  item_key TEXT NOT NULL,
  reason TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(month,item_key)
);

CREATE TABLE IF NOT EXISTS work_claim_prep_checks (
  month TEXT NOT NULL,
  item_key TEXT NOT NULL,
  done_on TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(month,item_key)
);
