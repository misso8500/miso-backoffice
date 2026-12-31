CREATE TABLE IF NOT EXISTS recipients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  operational_name TEXT,
  assigned_backoffice_user_id TEXT,
  birth_date TEXT NOT NULL,
  long_term_care_number TEXT NOT NULL UNIQUE,
  care_grade TEXT NOT NULL,
  phone TEXT,
  address TEXT NOT NULL,
  representative_name TEXT NOT NULL,
  representative_relation TEXT NOT NULL,
  representative_phone TEXT NOT NULL,
  service_type TEXT NOT NULL DEFAULT '방문',
  caregiver_requirements TEXT NOT NULL DEFAULT '',
  reduction_type TEXT NOT NULL DEFAULT '일반',
  related_people TEXT NOT NULL DEFAULT '',
  service_start_date TEXT NOT NULL,
  service_end_date TEXT NOT NULL,
  contract_registered_date TEXT NOT NULL,
  contract_expired_date TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_recipients_contract_expired
  ON recipients(contract_expired_date ASC);

ALTER TABLE recipients ADD COLUMN IF NOT EXISTS operational_name TEXT;
ALTER TABLE recipients ADD COLUMN IF NOT EXISTS service_type TEXT NOT NULL DEFAULT '방문';
ALTER TABLE recipients ADD COLUMN IF NOT EXISTS caregiver_requirements TEXT NOT NULL DEFAULT '';
ALTER TABLE recipients ADD COLUMN IF NOT EXISTS reduction_type TEXT NOT NULL DEFAULT '일반';
ALTER TABLE recipients ADD COLUMN IF NOT EXISTS related_people TEXT NOT NULL DEFAULT '';
ALTER TABLE recipients ADD COLUMN IF NOT EXISTS assigned_backoffice_user_id TEXT;

