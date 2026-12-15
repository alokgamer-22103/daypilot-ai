import { Hono } from 'hono';
import type { AppVariables, Env } from '../types/env';
import { requireAuth } from '../middleware/auth';
import { createGoalSchema, patchGoalSchema } from '../validators/schemas';
import { AppError } from '../utils/errors';
import { generateUuid } from '../utils/crypto';
import { nowUtcIso } from '../utils/time';

const goalRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

goalRoutes.use('*', requireAuth);

goalRoutes.get('/', async (c) => {
  const auth = c.get('auth')!;
  const tomorrowOnly = c.req.query('tomorrow') === 'true';

  const query = tomorrowOnly
    ? "SELECT * FROM goals WHERE user_id = ? AND is_tomorrow_goal = 1 AND status != 'archived' ORDER BY created_at DESC"
    : "SELECT * FROM goals WHERE user_id = ? AND status != 'archived' ORDER BY is_tomorrow_goal DESC, created_at DESC";

  const res = await c.env.DB.prepare(query).bind(auth.userId).all();
  return c.json({ goals: res.results });
});

goalRoutes.post('/', async (c) => {
  const auth = c.get('auth')!;
  const body = await c.req.json().catch(() => null);
  const parsed = createGoalSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid goal data.', parsed.error.flatten());
  }

  const d = parsed.data;
  const id = generateUuid();
  const now = nowUtcIso();

  await c.env.DB.prepare(
    `INSERT INTO goals (id, user_id, title, description, category, target_date, is_tomorrow_goal, status, progress_percent, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 0, ?, ?)`
  )
    .bind(
      id,
      auth.userId,
      d.title,
      d.description ?? null,
      d.category,
      d.targetDate ?? null,
      d.isTomorrowGoal ? 1 : 0,
      now,
      now
    )
    .run();

  const goal = await c.env.DB.prepare('SELECT * FROM goals WHERE id = ? AND user_id = ?')
    .bind(id, auth.userId)
    .first();

  return c.json({ goal }, 201);
});

goalRoutes.patch('/:id', async (c) => {
  const auth = c.get('auth')!;
  const goalId = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = patchGoalSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid goal update payload.', parsed.error.flatten());
  }

  const existing = await c.env.DB.prepare('SELECT id FROM goals WHERE id = ? AND user_id = ?')
    .bind(goalId, auth.userId)
    .first();
  if (!existing) {
    throw new AppError(404, 'GOAL_NOT_FOUND', 'Goal not found.');
  }

  const d = parsed.data;
  const now = nowUtcIso();
  const sets: string[] = [];
  const vals: unknown[] = [];

  const mapField = (col: string, val: unknown) => {
    if (val !== undefined) {
      sets.push(`${col} = ?`);
      vals.push(val);
    }
  };

  mapField('title', d.title);
  mapField('description', d.description);
  mapField('category', d.category);
  mapField('target_date', d.targetDate);
  mapField('is_tomorrow_goal', d.isTomorrowGoal === undefined ? undefined : d.isTomorrowGoal ? 1 : 0);
  mapField('status', d.status);
  mapField('progress_percent', d.progressPercent);

  if (sets.length === 0) {
    throw new AppError(400, 'NO_CHANGES', 'No goal fields provided to update.');
  }

  sets.push('updated_at = ?');
  vals.push(now, goalId, auth.userId);

  await c.env.DB.prepare(`UPDATE goals SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`)
    .bind(...vals)
    .run();

  const updated = await c.env.DB.prepare('SELECT * FROM goals WHERE id = ? AND user_id = ?')
    .bind(goalId, auth.userId)
    .first();

  return c.json({ goal: updated });
});

goalRoutes.delete('/:id', async (c) => {
  const auth = c.get('auth')!;
  const goalId = c.req.param('id');

  const res = await c.env.DB.prepare('DELETE FROM goals WHERE id = ? AND user_id = ?')
    .bind(goalId, auth.userId)
    .run();

  if ((res.meta?.changes ?? 0) === 0) {
    throw new AppError(404, 'GOAL_NOT_FOUND', 'Goal not found.');
  }

  return c.json({ ok: true });
});

export default goalRoutes;
