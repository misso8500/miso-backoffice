CREATE TABLE IF NOT EXISTS work_members (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  auth_id TEXT UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS work_assignees (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS work_tasks (
  id TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES work_members(id),
  assignee_id TEXT REFERENCES work_members(id),
  roster_assignee_id TEXT REFERENCES work_assignees(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  due_date TEXT,
  related TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open','cancelled')),
  completed_at TEXT,
  version INTEGER NOT NULL CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL REFERENCES work_members(id)
);
CREATE INDEX IF NOT EXISTS idx_work_tasks_assignee ON work_tasks(assignee_id, status, created_at);
CREATE TABLE IF NOT EXISTS work_task_events (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES work_tasks(id),
  version INTEGER NOT NULL,
  actor_id TEXT NOT NULL REFERENCES work_members(id),
  kind TEXT NOT NULL CHECK (kind IN ('created','updated','cancelled')),
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(task_id, version)
);

CREATE TABLE IF NOT EXISTS work_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS work_recurrence_rules (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES work_members(id),
  assignee_id TEXT NOT NULL REFERENCES work_assignees(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('monthly','daily')),
  due_day INTEGER NOT NULL,
  include_saturday INTEGER NOT NULL,
  include_sunday INTEGER NOT NULL,
  include_leave INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  start_month TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS work_recurrence_instances (
  rule_id TEXT NOT NULL REFERENCES work_recurrence_rules(id),
  occurrence TEXT NOT NULL,
  task_id TEXT NOT NULL REFERENCES work_tasks(id),
  PRIMARY KEY(rule_id, occurrence),
  UNIQUE(task_id)
);

CREATE TABLE IF NOT EXISTS staff_record_profiles (owner_id TEXT PRIMARY KEY REFERENCES work_members(id), staff_id TEXT NOT NULL UNIQUE REFERENCES work_assignees(id), payload TEXT NOT NULL, version INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS staff_record_documents (owner_id TEXT NOT NULL REFERENCES work_members(id), kind TEXT NOT NULL CHECK(kind IN ('attendance','journal')), period TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('draft','confirmed')), source_hash TEXT NOT NULL, version INTEGER NOT NULL, confirmed_at TEXT, PRIMARY KEY(owner_id,kind,period));
CREATE TABLE IF NOT EXISTS staff_leave_accounts (owner_id TEXT NOT NULL REFERENCES work_members(id), year TEXT NOT NULL, granted REAL NOT NULL, opening_used REAL NOT NULL, version INTEGER NOT NULL, PRIMARY KEY(owner_id,year));
CREATE TABLE IF NOT EXISTS staff_leave_plans (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES work_members(id), year TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('draft','confirmed','used','cancelled')), version INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_staff_leave_owner ON staff_leave_plans(owner_id,year);
CREATE TABLE IF NOT EXISTS staff_record_events (id TEXT PRIMARY KEY, actor_id TEXT REFERENCES work_members(id), owner_id TEXT NOT NULL REFERENCES work_members(id), kind TEXT NOT NULL, record_key TEXT NOT NULL, action TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS work_visit_tasks (
  month TEXT NOT NULL,
  recipient_id TEXT NOT NULL REFERENCES recipients(id),
  task_id TEXT NOT NULL UNIQUE REFERENCES work_tasks(id),
  PRIMARY KEY(month,recipient_id)
);

CREATE TABLE IF NOT EXISTS recipient_service_pauses (
 id TEXT PRIMARY KEY,recipient_id TEXT NOT NULL REFERENCES recipients(id),start_date TEXT NOT NULL,
 expected_return_date TEXT,reason TEXT NOT NULL,returned_date TEXT,version INTEGER NOT NULL,
 created_at TEXT NOT NULL,updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_recipient_active_pause ON recipient_service_pauses(recipient_id) WHERE returned_date IS NULL;
CREATE TABLE IF NOT EXISTS work_visit_holds (
 task_id TEXT NOT NULL REFERENCES work_tasks(id),pause_id TEXT NOT NULL REFERENCES recipient_service_pauses(id),released_at TEXT,
 PRIMARY KEY(task_id,pause_id)
);
CREATE TABLE IF NOT EXISTS recipient_service_pause_events (
 id TEXT PRIMARY KEY,pause_id TEXT NOT NULL REFERENCES recipient_service_pauses(id),actor_id TEXT NOT NULL REFERENCES work_members(id),
 action TEXT NOT NULL,payload TEXT NOT NULL,created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS work_map_templates (id TEXT PRIMARY KEY, payload TEXT NOT NULL, version INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS work_map_runs (id TEXT PRIMARY KEY, run_key TEXT NOT NULL UNIQUE, work_date TEXT NOT NULL, payload TEXT NOT NULL, version INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_work_map_runs_date_id ON work_map_runs(work_date DESC,id);
CREATE TABLE IF NOT EXISTS recipient_service_months (
  month TEXT PRIMARY KEY,
  recipient_ids TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS recipient_service_rounding (
  month TEXT NOT NULL,
  recipient_id TEXT NOT NULL REFERENCES recipients(id),
  payload TEXT NOT NULL,
  version INTEGER NOT NULL,
  PRIMARY KEY(month,recipient_id)
);
CREATE TABLE IF NOT EXISTS recipient_service_calendars (
  month TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(month,recipient_id,version)
);

CREATE TABLE IF NOT EXISTS work_manual_records (
  recipient_id TEXT NOT NULL,
  month TEXT NOT NULL,
  evidence_hash TEXT NOT NULL,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(recipient_id,month,evidence_hash)
);

CREATE TABLE IF NOT EXISTS work_calendar_reviews (
  month TEXT NOT NULL,
  seq INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY(month,seq)
);

CREATE TABLE IF NOT EXISTS work_rfid_coverage (
  month TEXT NOT NULL,
  version INTEGER NOT NULL,
  through_time TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(month,version)
);

CREATE TABLE IF NOT EXISTS work_rfid_imports (
  month TEXT NOT NULL,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  source_hash TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (month, version),
  UNIQUE (month, source_hash)
);

CREATE TABLE IF NOT EXISTS work_rfid_recipient_replacements (
  month TEXT NOT NULL,
  version INTEGER NOT NULL,
  recipient_number TEXT NOT NULL,
  file_name TEXT NOT NULL,
  before_count INTEGER NOT NULL,
  after_count INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (month, version)
);

CREATE TABLE IF NOT EXISTS work_rfid_sources (
  month TEXT NOT NULL,
  version INTEGER NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('worker','realtime')),
  file_name TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (month, version, source)
);

CREATE TABLE IF NOT EXISTS work_rfid_months (
  month TEXT NOT NULL,
  recipient_id TEXT NOT NULL REFERENCES recipients(id),
  payload TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(month,recipient_id)
);
CREATE TABLE IF NOT EXISTS work_rfid_checked_days (
  month TEXT NOT NULL,
  date TEXT NOT NULL,
  checked_by TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  PRIMARY KEY(month,date)
);
CREATE TABLE IF NOT EXISTS recipient_deletions (
  recipient_id TEXT PRIMARY KEY REFERENCES recipients(id),
  deleted_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recipient_service_workers (
 month TEXT NOT NULL,recipient_id TEXT NOT NULL REFERENCES recipients(id),
 payload TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(month,recipient_id)
);

CREATE TABLE IF NOT EXISTS work_quick_memos (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, related_name TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT 'unclassified', author_id TEXT NOT NULL REFERENCES work_members(id),
  author_name TEXT NOT NULL, created_at TEXT NOT NULL, closed_at TEXT, closed_by_name TEXT, deleted_at TEXT,
  task_id TEXT REFERENCES work_tasks(id),
  due_date TEXT, due_kind TEXT, assignee_id TEXT, inbox_item_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_work_quick_memos_open ON work_quick_memos(created_at DESC,id DESC) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_work_quick_memos_closed ON work_quick_memos(closed_at DESC,id DESC) WHERE closed_at IS NOT NULL;

-- 요양보호사 법정의무교육 (docs/staff-training.md)
CREATE TABLE IF NOT EXISTS staff_training_years (
  year INTEGER PRIMARY KEY,
  payload TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS staff_training_records (
  year INTEGER NOT NULL,
  worker_key TEXT NOT NULL,
  payload TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(year,worker_key)
);
CREATE TABLE IF NOT EXISTS staff_training_sessions (
  id TEXT PRIMARY KEY,
  year INTEGER NOT NULL,
  payload TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS staff_training_credentials (
  worker_key TEXT PRIMARY KEY,
  site TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS staff_training_credential_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  worker_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS staff_training_events_user_idx ON staff_training_credential_events(user_id,kind,created_at);
-- 수급자 정기 평가 현황: 롱텀케어에서 실시한 정기 평가의 실시일만 체크한다.
CREATE TABLE IF NOT EXISTS recipient_periodic_checks (
  year INTEGER NOT NULL,
  recipient_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(year,recipient_id)
);
CREATE TABLE IF NOT EXISTS recipient_periodic_meetings (
  year INTEGER NOT NULL,
  half INTEGER NOT NULL,
  payload TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(year,half)
);

CREATE TABLE IF NOT EXISTS work_claim_imports (
  month TEXT NOT NULL,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY(month,version)
);

CREATE TABLE IF NOT EXISTS recipient_owner_events (
  recipient_id TEXT NOT NULL REFERENCES recipients(id),
  seq INTEGER NOT NULL,
  effective_date TEXT NOT NULL,
  previous_id TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(recipient_id,seq)
);

CREATE TABLE IF NOT EXISTS service_assignment_events (
  month TEXT NOT NULL,
  version INTEGER NOT NULL,
  recipient_id TEXT NOT NULL REFERENCES recipients(id),
  source TEXT NOT NULL,
  payload TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(month,version,recipient_id)
);

CREATE TABLE IF NOT EXISTS service_change_memos (
  recipient_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  basis TEXT NOT NULL,
  memo_id TEXT NOT NULL UNIQUE REFERENCES work_quick_memos(id) DEFERRABLE INITIALLY DEFERRED,
  manual INTEGER NOT NULL DEFAULT 0,
  retired INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(recipient_id,kind,basis)
);

CREATE TABLE IF NOT EXISTS work_manual_revisions (
  month TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  evidence_hash TEXT NOT NULL,
  version INTEGER NOT NULL,
  visit TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(month,recipient_id,evidence_hash,version)
);
