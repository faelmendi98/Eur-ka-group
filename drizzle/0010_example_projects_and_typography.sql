ALTER TABLE global_projects ADD COLUMN is_example INTEGER NOT NULL DEFAULT 0;

CREATE TABLE global_project_specifications (
  project_id TEXT PRIMARY KEY REFERENCES global_projects(id) ON DELETE CASCADE,
  content_json TEXT NOT NULL,
  locked INTEGER NOT NULL DEFAULT 0,
  locked_by TEXT REFERENCES users(id),
  updated_by TEXT REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE global_typography_settings (
  setting_key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_by TEXT REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
