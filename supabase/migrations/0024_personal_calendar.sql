CREATE TABLE personal_calendar_events (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL,
  start_time TEXT,
  repeat_rule TEXT NOT NULL CHECK (repeat_rule IN ('none','1d','2d','3d','4d','5d','6d','1w','2w','1m')),
  until_date TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_personal_calendar_user ON personal_calendar_events(user_id,start_date);
ALTER TABLE personal_calendar_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON personal_calendar_events FROM anon, authenticated;
