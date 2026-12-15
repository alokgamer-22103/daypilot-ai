-- 0002_indexes.sql
-- Indexes for user-scoped queries, calendar lookups, sync, and expiration cleanup

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_study_subjects_user_id ON study_subjects(user_id);
CREATE INDEX IF NOT EXISTS idx_exam_schedules_user_date ON exam_schedules(user_id, exam_date);

CREATE INDEX IF NOT EXISTS idx_youtube_profiles_user_id ON youtube_profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_business_profiles_user_id ON business_profiles(user_id);

CREATE INDEX IF NOT EXISTS idx_goals_user_date ON goals(user_id, target_date);
CREATE INDEX IF NOT EXISTS idx_goals_user_tomorrow ON goals(user_id, is_tomorrow_goal, status);

CREATE INDEX IF NOT EXISTS idx_daily_checkins_user_date ON daily_checkins(user_id, local_date);
CREATE INDEX IF NOT EXISTS idx_daily_plans_user_date ON daily_plans(user_id, local_date);

CREATE INDEX IF NOT EXISTS idx_tasks_user_date ON tasks(user_id, local_date);
CREATE INDEX IF NOT EXISTS idx_tasks_user_status ON tasks(user_id, status, local_date);
CREATE INDEX IF NOT EXISTS idx_tasks_client_sync ON tasks(user_id, client_sync_id);
CREATE INDEX IF NOT EXISTS idx_task_subtasks_task_id ON task_subtasks(task_id, user_id);

CREATE INDEX IF NOT EXISTS idx_focus_sessions_user_date ON focus_sessions(user_id, local_date);
CREATE INDEX IF NOT EXISTS idx_daily_reviews_user_date ON daily_reviews(user_id, local_date);

CREATE INDEX IF NOT EXISTS idx_chat_sessions_user_date ON chat_sessions(user_id, local_date);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_expires_at ON chat_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_chat_messages_session_id ON chat_messages(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_chat_messages_expires_at ON chat_messages(expires_at);

CREATE INDEX IF NOT EXISTS idx_photo_metadata_user_date ON photo_metadata(user_id, local_date);
