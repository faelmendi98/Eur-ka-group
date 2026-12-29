CREATE TABLE item_engagement_task_deadline_versions (
  task_id TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL
);
CREATE TABLE item_engagement_task_deadline_reads (
  user_id TEXT NOT NULL, project_id TEXT NOT NULL, task_id TEXT NOT NULL,
  due_at TEXT NOT NULL, revision INTEGER NOT NULL, read_at TEXT NOT NULL,
  PRIMARY KEY (user_id,project_id,task_id,due_at,revision)
);

CREATE TRIGGER item_deadline_task_insert AFTER INSERT ON global_project_tasks
BEGIN
  INSERT INTO item_engagement_task_deadline_versions (task_id,revision) VALUES (NEW.id,1)
  ON CONFLICT(task_id) DO UPDATE SET revision=revision+1;
END;

CREATE TRIGGER item_deadline_task_change AFTER UPDATE OF due_at,project_id ON global_project_tasks
WHEN OLD.due_at IS NOT NEW.due_at OR OLD.project_id<>NEW.project_id
BEGIN
  INSERT INTO item_engagement_task_deadline_versions (task_id,revision) VALUES (NEW.id,1)
  ON CONFLICT(task_id) DO UPDATE SET revision=revision+1;
END;
