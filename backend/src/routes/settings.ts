import { Hono } from 'hono';
import type { AppVariables, Env } from '../types/env';
import { requireAuth } from '../middleware/auth';
import { settingsPatchSchema } from '../validators/schemas';
import { AppError } from '../utils/errors';
import { decryptSecret, encryptSecret } from '../utils/crypto';
import { nowUtcIso } from '../utils/time';
import { testAiProviderConnection } from '../services/aiService';

const settingsRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

settingsRoutes.use('*', requireAuth);

settingsRoutes.get('/', async (c) => {
  const auth = c.get('auth')!;

  const [ai, notifications, sync] = await Promise.all([
    c.env.DB.prepare(
      `SELECT provider, model_name, encrypted_api_key, local_endpoint, monthly_budget_usd,
              chat_retention_days, last_tested_at, last_status, last_error
       FROM ai_provider_settings WHERE user_id = ?`
    )
      .bind(auth.userId)
      .first<{
        provider: string;
        model_name: string | null;
        encrypted_api_key: string | null;
        local_endpoint: string | null;
        monthly_budget_usd: number | null;
        chat_retention_days: number;
        last_tested_at: string | null;
        last_status: string | null;
        last_error: string | null;
      }>(),
    c.env.DB.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').bind(auth.userId).first(),
    c.env.DB.prepare('SELECT entity_version, last_synced_at FROM sync_versions WHERE user_id = ?')
      .bind(auth.userId)
      .first(),
  ]);

  return c.json({
    aiProvider: ai
      ? {
          provider: ai.provider,
          modelName: ai.model_name,
          hasApiKey: Boolean(ai.encrypted_api_key),
          localEndpoint: ai.local_endpoint,
          monthlyBudgetUsd: ai.monthly_budget_usd,
          chatRetentionDays: ai.chat_retention_days,
          lastTestedAt: ai.last_tested_at,
          lastStatus: ai.last_status,
          lastError: ai.last_error,
        }
      : null,
    notifications,
    sync,
  });
});

settingsRoutes.patch('/', async (c) => {
  const auth = c.get('auth')!;
  const body = await c.req.json().catch(() => null);
  const parsed = settingsPatchSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid settings payload.', parsed.error.flatten());
  }

  const now = nowUtcIso();
  const { aiProvider, notifications } = parsed.data;

  if (aiProvider) {
    let encryptedKey: string | undefined;
    let iv: string | undefined;
    if (aiProvider.apiKey) {
      const enc = await encryptSecret(aiProvider.apiKey, c.env.ENCRYPTION_MASTER_KEY);
      encryptedKey = enc.ciphertext;
      iv = enc.iv;
    }

    await c.env.DB.prepare(
      `UPDATE ai_provider_settings SET
         provider = ?,
         model_name = COALESCE(?, model_name),
         encrypted_api_key = COALESCE(?, encrypted_api_key),
         api_key_iv = COALESCE(?, api_key_iv),
         local_endpoint = COALESCE(?, local_endpoint),
         monthly_budget_usd = COALESCE(?, monthly_budget_usd),
         chat_retention_days = COALESCE(?, chat_retention_days),
         updated_at = ?
       WHERE user_id = ?`
    )
      .bind(
        aiProvider.provider,
        aiProvider.modelName ?? null,
        encryptedKey ?? null,
        iv ?? null,
        aiProvider.localEndpoint ?? null,
        aiProvider.monthlyBudgetUsd ?? null,
        aiProvider.chatRetentionDays ?? null,
        now,
        auth.userId
      )
      .run();
  }

  if (notifications) {
    const sets: string[] = [];
    const vals: unknown[] = [];
    const mapBool = (col: string, v: boolean | undefined) => {
      if (v !== undefined) {
        sets.push(`${col} = ?`);
        vals.push(v ? 1 : 0);
      }
    };
    const mapStr = (col: string, v: string | null | undefined) => {
      if (v !== undefined) {
        sets.push(`${col} = ?`);
        vals.push(v);
      }
    };

    mapBool('morning_checkin_enabled', notifications.morningCheckinEnabled);
    mapStr('morning_checkin_time', notifications.morningCheckinTime);
    mapBool('next_task_enabled', notifications.nextTaskEnabled);
    mapBool('exam_deadline_enabled', notifications.examDeadlineEnabled);
    mapBool('youtube_upload_enabled', notifications.youtubeUploadEnabled);
    mapBool('business_deadline_enabled', notifications.businessDeadlineEnabled);
    mapBool('night_review_enabled', notifications.nightReviewEnabled);
    mapStr('night_review_time', notifications.nightReviewTime);
    mapBool('sleep_reminder_enabled', notifications.sleepReminderEnabled);
    mapStr('sleep_reminder_time', notifications.sleepReminderTime);
    mapStr('quiet_hours_start', notifications.quietHoursStart);
    mapStr('quiet_hours_end', notifications.quietHoursEnd);
    mapStr('fcm_token', notifications.fcmToken);

    if (sets.length > 0) {
      sets.push('updated_at = ?');
      vals.push(now, auth.userId);
      await c.env.DB.prepare(`UPDATE notification_preferences SET ${sets.join(', ')} WHERE user_id = ?`)
        .bind(...vals)
        .run();
    }
  }

  return c.json({ ok: true });
});

