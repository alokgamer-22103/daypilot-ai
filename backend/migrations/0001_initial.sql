-- 0001_initial.sql
-- DayPilot AI - Initial Cloudflare D1 Schema
-- All timestamps are UTC ISO-8601 strings; dates are YYYY-MM-DD in user's local timezone.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  password_salt TEXT,
  google_sub TEXT UNIQUE,
  email_verified INTEGER NOT NULL DEFAULT 0,
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended', 'deleted')),
  onboarding_completed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  device_name TEXT,
  platform TEXT,
  ip_hash TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  avatar_photo_id TEXT,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'hi', 'hinglish')),
  date_format TEXT NOT NULL DEFAULT 'YYYY-MM-DD',
  time_format TEXT NOT NULL DEFAULT '24h' CHECK (time_format IN ('12h', '24h')),
  units TEXT NOT NULL DEFAULT 'metric' CHECK (units IN ('metric', 'imperial')),
  wake_up_time TEXT NOT NULL DEFAULT '07:00',
  sleep_time TEXT NOT NULL DEFAULT '23:00',
  available_daily_hours REAL NOT NULL DEFAULT 8.0,
  preferred_break_minutes INTEGER NOT NULL DEFAULT 15,
  selfies_enabled INTEGER NOT NULL DEFAULT 1,
  theme_mode TEXT NOT NULL DEFAULT 'dark' CHECK (theme_mode IN ('dark', 'light', 'system')),
  missed_day_label TEXT NOT NULL DEFAULT 'Waste / No check-in',
  ai_data_consent INTEGER NOT NULL DEFAULT 0,
  ai_consent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_roles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_key TEXT NOT NULL CHECK (role_key IN (
    'student', 'youtuber', 'business_owner', 'freelancer',
    'developer', 'gamer', 'job', 'content_creator', 'other'
  )),
  custom_label TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, role_key)
);

CREATE TABLE IF NOT EXISTS study_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  class_or_grade TEXT NOT NULL,
  board TEXT NOT NULL,
  custom_board TEXT,
  state_name TEXT,
  institution_name TEXT,
  exam_year INTEGER,
  target_percentage REAL,
  preparation_level TEXT,
  daily_study_hours REAL DEFAULT 4.0,
  school_timings TEXT,
  coaching_timings TEXT,
  preferred_study_method TEXT,
  syllabus_notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS study_subjects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  study_profile_id TEXT NOT NULL REFERENCES study_profiles(id) ON DELETE CASCADE,
  subject_name TEXT NOT NULL,
  strength TEXT NOT NULL DEFAULT 'neutral' CHECK (strength IN ('weak', 'neutral', 'strong')),
  target_percentage REAL,
  current_progress REAL NOT NULL DEFAULT 0,
  syllabus_topics TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, subject_name)
);

CREATE TABLE IF NOT EXISTS exam_schedules (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  exam_name TEXT NOT NULL,
  subject TEXT NOT NULL,
  exam_date TEXT NOT NULL,
  exam_center TEXT,
  preparation_status TEXT NOT NULL DEFAULT 'not_started' CHECK (preparation_status IN ('not_started', 'in_progress', 'ready', 'completed')),
  source_url TEXT,
  retrieved_at TEXT,
  verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('verified', 'unverified', 'changed')),
  last_notified_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS youtube_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_name TEXT NOT NULL,
  channel_url TEXT,
  content_niche TEXT,
  target_audience TEXT,
  video_language TEXT,
  content_format TEXT NOT NULL DEFAULT 'both' CHECK (content_format IN ('long', 'shorts', 'both')),
  live_stream_schedule TEXT,
  upload_frequency TEXT,
  current_subscribers INTEGER NOT NULL DEFAULT 0,
  current_watch_hours REAL NOT NULL DEFAULT 0,
  target_subscribers INTEGER NOT NULL DEFAULT 1000,
  target_watch_hours REAL NOT NULL DEFAULT 4000,
  monthly_income_goal REAL DEFAULT 0,
  recording_time_minutes INTEGER DEFAULT 90,
  editing_time_minutes INTEGER DEFAULT 120,
  thumbnail_time_minutes INTEGER DEFAULT 30,
  google_youtube_connected INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS business_profiles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_name TEXT NOT NULL,
  business_type TEXT NOT NULL,
  industry TEXT,
  services_or_products TEXT,
  target_customers TEXT,
  current_stage TEXT,
  monthly_revenue_goal REAL DEFAULT 0,
  current_revenue REAL DEFAULT 0,
  working_hours TEXT,
  current_projects TEXT,
  deadlines TEXT,
  marketing_channels TEXT,
  main_challenges TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS goals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL DEFAULT 'personal' CHECK (category IN ('study', 'youtube', 'business', 'personal', 'other')),
  target_date TEXT,
  is_tomorrow_goal INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'archived')),
  progress_percent REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS photo_metadata (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  photo_type TEXT NOT NULL CHECK (photo_type IN ('avatar', 'morning_selfie')),
  r2_key TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  local_date TEXT,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS daily_checkins (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date TEXT NOT NULL,
  wake_up_time TEXT NOT NULL,
  last_sleep_time TEXT NOT NULL,
  energy_level TEXT NOT NULL CHECK (energy_level IN ('low', 'medium', 'high')),
  mood TEXT NOT NULL CHECK (mood IN ('happy', 'normal', 'tired', 'stressed')),
  available_hours REAL NOT NULL,
  urgent_tasks TEXT,
  schedule_changes TEXT,
  selfie_photo_id TEXT REFERENCES photo_metadata(id) ON DELETE SET NULL,
  is_backfilled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, local_date)
);