CREATE TABLE IF NOT EXISTS backoffice_users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  birth_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS backoffice_sessions (
  device_id TEXT PRIMARY KEY,
  device_name TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES backoffice_users(id),
  last_seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recipient_contract_events (
  id TEXT PRIMARY KEY,
  recipient_id TEXT NOT NULL,
  type TEXT NOT NULL,
  documents_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  service_start_date TEXT,
  service_end_date TEXT,
  contract_registered_date TEXT,
  contract_expired_date TEXT,
  memo TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (recipient_id) REFERENCES recipients(id)
);

CREATE INDEX IF NOT EXISTS idx_recipient_contract_events_recipient
  ON recipient_contract_events(recipient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS employment_contracts (
  id TEXT PRIMARY KEY,
  worker_name TEXT NOT NULL,
  worker_birth_date TEXT NOT NULL,
  resident_registration_number TEXT NOT NULL DEFAULT '',
  worker_phone TEXT,
  primary_bank TEXT NOT NULL DEFAULT '',
  bank_account_number TEXT NOT NULL DEFAULT '',
  worker_address TEXT NOT NULL,
  job_title TEXT NOT NULL,
  employment_type TEXT NOT NULL,
  workplace_type TEXT NOT NULL DEFAULT 'office',
  workplace TEXT NOT NULL,
  contract_start_date TEXT NOT NULL,
  contract_end_date TEXT,
  work_days TEXT NOT NULL,
  work_start_time TEXT NOT NULL,
  work_end_time TEXT NOT NULL,
  break_minutes INTEGER NOT NULL DEFAULT 0,
  wage_type TEXT NOT NULL,
  wage_amount INTEGER NOT NULL,
  non_taxable_vehicle_allowance INTEGER NOT NULL DEFAULT 0,
  non_taxable_meal_allowance INTEGER NOT NULL DEFAULT 0,
  taxable_extra_pay INTEGER NOT NULL DEFAULT 0,
  allowance_memo TEXT,
  payment_date TEXT NOT NULL,
  insurance_status TEXT NOT NULL,
  memo TEXT,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_employment_contracts_start_date
  ON employment_contracts(contract_start_date DESC, worker_name ASC);

CREATE TABLE IF NOT EXISTS employment_contract_recipient_assignments (
  employment_contract_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (employment_contract_id, recipient_id),
  FOREIGN KEY (employment_contract_id) REFERENCES employment_contracts(id) ON DELETE CASCADE,
  FOREIGN KEY (recipient_id) REFERENCES recipients(id)
);

CREATE INDEX IF NOT EXISTS idx_employment_assignments_recipient
  ON employment_contract_recipient_assignments(recipient_id);

CREATE TABLE IF NOT EXISTS employment_insurance_snapshots (
  id TEXT PRIMARY KEY,
  employment_contract_id TEXT NOT NULL,
  status TEXT NOT NULL,
  effective_start_date TEXT NOT NULL,
  effective_end_date TEXT,
  weekly_hours INTEGER NOT NULL DEFAULT 0,
  memo TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (employment_contract_id) REFERENCES employment_contracts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_employment_insurance_snapshots_contract
  ON employment_insurance_snapshots(employment_contract_id, effective_start_date DESC);

CREATE TABLE IF NOT EXISTS employment_contract_terms (
  id TEXT PRIMARY KEY,
  employment_contract_id TEXT NOT NULL,
  wage_type TEXT NOT NULL,
  wage_amount INTEGER NOT NULL,
  non_taxable_meal_allowance INTEGER NOT NULL DEFAULT 0,
  non_taxable_vehicle_allowance INTEGER NOT NULL DEFAULT 0,
  other_non_taxable_pay INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (employment_contract_id) REFERENCES employment_contracts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_employment_contract_terms_contract
  ON employment_contract_terms(employment_contract_id, created_at ASC);

-- Business data is served by our authenticated server using the database owner.
-- Supabase public/ordinary authenticated clients must not read these tables directly.
ALTER TABLE recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE backoffice_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE backoffice_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipient_contract_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE employment_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE employment_contract_recipient_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE employment_insurance_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE employment_contract_terms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE recipients FROM anon, authenticated;
REVOKE ALL ON TABLE backoffice_users FROM anon, authenticated;
REVOKE ALL ON TABLE backoffice_sessions FROM anon, authenticated;
REVOKE ALL ON TABLE recipient_contract_events FROM anon, authenticated;
REVOKE ALL ON TABLE employment_contracts FROM anon, authenticated;
REVOKE ALL ON TABLE employment_contract_recipient_assignments FROM anon, authenticated;
REVOKE ALL ON TABLE employment_insurance_snapshots FROM anon, authenticated;
REVOKE ALL ON TABLE employment_contract_terms FROM anon, authenticated;

-- Optional rich work conditions; NULL preserves legacy contract interpretation.
ALTER TABLE employment_contracts ADD COLUMN IF NOT EXISTS work_conditions JSONB;

-- Recipients may be saved before their detailed registration is complete.
ALTER TABLE recipients ADD COLUMN IF NOT EXISTS is_draft BOOLEAN NOT NULL DEFAULT FALSE;

-- Name-only employment entries are distinct from completed contracts.
ALTER TABLE employment_contracts ADD COLUMN IF NOT EXISTS is_draft BOOLEAN NOT NULL DEFAULT FALSE;

-- Store Drive references only, never image binaries or service account credentials.
CREATE TABLE IF NOT EXISTS recipient_documents (
  recipient_id TEXT PRIMARY KEY REFERENCES recipients(id),
  folder_id TEXT NOT NULL UNIQUE,
  payload JSONB NOT NULL,
  version TEXT NOT NULL
);
ALTER TABLE recipient_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE recipient_documents FROM anon, authenticated;

ALTER TABLE recipients ADD COLUMN IF NOT EXISTS medical_history TEXT NOT NULL DEFAULT '';
ALTER TABLE recipients ADD COLUMN IF NOT EXISTS contract_schedule TEXT NOT NULL DEFAULT '';

-- Immutable care-plan revisions, attributed only to a verified application user.
CREATE TABLE IF NOT EXISTS recipient_plans (
  id TEXT PRIMARY KEY, recipient_id TEXT NOT NULL REFERENCES recipients(id), revision INTEGER NOT NULL,
  payload JSONB NOT NULL, effective_date TEXT, change_reason TEXT NOT NULL, change_kind TEXT NOT NULL,
  source_revision INTEGER, author_id TEXT, author_name TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE(recipient_id, revision)
);
CREATE INDEX IF NOT EXISTS idx_recipient_plans_date ON recipient_plans(recipient_id, effective_date DESC, revision DESC);
ALTER TABLE recipient_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE recipient_plans FROM anon, authenticated;

-- Half-year execution schedules; existing memo records remain unclassified.
ALTER TABLE recipient_plans ADD COLUMN IF NOT EXISTS plan_id TEXT;
ALTER TABLE recipient_plans ADD COLUMN IF NOT EXISTS schedule JSONB;
CREATE INDEX IF NOT EXISTS idx_recipient_plan_logical ON recipient_plans(recipient_id, plan_id, revision DESC);

-- Shared work hub (WH-001); accessible only through the authenticated server.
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

ALTER TABLE work_tasks ADD COLUMN IF NOT EXISTS roster_assignee_id TEXT REFERENCES work_assignees(id);
ALTER TABLE work_tasks ADD COLUMN IF NOT EXISTS completed_at TEXT;
CREATE TABLE IF NOT EXISTS work_plans (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES work_tasks(id),
  assignee_id TEXT NOT NULL REFERENCES work_assignees(id),
  work_date TEXT NOT NULL,
  period TEXT NOT NULL CHECK(period IN ('morning','afternoon','unknown')),
  snapshot TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('planned','cancelled')),
  version INTEGER NOT NULL,
  created_by TEXT NOT NULL REFERENCES work_members(id),
  updated_by TEXT NOT NULL REFERENCES work_members(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_work_plan_active ON work_plans(task_id,assignee_id,work_date) WHERE status='planned';
CREATE INDEX IF NOT EXISTS idx_work_plan_day ON work_plans(work_date,assignee_id);
CREATE TABLE IF NOT EXISTS work_executions (
  id TEXT PRIMARY KEY,
  task_id TEXT REFERENCES work_tasks(id),
  plan_id TEXT REFERENCES work_plans(id),
  assignee_id TEXT NOT NULL REFERENCES work_assignees(id),
  work_date TEXT NOT NULL,
  period TEXT NOT NULL CHECK(period IN ('morning','afternoon','unknown')),
  content TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('recorded','voided')),
  version INTEGER NOT NULL,
  created_by TEXT NOT NULL REFERENCES work_members(id),
  updated_by TEXT NOT NULL REFERENCES work_members(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_work_execution_plan_active ON work_executions(plan_id,assignee_id) WHERE plan_id IS NOT NULL AND status='recorded';
CREATE INDEX IF NOT EXISTS idx_work_execution_day ON work_executions(work_date,assignee_id);
CREATE TABLE IF NOT EXISTS work_journal_events (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK(entity_type IN ('plan','execution')),
  entity_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  actor_id TEXT NOT NULL REFERENCES work_members(id),
  action TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(entity_type,entity_id,version)
);
ALTER TABLE work_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_members FROM anon, authenticated;
ALTER TABLE work_assignees ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_assignees FROM anon, authenticated;
ALTER TABLE work_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_tasks FROM anon, authenticated;
ALTER TABLE work_task_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_task_events FROM anon, authenticated;
ALTER TABLE work_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_plans FROM anon, authenticated;
ALTER TABLE work_executions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_executions FROM anon, authenticated;
ALTER TABLE work_journal_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_journal_events FROM anon, authenticated;

ALTER TABLE work_categories ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_categories FROM anon, authenticated;

ALTER TABLE work_recurrence_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_recurrence_rules FROM anon, authenticated;

ALTER TABLE work_recurrence_instances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_recurrence_instances FROM anon, authenticated;

ALTER TABLE staff_record_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE staff_record_profiles FROM anon, authenticated;

ALTER TABLE staff_record_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE staff_record_documents FROM anon, authenticated;

ALTER TABLE staff_leave_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE staff_leave_accounts FROM anon, authenticated;

ALTER TABLE staff_leave_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE staff_leave_plans FROM anon, authenticated;

ALTER TABLE staff_record_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE staff_record_events FROM anon, authenticated;

ALTER TABLE staff_record_events ADD COLUMN IF NOT EXISTS actor_id TEXT REFERENCES work_members(id);
UPDATE staff_record_events SET actor_id=owner_id WHERE actor_id IS NULL;

ALTER TABLE work_visit_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_visit_tasks FROM anon, authenticated;

ALTER TABLE recipient_service_pauses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON recipient_service_pauses FROM anon, authenticated;

ALTER TABLE work_visit_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_visit_holds FROM anon, authenticated;

ALTER TABLE recipient_service_pause_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON recipient_service_pause_events FROM anon, authenticated;
ALTER TABLE work_map_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_map_templates FROM anon, authenticated;
ALTER TABLE work_map_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_map_runs FROM anon, authenticated;
ALTER TABLE recipient_service_months ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON recipient_service_months FROM anon, authenticated;

ALTER TABLE recipient_service_rounding ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON recipient_service_rounding FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS copay_months (
  month TEXT PRIMARY KEY,
  version INTEGER NOT NULL DEFAULT 0,
  payload TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS copay_events (
  id TEXT PRIMARY KEY,
  month TEXT NOT NULL REFERENCES copay_months(month),
  version INTEGER NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(month,version)
);
ALTER TABLE public.copay_months ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.copay_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.copay_months FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.copay_events FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS recipient_service_calendars (
  month TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(month,recipient_id,version)
);
ALTER TABLE recipient_service_calendars ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON recipient_service_calendars FROM PUBLIC, anon, authenticated;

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
ALTER TABLE work_manual_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_manual_records FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS work_calendar_reviews (
  month TEXT NOT NULL,
  seq INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY(month,seq)
);
ALTER TABLE work_calendar_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_calendar_reviews FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS work_rfid_coverage (
  month TEXT NOT NULL,
  version INTEGER NOT NULL,
  through_time TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(month,version)
);
ALTER TABLE work_rfid_coverage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_rfid_coverage FROM PUBLIC, anon, authenticated;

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
ALTER TABLE work_rfid_imports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_rfid_imports FROM PUBLIC, anon, authenticated;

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
ALTER TABLE work_rfid_recipient_replacements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_rfid_recipient_replacements FROM PUBLIC, anon, authenticated;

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
ALTER TABLE work_rfid_sources ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_rfid_sources FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS work_rfid_months (
  month TEXT NOT NULL,
  recipient_id TEXT NOT NULL REFERENCES recipients(id),
  payload TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(month,recipient_id)
);
ALTER TABLE work_rfid_months ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_rfid_months FROM anon, authenticated;
CREATE TABLE IF NOT EXISTS work_rfid_checked_days (
  month TEXT NOT NULL,
  date TEXT NOT NULL,
  checked_by TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  PRIMARY KEY(month,date)
);
ALTER TABLE work_rfid_checked_days ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_rfid_checked_days FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS recipient_deletions (
  recipient_id TEXT PRIMARY KEY REFERENCES recipients(id),
  deleted_at TEXT NOT NULL
);
ALTER TABLE recipient_deletions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON recipient_deletions FROM anon, authenticated;
INSERT INTO recipient_deletions(recipient_id,deleted_at)
SELECT r.id,MAX(e.created_at)
FROM recipients r JOIN recipient_contract_events e ON e.recipient_id=r.id AND e.type='deactivated'
WHERE r.enabled=FALSE AND NOT EXISTS (
  SELECT 1 FROM recipient_contract_events newer WHERE newer.recipient_id=r.id
  AND newer.type IN ('restored','recontracted') AND newer.created_at>=e.created_at
)
GROUP BY r.id
ON CONFLICT(recipient_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS work_prospects (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS work_prospect_events (
  id TEXT PRIMARY KEY,
  prospect_id TEXT NOT NULL REFERENCES work_prospects(id),
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES work_members(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_work_prospect_events ON work_prospect_events(prospect_id,created_at,id);

ALTER TABLE work_prospects ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_prospects FROM anon, authenticated;
ALTER TABLE work_prospect_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_prospect_events FROM anon, authenticated;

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
ALTER TABLE schedule_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE schedule_changes FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS schedule_change_shares (
  id TEXT PRIMARY KEY,
  month TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  change_ids TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES work_members(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_schedule_change_shares_month ON schedule_change_shares(month,recipient_id,created_at,id);
ALTER TABLE schedule_change_shares ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE schedule_change_shares FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS work_institution_contacts (
 id TEXT PRIMARY KEY,payload TEXT NOT NULL,version INTEGER NOT NULL,
 updated_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS work_institution_template_settings (
 id TEXT PRIMARY KEY,payload TEXT NOT NULL,version INTEGER NOT NULL,
 updated_by TEXT NOT NULL,updated_at TEXT NOT NULL
);

ALTER TABLE work_institution_contacts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_institution_contacts FROM anon, authenticated;
ALTER TABLE work_institution_template_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_institution_template_settings FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS work_staff_counseling (
 id TEXT PRIMARY KEY,employee_contract_id TEXT NOT NULL REFERENCES employment_contracts(id),
 consultation_date TEXT NOT NULL,payload TEXT NOT NULL,version INTEGER NOT NULL,
 created_by TEXT NOT NULL,updated_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_staff_counseling_employee ON work_staff_counseling(employee_contract_id,consultation_date DESC);
CREATE TABLE IF NOT EXISTS work_staff_counseling_events (
 id TEXT PRIMARY KEY,counseling_id TEXT NOT NULL REFERENCES work_staff_counseling(id),
 version INTEGER NOT NULL,kind TEXT NOT NULL,payload TEXT NOT NULL,
 actor_id TEXT NOT NULL,actor_name TEXT NOT NULL,created_at TEXT NOT NULL,
 UNIQUE(counseling_id,version)
);

ALTER TABLE work_staff_counseling ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_staff_counseling FROM anon, authenticated;
ALTER TABLE work_staff_counseling_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_staff_counseling_events FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS recipient_service_workers (
 month TEXT NOT NULL,recipient_id TEXT NOT NULL REFERENCES recipients(id),
 payload TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,
 PRIMARY KEY(month,recipient_id)
);
ALTER TABLE recipient_service_workers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE recipient_service_workers FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS recipient_plan_imports (
 source_key TEXT PRIMARY KEY,recipient_id TEXT NOT NULL REFERENCES recipients(id),
 plan_id TEXT NOT NULL,source_hash TEXT NOT NULL,source_payload TEXT NOT NULL,updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recipient_plan_imports_person ON recipient_plan_imports(recipient_id);

ALTER TABLE recipient_plan_imports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE recipient_plan_imports FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS work_quick_memos (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, related_name TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT 'unclassified', author_id TEXT NOT NULL REFERENCES work_members(id),
  author_name TEXT NOT NULL, created_at TEXT NOT NULL, closed_at TEXT, closed_by_name TEXT, deleted_at TEXT,
  task_id TEXT REFERENCES work_tasks(id),
  due_date TEXT, due_kind TEXT, assignee_id TEXT, inbox_item_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_work_quick_memos_open ON work_quick_memos(created_at DESC,id DESC) WHERE closed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_work_quick_memos_closed ON work_quick_memos(closed_at DESC,id DESC) WHERE closed_at IS NOT NULL;
ALTER TABLE work_quick_memos ADD COLUMN IF NOT EXISTS related_name TEXT NOT NULL DEFAULT '';
ALTER TABLE work_quick_memos ADD COLUMN IF NOT EXISTS deleted_at TEXT;
ALTER TABLE work_quick_memos ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'unclassified';
ALTER TABLE work_quick_memos ADD COLUMN IF NOT EXISTS due_date TEXT;
ALTER TABLE work_quick_memos ADD COLUMN IF NOT EXISTS due_kind TEXT;
ALTER TABLE work_quick_memos ADD COLUMN IF NOT EXISTS assignee_id TEXT;
ALTER TABLE work_quick_memos ADD COLUMN IF NOT EXISTS inbox_item_id TEXT;
ALTER TABLE work_quick_memos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_quick_memos FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS payroll_months (
  month TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
ALTER TABLE payroll_months ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE payroll_months FROM anon, authenticated;
CREATE TABLE IF NOT EXISTS payroll_settings (
  year INTEGER PRIMARY KEY,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
ALTER TABLE payroll_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE payroll_settings FROM anon, authenticated;
CREATE TABLE IF NOT EXISTS payroll_worker_profiles (
  worker_key TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
ALTER TABLE payroll_worker_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE payroll_worker_profiles FROM anon, authenticated;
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
ALTER TABLE payroll_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE payroll_requests FROM PUBLIC, anon, authenticated;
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
ALTER TABLE recruit_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE recruit_profiles FROM PUBLIC, anon, authenticated;
ALTER TABLE recruit_copies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE recruit_copies FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS staff_directory_profiles (
  id TEXT PRIMARY KEY,
  anchor_contract_id TEXT UNIQUE REFERENCES employment_contracts(id),
  payload TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
ALTER TABLE staff_directory_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE staff_directory_profiles FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS staff_directory_discarded_contracts (
  contract_id TEXT PRIMARY KEY REFERENCES employment_contracts(id) ON DELETE CASCADE
);
ALTER TABLE staff_directory_discarded_contracts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE staff_directory_discarded_contracts FROM anon, authenticated;

-- 요양보호사 법정의무교육 (docs/staff-training.md)
CREATE TABLE IF NOT EXISTS staff_training_years (
  year INTEGER PRIMARY KEY,
  payload TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
ALTER TABLE staff_training_years ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_training_years FROM anon, authenticated;
CREATE TABLE IF NOT EXISTS staff_training_records (
  year INTEGER NOT NULL,
  worker_key TEXT NOT NULL,
  payload TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(year,worker_key)
);
ALTER TABLE staff_training_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_training_records FROM anon, authenticated;
CREATE TABLE IF NOT EXISTS staff_training_sessions (
  id TEXT PRIMARY KEY,
  year INTEGER NOT NULL,
  payload TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
ALTER TABLE staff_training_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_training_sessions FROM anon, authenticated;
CREATE TABLE IF NOT EXISTS staff_training_credentials (
  worker_key TEXT PRIMARY KEY,
  site TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
ALTER TABLE staff_training_credentials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_training_credentials FROM anon, authenticated;
CREATE TABLE IF NOT EXISTS staff_training_credential_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  worker_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  created_at TEXT NOT NULL
);
ALTER TABLE staff_training_credential_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON staff_training_credential_events FROM anon, authenticated;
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
ALTER TABLE recipient_periodic_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE recipient_periodic_checks FROM anon, authenticated;
CREATE TABLE IF NOT EXISTS recipient_periodic_meetings (
  year INTEGER NOT NULL,
  half INTEGER NOT NULL,
  payload TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(year,half)
);
ALTER TABLE recipient_periodic_meetings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE recipient_periodic_meetings FROM anon, authenticated;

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
  status TEXT NOT NULL DEFAULT 'unreviewed' CHECK(status IN ('unreviewed','no_deadline','scheduled','dismissed')),
  reviewed_by TEXT,
  reviewed_at TEXT,
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  dismissed_reason TEXT,
  dismissed_rule TEXT,
  dismissed_rule_id TEXT
);
ALTER TABLE inbox_items ADD COLUMN IF NOT EXISTS dismissed_reason TEXT;
ALTER TABLE inbox_items ADD COLUMN IF NOT EXISTS dismissed_rule TEXT;
ALTER TABLE inbox_items ADD COLUMN IF NOT EXISTS dismissed_rule_id TEXT;
ALTER TABLE inbox_items DROP CONSTRAINT IF EXISTS inbox_items_status_check;
ALTER TABLE inbox_items ADD CONSTRAINT inbox_items_status_check CHECK(status IN ('unreviewed','no_deadline','scheduled','dismissed'));
CREATE INDEX IF NOT EXISTS idx_inbox_items_status ON inbox_items(status,received_at DESC);
CREATE TABLE IF NOT EXISTS inbox_attachments (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES inbox_items(id),
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  content BYTEA,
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
ALTER TABLE inbox_senders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE inbox_senders FROM anon, authenticated;
ALTER TABLE inbox_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE inbox_items FROM anon, authenticated;
ALTER TABLE inbox_attachments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE inbox_attachments FROM anon, authenticated;
ALTER TABLE inbox_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE inbox_runs FROM anon, authenticated;
CREATE TABLE IF NOT EXISTS inbox_filters (
  id TEXT PRIMARY KEY,
  field TEXT NOT NULL CHECK(field IN ('subject','sender')),
  pattern TEXT NOT NULL,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
INSERT INTO inbox_filters(id,field,pattern,created_at) VALUES('filter-ad','subject','(광고)','2026-12-14T00:00:00.000Z') ON CONFLICT(id) DO NOTHING;
ALTER TABLE inbox_filters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE inbox_filters FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS work_claim_imports (
  month TEXT NOT NULL,
  version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY(month,version)
);
ALTER TABLE work_claim_imports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_claim_imports FROM PUBLIC, anon, authenticated;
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
ALTER TABLE work_manager_rfid_imports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_manager_rfid_imports FROM PUBLIC, anon, authenticated;
ALTER TABLE work_claim_prep_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_claim_prep_notes FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS work_claim_prep_checks (
  month TEXT NOT NULL,
  item_key TEXT NOT NULL,
  done_on TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(month,item_key)
);
ALTER TABLE work_claim_prep_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_claim_prep_checks FROM PUBLIC, anon, authenticated;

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
ALTER TABLE recipient_owner_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON recipient_owner_events FROM PUBLIC, anon, authenticated;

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
ALTER TABLE service_assignment_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON service_assignment_events FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS service_change_memos (
  recipient_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  basis TEXT NOT NULL,
  memo_id TEXT NOT NULL UNIQUE REFERENCES work_quick_memos(id) DEFERRABLE INITIALLY DEFERRED,
  manual INTEGER NOT NULL DEFAULT 0,
  retired INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(recipient_id,kind,basis)
);
ALTER TABLE service_change_memos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON service_change_memos FROM PUBLIC, anon, authenticated;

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
ALTER TABLE work_manual_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_manual_revisions FROM PUBLIC, anon, authenticated;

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
ALTER TABLE work_memo_transfers DROP CONSTRAINT IF EXISTS work_memo_transfers_destination_check;
ALTER TABLE work_memo_transfers ADD CONSTRAINT work_memo_transfers_destination_check CHECK(destination IN ('task','journal','rfid','payroll'));
ALTER TABLE work_memo_transfers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_memo_transfers FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS work_duty_checks (
  month TEXT NOT NULL,
  duty TEXT NOT NULL,
  ref TEXT NOT NULL DEFAULT '',
  done_at TEXT NOT NULL,
  done_by TEXT NOT NULL,
  PRIMARY KEY(month,duty,ref)
);
ALTER TABLE work_duty_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_duty_checks FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS work_quick_memo_dismissals (
  memo_id TEXT PRIMARY KEY REFERENCES work_quick_memos(id),
  reason TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
ALTER TABLE work_quick_memo_dismissals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON work_quick_memo_dismissals FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS care_year_settings (
  year TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  version INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
ALTER TABLE care_year_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON care_year_settings FROM PUBLIC, anon, authenticated;

-- 확인대장(수급자·보호자 서명 공용 대장). server/sign-ledger-schema.sql과 같다.
CREATE TABLE IF NOT EXISTS work_sign_ledgers (
 id TEXT PRIMARY KEY,title TEXT NOT NULL,payload TEXT NOT NULL,version INTEGER NOT NULL,
 created_by TEXT NOT NULL,updated_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sign_ledgers_updated ON work_sign_ledgers(updated_at DESC);
ALTER TABLE work_sign_ledgers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE work_sign_ledgers FROM anon, authenticated;
