ALTER TABLE public.global_project_tasks
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'todo';


ALTER TABLE public.global_project_notes
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'todo';

CREATE TABLE IF NOT EXISTS public.global_project_permissions (
  project_id text NOT NULL REFERENCES public.global_projects(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  can_modify boolean NOT NULL DEFAULT false,
  can_delete boolean NOT NULL DEFAULT false,
  PRIMARY KEY (project_id, user_id)
);

ALTER TABLE public.global_project_permissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.global_project_permissions FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.global_project_sessions (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES public.global_projects(id) ON DELETE CASCADE,
  title text NOT NULL,
  objective text NOT NULL DEFAULT '',
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','held','cancelled')),
  created_by text NOT NULL REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.global_project_time_entries (
  id text PRIMARY KEY,
  project_id text NOT NULL REFERENCES public.global_projects(id) ON DELETE CASCADE,
  session_id text REFERENCES public.global_project_sessions(id) ON DELETE CASCADE,
  task_id text REFERENCES public.global_project_tasks(id) ON DELETE SET NULL,
  subject text NOT NULL,
  person_id text NOT NULL REFERENCES public.users(id),
  minutes integer NOT NULL CHECK (minutes > 0),
  started_at timestamptz NOT NULL,
  ended_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.global_project_overview_preferences (
  project_id text NOT NULL REFERENCES public.global_projects(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  widget_order text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id,user_id)
);

ALTER TABLE public.global_project_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.global_project_time_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.global_project_overview_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.global_project_sessions, public.global_project_time_entries, public.global_project_overview_preferences FROM anon, authenticated;
