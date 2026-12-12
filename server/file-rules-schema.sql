CREATE TABLE IF NOT EXISTS work_file_naming_rules (
 id TEXT PRIMARY KEY,payload TEXT NOT NULL,version INTEGER NOT NULL,
 updated_by TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS work_file_naming_rule_events (
 id TEXT PRIMARY KEY,rule_id TEXT NOT NULL,action TEXT NOT NULL,payload TEXT NOT NULL,
 actor TEXT NOT NULL,created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_work_file_naming_rule_events ON work_file_naming_rule_events(rule_id,created_at,id);
CREATE TABLE IF NOT EXISTS work_file_inbox_targets (
 file_id TEXT PRIMARY KEY,target_type TEXT NOT NULL,person_id TEXT NOT NULL,version INTEGER NOT NULL,
 updated_by TEXT NOT NULL,updated_at TEXT NOT NULL
);
