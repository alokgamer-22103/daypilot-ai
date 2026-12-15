import { Hono } from 'hono';
import { z } from 'zod';
import type { AppVariables, Env } from '../types/env';
import { requireAuth } from '../middleware/auth';
import { generatePlanSchema } from '../validators/schemas';
import { AppError } from '../utils/errors';
import { decryptSecret, generateUuid } from '../utils/crypto';
import { getLocalDateString, nowUtcIso } from '../utils/time';
import { generatePlanWithProvider } from '../services/aiService';

const planRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

planRoutes.use('*', requireAuth);

planRoutes.get('/today', async (c) => {
  const auth = c.get('auth')!;
  const localDate = c.req.query('date') ?? getLocalDateString(auth.timezone);

  const plan = await c.env.DB.prepare(
    'SELECT * FROM daily_plans WHERE user_id = ? AND local_date = ?'
  )
    .bind(auth.userId, localDate)
    .first();

  const tasks = await c.env.DB.prepare(
    `SELECT * FROM tasks WHERE user_id = ? AND local_date = ? AND deleted_at IS NULL
     ORDER BY COALESCE(start_time, '99:99') ASC, sort_order ASC`
  )
    .bind(auth.userId, localDate)
    .all();

  return c.json({
    localDate,
    plan: plan ?? null,
    tasks: tasks.results,
  });
});

