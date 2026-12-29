CREATE TABLE item_engagement_task_deadline_versions (
  task_id TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL
);
CREATE TABLE item_engagement_task_deadline_reads (
  user_id TEXT NOT NULL, project_id TEXT NOT NULL, task_id TEXT NOT NULL,
  due_at TEXT NOT NULL, revision INTEGER NOT NULL, read_at TEXT NOT NULL,
  PRIMARY KEY (user_id,project_id,task_id,due_at,revision)
);
ALTER TABLE item_engagement_task_deadline_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE item_engagement_task_deadline_reads ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION item_deadline_task_revision() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' OR OLD.due_at IS DISTINCT FROM NEW.due_at OR OLD.project_id<>NEW.project_id THEN
    INSERT INTO item_engagement_task_deadline_versions (task_id,revision) VALUES (NEW.id,1)
    ON CONFLICT(task_id) DO UPDATE SET revision=item_engagement_task_deadline_versions.revision+1;
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER item_deadline_task_revision AFTER INSERT OR UPDATE OF due_at,project_id ON global_project_tasks
FOR EACH ROW EXECUTE FUNCTION item_deadline_task_revision();
REVOKE ALL ON FUNCTION item_deadline_task_revision() FROM PUBLIC, anon, authenticated;
