ALTER TABLE global_project_permissions ADD COLUMN can_import INTEGER NOT NULL DEFAULT 0;
ALTER TABLE global_project_permissions ADD COLUMN can_export INTEGER NOT NULL DEFAULT 0;
ALTER TABLE global_project_permissions ADD COLUMN can_move INTEGER NOT NULL DEFAULT 0;

ALTER TABLE global_project_sessions ADD COLUMN session_type TEXT NOT NULL DEFAULT 'session';
ALTER TABLE global_project_sessions ADD COLUMN participant_ids TEXT NOT NULL DEFAULT '[]';
