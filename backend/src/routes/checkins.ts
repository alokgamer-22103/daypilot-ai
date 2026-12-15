import { Hono } from 'hono';
import type { AppVariables, Env } from '../types/env';
import { requireAuth } from '../middleware/auth';
import { morningCheckinSchema, nightCheckinSchema } from '../validators/schemas';
import { AppError } from '../utils/errors';
import { generateUuid } from '../utils/crypto';
import { getLocalDateString, nowUtcIso, resolveBedtimeLocalDate } from '../utils/time';

const checkinRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

checkinRoutes.use('*', requireAuth);

checkinRoutes.get('/today', async (c) => {
  const auth = c.get('auth')!;
  const localDate = c.req.query('date') ?? getLocalDateString(auth.timezone);

  const [morning, night, tomorrowGoals] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM daily_checkins WHERE user_id = ? AND local_date = ?')
      .bind(auth.userId, localDate)
      .first(),
    c.env.DB.prepare('SELECT * FROM daily_reviews WHERE user_id = ? AND local_date = ?')
      .bind(auth.userId, localDate)
      .first(),
    c.env.DB.prepare(
      `SELECT * FROM goals WHERE user_id = ? AND is_tomorrow_goal = 1 AND status = 'active' ORDER BY created_at DESC`
    )
      .bind(auth.userId)
      .all(),
  ]);

  return c.json({
    localDate,
    morningCheckin: morning ?? null,
    nightReview: night ?? null,
    tomorrowGoals: tomorrowGoals.results,
  });
});

checkinRoutes.post('/morning', async (c) => {
  const auth = c.get('auth')!;
  const body = await c.req.json().catch(() => null);
  const parsed = morningCheckinSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid morning check-in data.', parsed.error.flatten());
  }

  const d = parsed.data;
  const localDate = d.localDate ?? getLocalDateString(auth.timezone);
  const now = nowUtcIso();

  // Verify selfie photo ownership if provided
  if (d.selfiePhotoId) {
    const photo = await c.env.DB.prepare(
      'SELECT id FROM photo_metadata WHERE id = ? AND user_id = ? AND deleted_at IS NULL'
    )
      .bind(d.selfiePhotoId, auth.userId)
      .first();
    if (!photo) {
      throw new AppError(404, 'PHOTO_NOT_FOUND', 'Selfie photo not found.');
    }
  }

  const existing = await c.env.DB.prepare(
    'SELECT id FROM daily_checkins WHERE user_id = ? AND local_date = ?'
  )
    .bind(auth.userId, localDate)
    .first<{ id: string }>();

  const id = existing?.id ?? generateUuid();

  if (existing) {
    await c.env.DB.prepare(
      `UPDATE daily_checkins SET
         wake_up_time = ?, last_sleep_time = ?, energy_level = ?, mood = ?,
         available_hours = ?, urgent_tasks = ?, schedule_changes = ?,
         selfie_photo_id = COALESCE(?, selfie_photo_id), is_backfilled = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    )
      .bind(
        d.wakeUpTime,
        d.lastSleepTime,
        d.energyLevel,
        d.mood,
        d.availableHours,
        d.urgentTasks ?? null,
        d.scheduleChanges ?? null,
        d.selfiePhotoId ?? null,
        d.isBackfilled ? 1 : 0,
        now,
        id,
        auth.userId
      )
      .run();
  } else {
    await c.env.DB.prepare(
      `INSERT INTO daily_checkins (
         id, user_id, local_date, wake_up_time, last_sleep_time, energy_level, mood,
         available_hours, urgent_tasks, schedule_changes, selfie_photo_id, is_backfilled,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        auth.userId,
        localDate,
        d.wakeUpTime,
        d.lastSleepTime,
        d.energyLevel,
        d.mood,
        d.availableHours,
        d.urgentTasks ?? null,
        d.scheduleChanges ?? null,
        d.selfiePhotoId ?? null,
        d.isBackfilled ? 1 : 0,
        now,
        now
      )
      .run();
  }

  const checkin = await c.env.DB.prepare('SELECT * FROM daily_checkins WHERE id = ? AND user_id = ?')
    .bind(id, auth.userId)
    .first();

  return c.json({ checkin }, existing ? 200 : 201);
});

