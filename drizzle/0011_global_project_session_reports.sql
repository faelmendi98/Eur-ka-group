ALTER TABLE global_project_sessions ADD COLUMN report_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE global_project_sessions ADD COLUMN report_status TEXT NOT NULL DEFAULT 'draft' CHECK (report_status IN ('draft','submitted','validated'));
ALTER TABLE global_project_sessions ADD COLUMN report_author_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE global_project_sessions ADD COLUMN report_submitted_at TEXT;
ALTER TABLE global_project_sessions ADD COLUMN report_validated_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE global_project_sessions ADD COLUMN report_validated_at TEXT;

CREATE TABLE global_project_session_documents (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES global_projects(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES global_project_sessions(id) ON DELETE CASCADE,
  uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  original_name TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 20971520),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_global_project_session_documents_session
  ON global_project_session_documents(session_id,created_at);
