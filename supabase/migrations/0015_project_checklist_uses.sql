CREATE TABLE IF NOT EXISTS public.global_project_checklist_uses (
  id text PRIMARY KEY,
  checklist_id text NOT NULL REFERENCES public.global_project_checklists(id) ON DELETE CASCADE,
  user_id text REFERENCES public.users(id) ON DELETE SET NULL,
  user_name text NOT NULL,
  name text NOT NULL DEFAULT '',
  items_json text NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','completed')),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_checklist_uses_history ON public.global_project_checklist_uses(checklist_id,status,created_at);
ALTER TABLE public.global_project_checklist_uses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.global_project_checklist_uses FROM anon,authenticated;
