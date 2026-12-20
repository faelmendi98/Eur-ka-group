CREATE TABLE global_project_checklist_uses (
  id TEXT PRIMARY KEY,
  checklist_id TEXT NOT NULL REFERENCES global_project_checklists(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  user_name TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  items_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','completed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX idx_checklist_uses_history ON global_project_checklist_uses(checklist_id,status,created_at);
