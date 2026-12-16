ALTER TABLE public.global_projects
  ADD COLUMN IF NOT EXISTS is_example integer NOT NULL DEFAULT 0;

ALTER TABLE public.global_project_permissions
  ALTER COLUMN can_modify DROP DEFAULT,
  ALTER COLUMN can_delete DROP DEFAULT,
  ALTER COLUMN can_modify TYPE integer USING CASE WHEN can_modify THEN 1 ELSE 0 END,
  ALTER COLUMN can_delete TYPE integer USING CASE WHEN can_delete THEN 1 ELSE 0 END,
  ALTER COLUMN can_modify SET DEFAULT 0,
  ALTER COLUMN can_delete SET DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.global_project_specifications (
  project_id text PRIMARY KEY REFERENCES public.global_projects(id) ON DELETE CASCADE,
  content_json text NOT NULL,
  locked integer NOT NULL DEFAULT 0,
  locked_by text REFERENCES public.users(id),
  updated_by text REFERENCES public.users(id),
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE public.global_project_specifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.global_project_specifications FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.global_typography_settings (
  setting_key text PRIMARY KEY,
  value_json text NOT NULL,
  updated_by text REFERENCES public.users(id),
  updated_at text NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE public.global_typography_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.global_typography_settings FROM anon, authenticated;
