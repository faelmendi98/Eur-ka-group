INSERT INTO notifications (id,user_id,kind,title,message,target_path,created_at)
SELECT 'session-reminder:' || s.id || ':' || p.user_id,p.user_id,'global_session_reminder',
  'Séance prévue dans moins d’une heure','« ' || s.title || ' » commence bientôt.',
  '/global-projects/' || s.project_id,strftime('%Y-%m-%dT%H:%M:%fZ',s.scheduled_at,'-1 hour')
FROM global_project_sessions s
JOIN json_each(s.participant_ids) j
JOIN global_project_participants p ON p.project_id=s.project_id AND p.user_id=j.value
WHERE s.status='planned' AND datetime(s.scheduled_at)>datetime('now')
ON CONFLICT(id) DO NOTHING;