planRoutes.post('/generate', async (c) => {
  const auth = c.get('auth')!;
  const body = await c.req.json().catch(() => ({}));
  const parsed = generatePlanSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid plan generation request.', parsed.error.flatten());
  }

  const d = parsed.data;
  const localDate = d.localDate ?? getLocalDateString(auth.timezone);
  const now = nowUtcIso();

  const [profile, checkin, roles, weakSubs, strongSubs, exams, yt, businesses, tomorrowGoals, unfinished, aiSettings] =
    await Promise.all([
      c.env.DB.prepare('SELECT * FROM user_profiles WHERE user_id = ?').bind(auth.userId).first<{
        name: string;
        wake_up_time: string;
        sleep_time: string;
        available_daily_hours: number;
        preferred_break_minutes: number;
        ai_data_consent: number;
      }>(),
      c.env.DB.prepare('SELECT * FROM daily_checkins WHERE user_id = ? AND local_date = ?')
        .bind(auth.userId, localDate)
        .first<{
          wake_up_time: string;
          energy_level: 'low' | 'medium' | 'high';
          mood: string;
          available_hours: number;
        }>(),
      c.env.DB.prepare('SELECT role_key FROM user_roles WHERE user_id = ?')
        .bind(auth.userId)
        .all<{ role_key: string }>(),
      c.env.DB.prepare("SELECT subject_name FROM study_subjects WHERE user_id = ? AND strength = 'weak'")
        .bind(auth.userId)
        .all<{ subject_name: string }>(),
      c.env.DB.prepare("SELECT subject_name FROM study_subjects WHERE user_id = ? AND strength = 'strong'")
        .bind(auth.userId)
        .all<{ subject_name: string }>(),
      c.env.DB.prepare('SELECT exam_name, subject, exam_date FROM exam_schedules WHERE user_id = ? AND exam_date >= ? ORDER BY exam_date ASC LIMIT 5')
        .bind(auth.userId, localDate)
        .all<{ exam_name: string; subject: string; exam_date: string }>(),
      c.env.DB.prepare('SELECT channel_name, content_format FROM youtube_profiles WHERE user_id = ?')
        .bind(auth.userId)
        .first<{ channel_name: string; content_format: string }>(),
      c.env.DB.prepare('SELECT business_name, business_type FROM business_profiles WHERE user_id = ?')
        .bind(auth.userId)
        .all<{ business_name: string; business_type: string }>(),
      c.env.DB.prepare("SELECT id, title, category FROM goals WHERE user_id = ? AND is_tomorrow_goal = 1 AND status = 'active'")
        .bind(auth.userId)
        .all<{ id: string; title: string; category: string }>(),
      d.includeUnfinishedCarryover
        ? c.env.DB.prepare(
            `SELECT title, category, duration_minutes FROM tasks
             WHERE user_id = ? AND local_date < ? AND status IN ('pending', 'in_progress') AND deleted_at IS NULL AND is_break_or_meal = 0
             ORDER BY local_date DESC LIMIT 5`
          )
            .bind(auth.userId, localDate)
            .all<{ title: string; category: string; duration_minutes: number }>()
        : Promise.resolve({ results: [] as Array<{ title: string; category: string; duration_minutes: number }> }),
      c.env.DB.prepare('SELECT * FROM ai_provider_settings WHERE user_id = ?')
        .bind(auth.userId)
        .first<{
          provider: string;
          model_name: string | null;
          encrypted_api_key: string | null;
          api_key_iv: string | null;
          local_endpoint: string | null;
        }>(),
    ]);

  let apiKey: string | null = null;
  if (
    aiSettings?.encrypted_api_key &&
    aiSettings?.api_key_iv &&
    profile?.ai_data_consent === 1
  ) {
    apiKey = await decryptSecret(aiSettings.encrypted_api_key, aiSettings.api_key_iv, c.env.ENCRYPTION_MASTER_KEY);
  }

  const { plan, source } = await generatePlanWithProvider(
    profile?.ai_data_consent === 1 ? aiSettings?.provider ?? 'none' : 'none',
    apiKey,
    aiSettings?.model_name ?? null,
    aiSettings?.local_endpoint ?? null,
    {
      localDate,
      userName: profile?.name ?? 'User',
      wakeUpTime: checkin?.wake_up_time ?? profile?.wake_up_time ?? '07:00',
      sleepTime: profile?.sleep_time ?? '23:00',
      availableHours: checkin?.available_hours ?? profile?.available_daily_hours ?? 8,
      preferredBreakMinutes: profile?.preferred_break_minutes ?? 15,
      energyLevel: checkin?.energy_level ?? 'medium',
      mood: checkin?.mood ?? 'normal',
      roles: roles.results.map((r) => r.role_key),
      weakSubjects: weakSubs.results.map((s) => s.subject_name),
      strongSubjects: strongSubs.results.map((s) => s.subject_name),
      upcomingExams: exams.results.map((e) => ({
        examName: e.exam_name,
        subject: e.subject,
        examDate: e.exam_date,
      })),
      youtubeChannel: yt
        ? { channelName: yt.channel_name, contentFormat: yt.content_format }
        : null,
      businesses: businesses.results.map((b) => ({
        businessName: b.business_name,
        businessType: b.business_type,
      })),
      tomorrowGoals: tomorrowGoals.results,
      unfinishedTasks: unfinished.results.map((u) => ({
        title: u.title,
        category: u.category,
        durationMinutes: u.duration_minutes,
      })),
      fixedCommitments: d.fixedCommitments,
      customFocusNote: d.customFocusNote,
    }
  );

  const existingPlan = await c.env.DB.prepare(
    'SELECT id, version FROM daily_plans WHERE user_id = ? AND local_date = ?'
  )
    .bind(auth.userId, localDate)
    .first<{ id: string; version: number }>();

  const planId = existingPlan?.id ?? generateUuid();
  const totalMinutes = plan.tasks.reduce((sum, t) => sum + t.durationMinutes, 0);

  const stmts: D1PreparedStatement[] = [];
  if (existingPlan) {
    stmts.push(
      c.env.DB.prepare(
        `UPDATE daily_plans SET
           status = 'draft', generation_source = ?, priority_explanation = ?,
           total_planned_minutes = ?, version = version + 1, updated_at = ?
         WHERE id = ? AND user_id = ?`
      ).bind(source, plan.priorityExplanation, totalMinutes, now, planId, auth.userId)
    );
    // Soft-delete previous uncompleted generated tasks for this date so regeneration is clean
    stmts.push(
      c.env.DB.prepare(
        `UPDATE tasks SET deleted_at = ?, updated_at = ?
         WHERE user_id = ? AND local_date = ? AND plan_id = ? AND status = 'pending' AND deleted_at IS NULL`
      ).bind(now, now, auth.userId, localDate, planId)
    );
  } else {
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO daily_plans (
           id, user_id, local_date, status, generation_source, priority_explanation,
           total_planned_minutes, version, created_at, updated_at
         ) VALUES (?, ?, ?, 'draft', ?, ?, ?, 1, ?, ?)`
      ).bind(planId, auth.userId, localDate, source, plan.priorityExplanation, totalMinutes, now, now)
    );
  }

  plan.tasks.forEach((t, idx) => {
    const taskId = generateUuid();
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO tasks (
           id, user_id, plan_id, local_date, title, description, category,
           start_time, end_time, duration_minutes, priority, status,
           is_break_or_meal, sort_order, version, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, 1, ?, ?)`
      ).bind(
        taskId,
        auth.userId,
        planId,
        localDate,
        t.title,
        t.description,
        t.category,
        t.startTime,
        t.endTime,
        t.durationMinutes,
        t.priority,
        t.isBreakOrMeal ? 1 : 0,
        idx,
        now,
        now
      )
    );
  });

  await c.env.DB.batch(stmts);

  const [savedPlan, savedTasks] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM daily_plans WHERE id = ? AND user_id = ?').bind(planId, auth.userId).first(),
    c.env.DB.prepare(
      `SELECT * FROM tasks WHERE user_id = ? AND local_date = ? AND deleted_at IS NULL
       ORDER BY COALESCE(start_time, '99:99') ASC, sort_order ASC`
    )
      .bind(auth.userId, localDate)
      .all(),
  ]);

  return c.json({
    plan: savedPlan,
    tasks: savedTasks.results,
  }, 201);
});

planRoutes.patch('/:id', async (c) => {
  const auth = c.get('auth')!;
  const planId = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      status: z.enum(['draft', 'accepted', 'archived']).optional(),
      priorityExplanation: z.string().max(1500).optional(),
    })
    .safeParse(body);

  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid plan update payload.');
  }

  const now = nowUtcIso();
  const existing = await c.env.DB.prepare('SELECT id FROM daily_plans WHERE id = ? AND user_id = ?')
    .bind(planId, auth.userId)
    .first();
  if (!existing) {
    throw new AppError(404, 'PLAN_NOT_FOUND', 'Daily plan not found.');
  }

  await c.env.DB.prepare(
    `UPDATE daily_plans SET
       status = COALESCE(?, status),
       priority_explanation = COALESCE(?, priority_explanation),
       version = version + 1,
       updated_at = ?
     WHERE id = ? AND user_id = ?`
  )
    .bind(parsed.data.status ?? null, parsed.data.priorityExplanation ?? null, now, planId, auth.userId)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM daily_plans WHERE id = ? AND user_id = ?')
    .bind(planId, auth.userId)
    .first();

  return c.json({ plan: updated });
});

export default planRoutes;
