ALTER TABLE public.global_projects ADD COLUMN IF NOT EXISTS project_number text;
CREATE UNIQUE INDEX IF NOT EXISTS idx_global_projects_number ON public.global_projects(project_number) WHERE project_number IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.global_project_checklists (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES public.global_projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  items_json text NOT NULL DEFAULT '[]',
  created_by text REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_global_project_checklists_project ON public.global_project_checklists(project_id,created_at);

CREATE TABLE IF NOT EXISTS public.personal_project_checklists (
  id text PRIMARY KEY,
  owner_user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  source_project_id text REFERENCES public.global_projects(id) ON DELETE SET NULL,
  source_project_title text,
  name text NOT NULL,
  items_json text NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_personal_project_checklists_owner ON public.personal_project_checklists(owner_user_id,source_project_id,created_at);

CREATE TABLE IF NOT EXISTS public.global_project_notebooks (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES public.global_projects(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_by text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_global_project_notebooks_project ON public.global_project_notebooks(project_id,created_at);

ALTER TABLE public.global_project_notes ADD COLUMN IF NOT EXISTS notebook_id text REFERENCES public.global_project_notebooks(id) ON DELETE SET NULL;

ALTER TABLE public.global_project_checklists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_project_checklists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.global_project_notebooks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.global_project_checklists,public.personal_project_checklists,public.global_project_notebooks FROM anon,authenticated;
