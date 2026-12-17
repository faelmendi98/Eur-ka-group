CREATE TABLE IF NOT EXISTS public.global_project_folders (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES public.global_projects(id) ON DELETE CASCADE,
  parent_id text REFERENCES public.global_project_folders(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  created_by text REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_global_project_folders_location
  ON public.global_project_folders(project_id,COALESCE(parent_id,''),lower(name));
CREATE INDEX IF NOT EXISTS idx_global_project_folders_project
  ON public.global_project_folders(project_id,parent_id,name);

ALTER TABLE public.global_project_task_documents
  ADD COLUMN IF NOT EXISTS folder_id text REFERENCES public.global_project_folders(id) ON DELETE SET NULL;
ALTER TABLE public.global_project_session_documents
  ADD COLUMN IF NOT EXISTS folder_id text REFERENCES public.global_project_folders(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.global_project_documents (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES public.global_projects(id) ON DELETE CASCADE,
  folder_id text REFERENCES public.global_project_folders(id) ON DELETE SET NULL,
  source_kind text NOT NULL DEFAULT 'project' CHECK (source_kind IN ('project','task','session')),
  source_id text,
  source_project_id text REFERENCES public.global_projects(id) ON DELETE SET NULL,
  uploaded_by text REFERENCES public.users(id) ON DELETE SET NULL,
  original_name text NOT NULL,
  storage_key text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 20971520),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_global_project_documents_location
  ON public.global_project_documents(project_id,folder_id,created_at);
CREATE INDEX IF NOT EXISTS idx_global_project_documents_source
  ON public.global_project_documents(source_kind,source_id,project_id);

INSERT INTO public.global_project_documents
  (id,project_id,source_kind,source_id,source_project_id,uploaded_by,original_name,storage_key,mime_type,size_bytes,created_at)
SELECT id,project_id,'task',task_id,project_id,uploaded_by,original_name,storage_key,mime_type,size_bytes,created_at
FROM public.global_project_task_documents
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.global_project_documents
  (id,project_id,source_kind,source_id,source_project_id,uploaded_by,original_name,storage_key,mime_type,size_bytes,created_at)
SELECT id,project_id,'session',session_id,project_id,uploaded_by,original_name,storage_key,mime_type,size_bytes,created_at
FROM public.global_project_session_documents
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.global_project_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.global_project_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.global_project_folders,public.global_project_documents FROM anon,authenticated;