checkinRoutes.post('/night', async (c) => {
  const auth = c.get('auth')!;
  const body = await c.req.json().catch(() => null);
  const parsed = nightCheckinSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid night review data.', parsed.error.flatten());
  }

  const d = parsed.data;
  const localDate = d.localDate ?? getLocalDateString(auth.timezone);
  const now = nowUtcIso();

  // Compute task & focus stats for that localDate
  const taskStats = await c.env.DB.prepare(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed
     FROM tasks
     WHERE user_id = ? AND local_date = ? AND deleted_at IS NULL AND is_break_or_meal = 0`
  )
    .bind(auth.userId, localDate)
    .first<{ total: number; completed: number }>();

  const focusStats = await c.env.DB.prepare(
    `SELECT COALESCE(SUM(completed_seconds), 0) AS total_seconds
     FROM focus_sessions
     WHERE user_id = ? AND local_date = ? AND status = 'completed'`
  )
    .bind(auth.userId, localDate)
    .first<{ total_seconds: number }>();

  const plannedCount = Number(taskStats?.total ?? 0);
  const completedCount = Number(taskStats?.completed ?? 0);
  const focusMinutes = Math.round(Number(focusStats?.total_seconds ?? 0) / 60);
  const completionPct = plannedCount > 0 ? Math.round((completedCount / plannedCount) * 100) : 0;

  const bedtimeLocalDate = resolveBedtimeLocalDate(localDate, d.bedtimeHHMM);
  const bedtimeIso = `${bedtimeLocalDate}T${d.bedtimeHHMM}:00`;

  const suggestedImprovements =
    completionPct >= 80
      ? 'Great consistency! Keep your morning deep-work block protected tomorrow.'
      : completionPct >= 50
      ? 'Solid progress. Try trimming 1 lower-priority task tomorrow so core goals finish cleanly.'
      : 'Consider smaller 25-minute focus blocks and fewer simultaneous goals tomorrow.';

  const existing = await c.env.DB.prepare(
    'SELECT id FROM daily_reviews WHERE user_id = ? AND local_date = ?'
  )
    .bind(auth.userId, localDate)
    .first<{ id: string }>();

  const id = existing?.id ?? generateUuid();

  if (existing) {
    await c.env.DB.prepare(
      `UPDATE daily_reviews SET
         productivity_rating = ?, bedtime_iso = ?, bedtime_local_date = ?,
         completed_summary = ?, unfinished_summary = ?, notes = ?, tomorrow_main_goal = ?,
         completed_tasks_count = ?, planned_tasks_count = ?, focus_minutes = ?,
         completion_percentage = ?, suggested_improvements = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    )
      .bind(
        d.productivityRating,
        bedtimeIso,
        bedtimeLocalDate,
        d.completedSummary ?? null,
        d.unfinishedSummary ?? null,
        d.notes ?? null,
        d.tomorrowMainGoal ?? null,
        completedCount,
        plannedCount,
        focusMinutes,
        completionPct,
        suggestedImprovements,
        now,
        id,
        auth.userId
      )
      .run();
  } else {
    await c.env.DB.prepare(
      `INSERT INTO daily_reviews (
         id, user_id, local_date, productivity_rating, bedtime_iso, bedtime_local_date,
         completed_summary, unfinished_summary, notes, tomorrow_main_goal,
         completed_tasks_count, planned_tasks_count, focus_minutes, completion_percentage,
         suggested_improvements, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        auth.userId,
        localDate,
        d.productivityRating,
        bedtimeIso,
        bedtimeLocalDate,
        d.completedSummary ?? null,
        d.unfinishedSummary ?? null,
        d.notes ?? null,
        d.tomorrowMainGoal ?? null,
        completedCount,
        plannedCount,
        focusMinutes,
        completionPct,
        suggestedImprovements,
        now,
        now
      )
      .run();
  }

  // Also save tomorrowMainGoal into goals table if provided
  if (d.tomorrowMainGoal && d.tomorrowMainGoal.trim().length > 0) {
    await c.env.DB.prepare(
      `INSERT INTO goals (id, user_id, title, category, is_tomorrow_goal, status, created_at, updated_at)
       VALUES (?, ?, ?, 'personal', 1, 'active', ?, ?)`
    )
      .bind(generateUuid(), auth.userId, d.tomorrowMainGoal.trim(), now, now)
      .run();
  }

  const review = await c.env.DB.prepare('SELECT * FROM daily_reviews WHERE id = ? AND user_id = ?')
    .bind(id, auth.userId)
    .first();

  return c.json({ review }, existing ? 200 : 201);
});

export default checkinRoutes;
