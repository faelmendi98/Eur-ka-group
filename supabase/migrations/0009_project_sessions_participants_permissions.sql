ALTER TABLE public.global_project_permissions
  ADD COLUMN IF NOT EXISTS can_import integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS can_export integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS can_move integer NOT NULL DEFAULT 0;

ALTER TABLE public.global_project_sessions
  ADD COLUMN IF NOT EXISTS session_type text NOT NULL DEFAULT 'session',
  ADD COLUMN IF NOT EXISTS participant_ids text NOT NULL DEFAULT '[]';
