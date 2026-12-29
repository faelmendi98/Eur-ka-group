CREATE TABLE item_engagement_preferences (
  user_id TEXT NOT NULL, project_id TEXT NOT NULL, item_kind TEXT NOT NULL, item_id TEXT NOT NULL,
  subscribed INTEGER NOT NULL CHECK (subscribed IN (0,1)),
  pinned INTEGER NOT NULL CHECK (pinned IN (0,1)),
  PRIMARY KEY (user_id,project_id,item_kind,item_id)
);
CREATE INDEX item_engagement_subscribers ON item_engagement_preferences (project_id,item_kind,item_id,subscribed);
CREATE TABLE item_engagement_events (
  event_id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL, item_kind TEXT NOT NULL, item_id TEXT NOT NULL,
  actor_id TEXT NOT NULL, event_type TEXT NOT NULL, message TEXT NOT NULL, available_at TEXT NOT NULL,
  cancelled INTEGER NOT NULL DEFAULT 0 CHECK (cancelled IN (0,1))
);
CREATE TABLE item_engagement_notifications (
  event_id TEXT NOT NULL REFERENCES item_engagement_events(event_id), user_id TEXT NOT NULL, read_at TEXT,
  PRIMARY KEY (event_id,user_id)
);
CREATE INDEX item_engagement_notifications_user ON item_engagement_notifications (user_id,event_id);
ALTER TABLE item_engagement_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_engagement_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_engagement_notifications ENABLE ROW LEVEL SECURITY;
