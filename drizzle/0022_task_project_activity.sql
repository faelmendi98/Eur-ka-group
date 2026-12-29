ALTER TABLE item_engagement_events ADD COLUMN source_task_id TEXT;
ALTER TABLE item_engagement_events ADD COLUMN source_subject_id TEXT;
ALTER TABLE item_engagement_events ADD COLUMN source_subject TEXT;
ALTER TABLE item_engagement_events ADD COLUMN source_previous_subject TEXT;
ALTER TABLE item_engagement_events ADD COLUMN source_board_id TEXT;

CREATE VIEW item_activity_authorized_preferences AS
SELECT p.user_id,p.project_id,p.item_kind,p.item_id
FROM item_engagement_preferences p
JOIN users u ON u.id=p.user_id AND u.status='active'
JOIN global_projects gp ON gp.id=p.project_id
LEFT JOIN projects tp ON tp.id=p.project_id
WHERE p.subscribed=1 AND p.item_kind IN ('project','task','subject','board')
  AND (
    (tp.id IS NULL AND (gp.created_by=p.user_id
      OR EXISTS (SELECT 1 FROM global_roles r WHERE r.user_id=p.user_id AND r.role='admin_eureka')
      OR EXISTS (SELECT 1 FROM global_project_participants a WHERE a.project_id=p.project_id AND a.user_id=p.user_id AND a.status='accepted')))
    OR
    (tp.id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM global_roles r WHERE r.user_id=p.user_id AND r.role='admin_eureka')
      AND EXISTS (SELECT 1 FROM trade_memberships m WHERE m.user_id=p.user_id AND m.status='active' AND m.trade_id=tp.trade_id
        AND (m.role IN ('admin_metier','specialiste_metier') OR (m.role='freelance' AND m.id=tp.freelancer_membership_id)
          OR (m.role='mandataire' AND m.id=tp.mandataire_membership_id))))
  );
CREATE VIEW item_activity_project_subscribers AS
SELECT * FROM item_activity_authorized_preferences WHERE item_kind='project' AND item_id=project_id;

CREATE TRIGGER item_activity_distribute AFTER INSERT ON item_engagement_events
WHEN NEW.source_task_id IS NOT NULL OR NEW.source_subject_id IS NOT NULL OR NEW.source_board_id IS NOT NULL
BEGIN
  INSERT INTO item_engagement_notifications (event_id,user_id,read_at)
  SELECT DISTINCT NEW.event_id,p.user_id,NULL FROM item_activity_authorized_preferences p
  WHERE p.project_id=NEW.project_id AND (
    (p.item_kind='project' AND p.item_id=p.project_id)
    OR (p.item_kind='task' AND p.item_id=NEW.source_task_id)
    OR (p.item_kind='board' AND p.item_id=NEW.source_board_id)
    OR (p.item_kind='subject' AND (p.item_id=NEW.source_subject_id OR EXISTS (
      SELECT 1 FROM global_project_task_subjects s WHERE s.project_id=p.project_id AND s.id=p.item_id
        AND (lower(s.name)=lower(NEW.source_subject) OR lower(s.name)=lower(NEW.source_previous_subject))
    )))
  )
  ON CONFLICT(event_id,user_id) DO NOTHING;
END;

CREATE TRIGGER item_activity_board_insert AFTER INSERT ON shared_boards
BEGIN
  INSERT INTO item_engagement_events
    (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,source_board_id)
  VALUES ('board-activity:' || lower(hex(randomblob(16))),NEW.project_id,'project',NEW.project_id,'system',
    'board_added','Board ajouté',strftime('%Y-%m-%dT%H:%M:%fZ','now'),NEW.id);
END;

CREATE TRIGGER item_activity_board_update AFTER UPDATE OF content_json,deleted ON shared_boards
WHEN OLD.content_json IS NOT NEW.content_json OR OLD.deleted<>NEW.deleted
BEGIN
  INSERT INTO item_engagement_events
    (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,source_board_id)
  VALUES ('board-activity:' || lower(hex(randomblob(16))),NEW.project_id,'project',NEW.project_id,'system',
    CASE WHEN NEW.deleted=1 THEN 'board_deleted' ELSE 'board_updated' END,
    CASE WHEN NEW.deleted=1 THEN 'Board supprimé' ELSE 'Board modifié' END,
    strftime('%Y-%m-%dT%H:%M:%fZ','now'),NEW.id);
END;

CREATE TRIGGER item_activity_board_delete AFTER DELETE ON shared_boards
BEGIN
  INSERT INTO item_engagement_events
    (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,source_board_id)
  VALUES ('board-activity:' || lower(hex(randomblob(16))),OLD.project_id,'project',OLD.project_id,'system',
    'board_deleted','Board supprimé',strftime('%Y-%m-%dT%H:%M:%fZ','now'),OLD.id);
END;

CREATE TRIGGER item_activity_task_insert AFTER INSERT ON global_project_tasks
BEGIN
  INSERT INTO item_engagement_events
    (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,source_task_id,source_subject)
  VALUES ('task-activity:' || lower(hex(randomblob(16))),NEW.project_id,'project',NEW.project_id,'system',
    'task_added','Tâche ajoutée : ' || NEW.title,strftime('%Y-%m-%dT%H:%M:%fZ','now'),NEW.id,NEW.subject);
END;

