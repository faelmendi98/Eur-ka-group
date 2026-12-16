ALTER TABLE public.global_project_sessions
  ADD COLUMN IF NOT EXISTS report_json text NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS report_status text NOT NULL DEFAULT 'draft'
    CHECK (report_status IN ('draft','submitted','validated')),
  ADD COLUMN IF NOT EXISTS report_author_id text REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS report_submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS report_validated_by text REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS report_validated_at timestamptz;

CREATE TABLE IF NOT EXISTS public.global_project_session_documents (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES public.global_projects(id) ON DELETE CASCADE,
  session_id text NOT NULL REFERENCES public.global_project_sessions(id) ON DELETE CASCADE,
  uploaded_by text REFERENCES public.users(id) ON DELETE SET NULL,
  original_name text NOT NULL,
  storage_key text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 20971520),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_global_project_session_documents_session
  ON public.global_project_session_documents(session_id,created_at);

ALTER TABLE public.global_project_session_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.global_project_session_documents FROM anon, authenticated;
