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

CREATE FUNCTION item_activity_distribute() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source_task_id IS NULL AND NEW.source_subject_id IS NULL AND NEW.source_board_id IS NULL THEN RETURN NULL; END IF;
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
  RETURN NULL;
END;
$$;
CREATE TRIGGER item_activity_distribute AFTER INSERT ON item_engagement_events
FOR EACH ROW EXECUTE FUNCTION item_activity_distribute();

CREATE FUNCTION item_activity_emit(p_project TEXT,p_type TEXT,p_message TEXT,p_task TEXT,p_subject_id TEXT,p_subject TEXT,p_previous TEXT)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO item_engagement_events
    (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,source_task_id,source_subject_id,source_subject,source_previous_subject)
  VALUES ('item-activity:' || gen_random_uuid()::TEXT,p_project,'project',p_project,'system',p_type,p_message,
    to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),p_task,p_subject_id,p_subject,p_previous);
END;
$$;

CREATE FUNCTION item_activity_task_change() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    PERFORM item_activity_emit(NEW.project_id,'task_added','Tâche ajoutée : ' || NEW.title,NEW.id,NULL,NEW.subject,NULL);
  ELSIF TG_OP='DELETE' THEN
    PERFORM item_activity_emit(OLD.project_id,'task_deleted','Tâche supprimée : ' || OLD.title,OLD.id,NULL,OLD.subject,NULL);
  ELSIF OLD.project_id<>NEW.project_id THEN
    PERFORM item_activity_emit(OLD.project_id,'task_moved_out','Tâche déplacée hors du projet : ' || OLD.title,OLD.id,NULL,OLD.subject,NULL);
    PERFORM item_activity_emit(NEW.project_id,'task_moved_in','Tâche déplacée dans le projet : ' || NEW.title,NEW.id,NULL,NEW.subject,NULL);
  ELSIF OLD.subject IS DISTINCT FROM NEW.subject THEN
    PERFORM item_activity_emit(NEW.project_id,'task_moved','Tâche déplacée : ' || NEW.title,NEW.id,NULL,NEW.subject,OLD.subject);
  ELSE
    PERFORM item_activity_emit(NEW.project_id,'task_updated','Tâche modifiée : ' || NEW.title,NEW.id,NULL,NEW.subject,OLD.subject);
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER item_activity_task_change AFTER INSERT OR UPDATE OR DELETE ON global_project_tasks
FOR EACH ROW EXECUTE FUNCTION item_activity_task_change();

CREATE FUNCTION item_activity_task_comment() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE task_row global_project_tasks%ROWTYPE;
BEGIN
  IF NEW.event_type NOT IN ('comment','document') THEN RETURN NULL; END IF;
  SELECT * INTO task_row FROM global_project_tasks WHERE id=NEW.task_id AND project_id=NEW.project_id;
  IF FOUND THEN
    PERFORM item_activity_emit(task_row.project_id,'task_' || NEW.event_type,
      (CASE WHEN NEW.event_type='comment' THEN 'Commentaire ajouté : ' ELSE 'Document ajouté : ' END) || task_row.title,
      task_row.id,NULL,task_row.subject,NULL);
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER item_activity_task_comment AFTER INSERT ON global_project_task_events
FOR EACH ROW EXECUTE FUNCTION item_activity_task_comment();

CREATE FUNCTION item_activity_subject_change() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    PERFORM item_activity_emit(NEW.project_id,'subject_added','Volet ajouté : ' || NEW.name,NULL,NEW.id,NEW.name,NULL);
  ELSIF TG_OP='DELETE' THEN
    PERFORM item_activity_emit(OLD.project_id,'subject_deleted','Volet supprimé : ' || OLD.name,NULL,OLD.id,OLD.name,NULL);
  ELSIF OLD.project_id<>NEW.project_id THEN
    PERFORM item_activity_emit(OLD.project_id,'subject_moved_out','Volet déplacé hors du projet : ' || OLD.name,NULL,OLD.id,OLD.name,NULL);
    PERFORM item_activity_emit(NEW.project_id,'subject_moved_in','Volet déplacé dans le projet : ' || NEW.name,NULL,NEW.id,NEW.name,NULL);
  ELSE
    PERFORM item_activity_emit(NEW.project_id,'subject_updated','Volet modifié : ' || NEW.name,NULL,NEW.id,NEW.name,OLD.name);
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER item_activity_subject_change AFTER INSERT OR UPDATE OR DELETE ON global_project_task_subjects
FOR EACH ROW EXECUTE FUNCTION item_activity_subject_change();

CREATE FUNCTION item_activity_board_change() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE project_key TEXT; board_key TEXT; event_kind TEXT; event_message TEXT;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF OLD.content_json IS NOT DISTINCT FROM NEW.content_json AND OLD.deleted=NEW.deleted THEN RETURN NULL; END IF;
  END IF;
  IF TG_OP='DELETE' THEN
    project_key := OLD.project_id; board_key := OLD.id; event_kind := 'board_deleted'; event_message := 'Board supprimé';
  ELSIF TG_OP='INSERT' THEN
    project_key := NEW.project_id; board_key := NEW.id; event_kind := 'board_added'; event_message := 'Board ajouté';
  ELSE
    project_key := NEW.project_id; board_key := NEW.id;
    event_kind := CASE WHEN NEW.deleted=1 THEN 'board_deleted' ELSE 'board_updated' END;
    event_message := CASE WHEN NEW.deleted=1 THEN 'Board supprimé' ELSE 'Board modifié' END;
  END IF;
  INSERT INTO item_engagement_events
    (event_id,project_id,item_kind,item_id,actor_id,event_type,message,available_at,source_board_id)
  VALUES ('board-activity:' || gen_random_uuid()::TEXT,project_key,'project',project_key,'system',event_kind,event_message,
    to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),board_key);
  RETURN NULL;
END;
$$;
CREATE TRIGGER item_activity_board_change AFTER INSERT OR UPDATE OF content_json,deleted OR DELETE ON shared_boards
FOR EACH ROW EXECUTE FUNCTION item_activity_board_change();

REVOKE ALL ON item_activity_authorized_preferences FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION item_activity_distribute() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION item_activity_emit(TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION item_activity_task_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION item_activity_task_comment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION item_activity_subject_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION item_activity_board_change() FROM PUBLIC, anon, authenticated;
GRANT SELECT ON item_activity_authorized_preferences TO service_role;
GRANT EXECUTE ON FUNCTION item_activity_emit(TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT) TO service_role;