CREATE TRIGGER item_activity_task_update AFTER UPDATE ON global_project_tasks
WHEN OLD.project_id=NEW.project_id
BEGIN
  INSERT INTO item_engagement_events
    (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,source_task_id,source_subject,source_previous_subject)
  VALUES ('task-activity:' || lower(hex(randomblob(16))),NEW.project_id,'project',NEW.project_id,'system',
    CASE WHEN OLD.subject IS NOT NEW.subject THEN 'task_moved' ELSE 'task_updated' END,
    CASE WHEN OLD.subject IS NOT NEW.subject THEN 'Tâche déplacée : ' ELSE 'Tâche modifiée : ' END || NEW.title,
    strftime('%Y-%m-%dT%H:%M:%fZ','now'),NEW.id,NEW.subject,OLD.subject);
END;

CREATE TRIGGER item_activity_task_delete AFTER DELETE ON global_project_tasks
BEGIN
  INSERT INTO item_engagement_events
    (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,source_task_id,source_subject)
  VALUES ('task-activity:' || lower(hex(randomblob(16))),OLD.project_id,'project',OLD.project_id,'system',
    'task_deleted','Tâche supprimée : ' || OLD.title,strftime('%Y-%m-%dT%H:%M:%fZ','now'),OLD.id,OLD.subject);
END;

CREATE TRIGGER item_activity_task_move AFTER UPDATE OF project_id ON global_project_tasks
WHEN OLD.project_id<>NEW.project_id
BEGIN
  INSERT INTO item_engagement_events
    (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,source_task_id,source_subject)
  VALUES ('task-activity:' || lower(hex(randomblob(16))),OLD.project_id,'project',OLD.project_id,'system',
    'task_moved_out','Tâche déplacée hors du projet : ' || OLD.title,strftime('%Y-%m-%dT%H:%M:%fZ','now'),OLD.id,OLD.subject);
  INSERT INTO item_engagement_events
    (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,source_task_id,source_subject)
  VALUES ('task-activity:' || lower(hex(randomblob(16))),NEW.project_id,'project',NEW.project_id,'system',
    'task_moved_in','Tâche déplacée dans le projet : ' || NEW.title,strftime('%Y-%m-%dT%H:%M:%fZ','now'),NEW.id,NEW.subject);
END;

CREATE TRIGGER item_activity_task_comment AFTER INSERT ON global_project_task_events
WHEN NEW.event_type IN ('comment','document')
BEGIN
  INSERT INTO item_engagement_events
    (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,source_task_id,source_subject)
  SELECT 'task-activity:' || lower(hex(randomblob(16))),t.project_id,'project',t.project_id,'system',
    'task_' || NEW.event_type,
    CASE WHEN NEW.event_type='comment' THEN 'Commentaire ajouté : ' ELSE 'Document ajouté : ' END || t.title,
    strftime('%Y-%m-%dT%H:%M:%fZ','now'),t.id,t.subject
  FROM global_project_tasks t WHERE t.id=NEW.task_id AND t.project_id=NEW.project_id;
END;

CREATE TRIGGER item_activity_subject_insert AFTER INSERT ON global_project_task_subjects
BEGIN
  INSERT INTO item_engagement_events
    (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,source_subject_id,source_subject)
  VALUES ('subject-activity:' || lower(hex(randomblob(16))),NEW.project_id,'project',NEW.project_id,'system',
    'subject_added','Volet ajouté : ' || NEW.name,strftime('%Y-%m-%dT%H:%M:%fZ','now'),NEW.id,NEW.name);
END;

CREATE TRIGGER item_activity_subject_update AFTER UPDATE ON global_project_task_subjects
WHEN OLD.project_id=NEW.project_id
BEGIN
  INSERT INTO item_engagement_events
    (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,source_subject_id,source_subject,source_previous_subject)
  VALUES ('subject-activity:' || lower(hex(randomblob(16))),NEW.project_id,'project',NEW.project_id,'system',
    'subject_updated','Volet modifié : ' || NEW.name,strftime('%Y-%m-%dT%H:%M:%fZ','now'),NEW.id,NEW.name,OLD.name);
END;

CREATE TRIGGER item_activity_subject_delete AFTER DELETE ON global_project_task_subjects
BEGIN
  INSERT INTO item_engagement_events
    (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,source_subject_id,source_subject)
  VALUES ('subject-activity:' || lower(hex(randomblob(16))),OLD.project_id,'project',OLD.project_id,'system',
    'subject_deleted','Volet supprimé : ' || OLD.name,strftime('%Y-%m-%dT%H:%M:%fZ','now'),OLD.id,OLD.name);
END;

CREATE TRIGGER item_activity_subject_move AFTER UPDATE OF project_id ON global_project_task_subjects
WHEN OLD.project_id<>NEW.project_id
BEGIN
  INSERT INTO item_engagement_events
    (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,source_subject_id,source_subject)
  VALUES ('subject-activity:' || lower(hex(randomblob(16))),OLD.project_id,'project',OLD.project_id,'system',
    'subject_moved_out','Volet déplacé hors du projet : ' || OLD.name,strftime('%Y-%m-%dT%H:%M:%fZ','now'),OLD.id,OLD.name);
  INSERT INTO item_engagement_events
    (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,source_subject_id,source_subject)
  VALUES ('subject-activity:' || lower(hex(randomblob(16))),NEW.project_id,'project',NEW.project_id,'system',
    'subject_moved_in','Volet déplacé dans le projet : ' || NEW.name,strftime('%Y-%m-%dT%H:%M:%fZ','now'),NEW.id,NEW.name);
END;