settingsRoutes.post('/ai/test', async (c) => {
  const auth = c.get('auth')!;
  const ai = await c.env.DB.prepare('SELECT * FROM ai_provider_settings WHERE user_id = ?')
    .bind(auth.userId)
    .first<{
      provider: string;
      encrypted_api_key: string | null;
      api_key_iv: string | null;
      local_endpoint: string | null;
    }>();

  if (!ai) {
    throw new AppError(404, 'SETTINGS_NOT_FOUND', 'AI settings not found.');
  }

  let apiKey: string | null = null;
  if (ai.encrypted_api_key && ai.api_key_iv) {
    apiKey = await decryptSecret(ai.encrypted_api_key, ai.api_key_iv, c.env.ENCRYPTION_MASTER_KEY);
  }

  const result = await testAiProviderConnection(ai.provider, apiKey, ai.local_endpoint);
  const now = nowUtcIso();

  await c.env.DB.prepare(
    'UPDATE ai_provider_settings SET last_tested_at = ?, last_status = ?, last_error = ?, updated_at = ? WHERE user_id = ?'
  )
    .bind(now, result.status, result.error ?? null, now, auth.userId)
    .run();

  return c.json(result);
});

settingsRoutes.delete('/ai/key', async (c) => {
  const auth = c.get('auth')!;
  const now = nowUtcIso();
  await c.env.DB.prepare(
    `UPDATE ai_provider_settings SET
       provider = 'none', encrypted_api_key = NULL, api_key_iv = NULL,
       last_status = 'key_removed', last_error = NULL, updated_at = ?
     WHERE user_id = ?`
  )
    .bind(now, auth.userId)
    .run();

  return c.json({ ok: true });
});

settingsRoutes.get('/account/export', async (c) => {
  const auth = c.get('auth')!;
  const [profile, roles, study, subjects, exams, youtube, businesses, goals, checkins, tasks, reviews] =
    await Promise.all([
      c.env.DB.prepare('SELECT * FROM user_profiles WHERE user_id = ?').bind(auth.userId).first(),
      c.env.DB.prepare('SELECT * FROM user_roles WHERE user_id = ?').bind(auth.userId).all(),
      c.env.DB.prepare('SELECT * FROM study_profiles WHERE user_id = ?').bind(auth.userId).first(),
      c.env.DB.prepare('SELECT * FROM study_subjects WHERE user_id = ?').bind(auth.userId).all(),
      c.env.DB.prepare('SELECT * FROM exam_schedules WHERE user_id = ?').bind(auth.userId).all(),
      c.env.DB.prepare('SELECT * FROM youtube_profiles WHERE user_id = ?').bind(auth.userId).first(),
      c.env.DB.prepare('SELECT * FROM business_profiles WHERE user_id = ?').bind(auth.userId).all(),
      c.env.DB.prepare('SELECT * FROM goals WHERE user_id = ?').bind(auth.userId).all(),
      c.env.DB.prepare('SELECT * FROM daily_checkins WHERE user_id = ?').bind(auth.userId).all(),
      c.env.DB.prepare('SELECT * FROM tasks WHERE user_id = ? AND deleted_at IS NULL').bind(auth.userId).all(),
      c.env.DB.prepare('SELECT * FROM daily_reviews WHERE user_id = ?').bind(auth.userId).all(),
    ]);

  return c.json({
    exportedAt: nowUtcIso(),
    user: { id: auth.userId, email: auth.email },
    profile,
    roles: roles.results,
    study,
    subjects: subjects.results,
    exams: exams.results,
    youtube,
    businesses: businesses.results,
    goals: goals.results,
    checkins: checkins.results,
    tasks: tasks.results,
    reviews: reviews.results,
  });
});

settingsRoutes.delete('/account', async (c) => {
  const auth = c.get('auth')!;

  // Delete all R2 objects owned by the user first
  const photos = await c.env.DB.prepare('SELECT r2_key FROM photo_metadata WHERE user_id = ?')
    .bind(auth.userId)
    .all<{ r2_key: string }>();

  for (const p of photos.results) {
    await c.env.PHOTOS.delete(p.r2_key);
  }

  // Cascade delete user & all owned D1 records
  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(auth.userId).run();

  return c.json({ ok: true, deleted: true });
});

export default settingsRoutes;
