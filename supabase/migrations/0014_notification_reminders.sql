INSERT INTO public.notifications (id,user_id,kind,title,message,target_path,created_at)
SELECT 'session-reminder:' || s.id || ':' || p.user_id,p.user_id,'global_session_reminder',
  'Séance prévue dans moins d’une heure','« ' || s.title || ' » commence bientôt.',
  '/global-projects/' || s.project_id,to_char((s.scheduled_at - interval '1 hour') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.global_project_sessions s
CROSS JOIN LATERAL jsonb_array_elements_text(s.participant_ids::jsonb) j(user_id)
JOIN public.global_project_participants p ON p.project_id=s.project_id AND p.user_id=j.user_id
WHERE s.status='planned' AND s.scheduled_at > now()
ON CONFLICT(id) DO NOTHING;