CREATE TABLE IF NOT EXISTS daily_plans (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'accepted', 'archived')),
  generation_source TEXT NOT NULL DEFAULT 'rule_based',
  priority_explanation TEXT,
  total_planned_minutes INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, local_date)
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id TEXT REFERENCES daily_plans(id) ON DELETE SET NULL,
  goal_id TEXT REFERENCES goals(id) ON DELETE SET NULL,
  local_date TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL DEFAULT 'personal' CHECK (category IN ('study', 'youtube', 'business', 'personal', 'other')),
  start_time TEXT,
  end_time TEXT,
  duration_minutes INTEGER NOT NULL DEFAULT 30,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed', 'skipped', 'deferred')),
  skip_reason TEXT,
  is_fixed INTEGER NOT NULL DEFAULT 0,
  is_break_or_meal INTEGER NOT NULL DEFAULT 0,
  recurrence_rule TEXT DEFAULT 'none' CHECK (recurrence_rule IN ('none', 'daily', 'weekly', 'custom')),
  recurrence_days TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  tracked_seconds INTEGER NOT NULL DEFAULT 0,
  client_sync_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS task_subtasks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  is_completed INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS focus_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  local_date TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('focus_25', 'break_5', 'focus_50', 'break_10', 'custom')),
  planned_seconds INTEGER NOT NULL,
  completed_seconds INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('running', 'paused', 'completed', 'cancelled')),
  started_at TEXT NOT NULL,
  ended_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_reviews (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date TEXT NOT NULL,
  productivity_rating INTEGER NOT NULL CHECK (productivity_rating BETWEEN 1 AND 5),
  bedtime_iso TEXT NOT NULL,
  bedtime_local_date TEXT NOT NULL,
  completed_summary TEXT,
  unfinished_summary TEXT,
  notes TEXT,
  tomorrow_main_goal TEXT,
  completed_tasks_count INTEGER NOT NULL DEFAULT 0,
  planned_tasks_count INTEGER NOT NULL DEFAULT 0,
  focus_minutes INTEGER NOT NULL DEFAULT 0,
  completion_percentage REAL NOT NULL DEFAULT 0,
  suggested_improvements TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, local_date)
);

CREATE TABLE IF NOT EXISTS chat_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date TEXT NOT NULL,
  timezone TEXT NOT NULL,
  history_retained INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, local_date)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  suggested_action_json TEXT,
  action_confirmed INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_provider_settings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'none' CHECK (provider IN ('none', 'gemini', 'openai', 'local', 'manual')),
  model_name TEXT,
  encrypted_api_key TEXT,
  api_key_iv TEXT,
  local_endpoint TEXT,
  monthly_budget_usd REAL,
  chat_retention_days INTEGER NOT NULL DEFAULT 0,
  last_tested_at TEXT,
  last_status TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notification_preferences (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  morning_checkin_enabled INTEGER NOT NULL DEFAULT 1,
  morning_checkin_time TEXT NOT NULL DEFAULT '07:30',
  next_task_enabled INTEGER NOT NULL DEFAULT 1,
  exam_deadline_enabled INTEGER NOT NULL DEFAULT 1,
  youtube_upload_enabled INTEGER NOT NULL DEFAULT 1,
  business_deadline_enabled INTEGER NOT NULL DEFAULT 1,
  night_review_enabled INTEGER NOT NULL DEFAULT 1,
  night_review_time TEXT NOT NULL DEFAULT '21:30',
  sleep_reminder_enabled INTEGER NOT NULL DEFAULT 1,
  sleep_reminder_time TEXT NOT NULL DEFAULT '22:45',
  quiet_hours_start TEXT NOT NULL DEFAULT '23:00',
  quiet_hours_end TEXT NOT NULL DEFAULT '06:30',
  fcm_token TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_versions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  entity_version INTEGER NOT NULL DEFAULT 1,
  last_synced_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
