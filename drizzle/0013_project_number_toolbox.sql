ALTER TABLE global_projects ADD COLUMN project_number TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_global_projects_number ON global_projects(project_number) WHERE project_number IS NOT NULL;

CREATE TABLE global_project_checklists (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES global_projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  items_json TEXT NOT NULL DEFAULT '[]',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_global_project_checklists_project ON global_project_checklists(project_id,created_at);

CREATE TABLE personal_project_checklists (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_project_id TEXT REFERENCES global_projects(id) ON DELETE SET NULL,
  source_project_title TEXT,
  name TEXT NOT NULL,
  items_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_personal_project_checklists_owner ON personal_project_checklists(owner_user_id,source_project_id,created_at);

CREATE TABLE global_project_notebooks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES global_projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_global_project_notebooks_project ON global_project_notebooks(project_id,created_at);

ALTER TABLE global_project_notes ADD COLUMN notebook_id TEXT REFERENCES global_project_notebooks(id) ON DELETE SET NULL;
