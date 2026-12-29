CREATE TABLE shared_boards (
  project_id TEXT NOT NULL REFERENCES global_projects(id),
  id TEXT NOT NULL,
  source_board_id TEXT NOT NULL,
  browser_id TEXT NOT NULL,
  import_key TEXT NOT NULL,
  import_json TEXT NOT NULL,
  content_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0,1)),
  lock_owner TEXT,
  lock_token TEXT,
  lock_expires_at BIGINT,
  PRIMARY KEY (project_id, id),
  UNIQUE (project_id, import_key),
  UNIQUE (project_id, browser_id, source_board_id),
  CHECK ((lock_owner IS NULL AND lock_token IS NULL AND lock_expires_at IS NULL)
      OR (lock_owner IS NOT NULL AND lock_token IS NOT NULL AND lock_expires_at IS NOT NULL))
);

ALTER TABLE public.shared_boards ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shared_boards FROM anon, authenticated;
