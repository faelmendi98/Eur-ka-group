CREATE TABLE global_project_folders (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES global_projects(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES global_project_folders(id) ON DELETE SET NULL,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX idx_global_project_folders_location
  ON global_project_folders(project_id,ifnull(parent_id,''),name COLLATE NOCASE);
CREATE INDEX idx_global_project_folders_project
  ON global_project_folders(project_id,parent_id,name);

ALTER TABLE global_project_task_documents
  ADD COLUMN folder_id TEXT REFERENCES global_project_folders(id) ON DELETE SET NULL;
ALTER TABLE global_project_session_documents
  ADD COLUMN folder_id TEXT REFERENCES global_project_folders(id) ON DELETE SET NULL;

CREATE TABLE global_project_documents (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES global_projects(id) ON DELETE CASCADE,
  folder_id TEXT REFERENCES global_project_folders(id) ON DELETE SET NULL,
  source_kind TEXT NOT NULL DEFAULT 'project' CHECK (source_kind IN ('project','task','session')),
  source_id TEXT,
  source_project_id TEXT REFERENCES global_projects(id) ON DELETE SET NULL,
  uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  original_name TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 20971520),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_global_project_documents_location
  ON global_project_documents(project_id,folder_id,created_at);
CREATE INDEX idx_global_project_documents_source
  ON global_project_documents(source_kind,source_id,project_id);

INSERT INTO global_project_documents
  (id,project_id,source_kind,source_id,source_project_id,uploaded_by,original_name,storage_key,mime_type,size_bytes,created_at)
SELECT id,project_id,'task',task_id,project_id,uploaded_by,original_name,storage_key,mime_type,size_bytes,created_at
FROM global_project_task_documents;

INSERT INTO global_project_documents
  (id,project_id,source_kind,source_id,source_project_id,uploaded_by,original_name,storage_key,mime_type,size_bytes,created_at)
SELECT id,project_id,'session',session_id,project_id,uploaded_by,original_name,storage_key,mime_type,size_bytes,created_at
FROM global_project_session_documents;
