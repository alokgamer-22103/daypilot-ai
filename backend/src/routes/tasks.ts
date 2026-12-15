import { Hono } from 'hono';
import { z } from 'zod';
import type { AppVariables, Env } from '../types/env';
import { requireAuth } from '../middleware/auth';
import { createTaskSchema, patchTaskSchema } from '../validators/schemas';
import { AppError } from '../utils/errors';
import { generateUuid } from '../utils/crypto';
import { getLocalDateString, nowUtcIso } from '../utils/time';

const taskRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

taskRoutes.use('*', requireAuth);

taskRoutes.get('/', async (c) => {
  const auth = c.get('auth')!;
  const localDate = c.req.query('date');
  const category = c.req.query('category');
  const status = c.req.query('status');

  const conditions = ['user_id = ?', 'deleted_at IS NULL'];
  const params: unknown[] = [auth.userId];

  if (localDate) {
    conditions.push('local_date = ?');
    params.push(localDate);
  }
  if (category) {
    conditions.push('category = ?');
    params.push(category);
  }
  if (status) {
    conditions.push('status = ?');
    params.push(status);
  }

  const tasks = await c.env.DB.prepare(
    `SELECT * FROM tasks WHERE ${conditions.join(' AND ')}
     ORDER BY local_date DESC, COALESCE(start_time, '99:99') ASC, sort_order ASC`
  )
    .bind(...params)
    .all();

  return c.json({ tasks: tasks.results });
});

taskRoutes.post('/', async (c) => {
  const auth = c.get('auth')!;
  const body = await c.req.json().catch(() => null);
  const parsed = createTaskSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid task data.', parsed.error.flatten());
  }

  const d = parsed.data;
  const localDate = d.localDate ?? getLocalDateString(auth.timezone);
  const now = nowUtcIso();

  // Deduplicate offline-queued task creation using clientSyncId
  if (d.clientSyncId) {
    const existing = await c.env.DB.prepare(
      'SELECT * FROM tasks WHERE user_id = ? AND client_sync_id = ? AND deleted_at IS NULL'
    )
      .bind(auth.userId, d.clientSyncId)
      .first();
    if (existing) {
      return c.json({ task: existing, deduplicated: true }, 200);
    }
  }

  const taskId = generateUuid();
  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO tasks (
         id, user_id, goal_id, local_date, title, description, category,
         start_time, end_time, duration_minutes, priority, status,
         is_fixed, is_break_or_meal, recurrence_rule, recurrence_days,
         notes, client_sync_id, version, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).bind(
      taskId,
      auth.userId,
      d.goalId ?? null,
      localDate,
      d.title,
      d.description ?? null,
      d.category,
      d.startTime ?? null,
      d.endTime ?? null,
      d.durationMinutes,
      d.priority,
      d.isFixed ? 1 : 0,
      d.isBreakOrMeal ? 1 : 0,
      d.recurrenceRule,
      d.recurrenceDays ?? null,
      d.notes ?? null,
      d.clientSyncId ?? null,
      now,
      now
    ),
  ];

  d.subtasks.forEach((subTitle, idx) => {
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO task_subtasks (id, user_id, task_id, title, is_completed, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?)`
      ).bind(generateUuid(), auth.userId, taskId, subTitle, idx, now, now)
    );
  });

  stmts.push(
    c.env.DB.prepare(
      'UPDATE sync_versions SET entity_version = entity_version + 1, last_synced_at = ?, updated_at = ? WHERE user_id = ?'
    ).bind(now, now, auth.userId)
  );

  await c.env.DB.batch(stmts);

  const task = await c.env.DB.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?')
    .bind(taskId, auth.userId)
    .first();

  return c.json({ task }, 201);
});

taskRoutes.patch('/:id', async (c) => {
  const auth = c.get('auth')!;
  const taskId = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = patchTaskSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid task update payload.', parsed.error.flatten());
  }

  const existing = await c.env.DB.prepare(
    'SELECT * FROM tasks WHERE id = ? AND user_id = ? AND deleted_at IS NULL'
  )
    .bind(taskId, auth.userId)
    .first<{ version: number }>();

  if (!existing) {
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found.');
  }

  const d = parsed.data;
  if (d.expectedVersion !== undefined && d.expectedVersion !== existing.version) {
    throw new AppError(409, 'VERSION_CONFLICT', 'Task has a newer version on the server.', {
      serverVersion: existing.version,
      serverTask: existing,
    });
  }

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
  mapField('local_date', d.localDate);
  mapField('start_time', d.startTime);
  mapField('end_time', d.endTime);
  mapField('duration_minutes', d.durationMinutes);
  mapField('priority', d.priority);
  mapField('status', d.status);
  mapField('skip_reason', d.skipReason);
  mapField('sort_order', d.sortOrder);
  mapField('notes', d.notes);
  mapField('tracked_seconds', d.trackedSeconds);

  if (sets.length === 0) {
    throw new AppError(400, 'NO_CHANGES', 'No task fields provided to update.');
  }

  sets.push('version = version + 1', 'updated_at = ?');
  vals.push(now, taskId, auth.userId);

  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE tasks SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`).bind(...vals),
    c.env.DB.prepare(
      'UPDATE sync_versions SET entity_version = entity_version + 1, last_synced_at = ?, updated_at = ? WHERE user_id = ?'
    ).bind(now, now, auth.userId),
  ]);

  const updated = await c.env.DB.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?')
    .bind(taskId, auth.userId)
    .first();

  return c.json({ task: updated });
});

taskRoutes.delete('/:id', async (c) => {
  const auth = c.get('auth')!;
  const taskId = c.req.param('id');
  const now = nowUtcIso();

  const res = await c.env.DB.prepare(
    'UPDATE tasks SET deleted_at = ?, version = version + 1, updated_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL'
  )
    .bind(now, now, taskId, auth.userId)
    .run();

  if ((res.meta?.changes ?? 0) === 0) {
    throw new AppError(404, 'TASK_NOT_FOUND', 'Task not found.');
  }

  return c.json({ ok: true });
});

taskRoutes.post('/focus', async (c) => {
  const auth = c.get('auth')!;
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      taskId: z.string().uuid().optional().nullable(),
      localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      mode: z.enum(['focus_25', 'break_5', 'focus_50', 'break_10', 'custom']),
      plannedSeconds: z.number().int().min(60).max(14400),
      completedSeconds: z.number().int().min(0).max(14400),
      status: z.enum(['running', 'paused', 'completed', 'cancelled']).default('completed'),
    })
    .safeParse(body);

  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid focus session data.');
  }

  const d = parsed.data;
  const localDate = d.localDate ?? getLocalDateString(auth.timezone);
  const now = nowUtcIso();
  const id = generateUuid();

  const stmts: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `INSERT INTO focus_sessions (
         id, user_id, task_id, local_date, mode, planned_seconds, completed_seconds,
         status, started_at, ended_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      id,
      auth.userId,
      d.taskId ?? null,
      localDate,
      d.mode,
      d.plannedSeconds,
      d.completedSeconds,
      d.status,
      now,
      d.status === 'completed' ? now : null,
      now,
      now
    ),
  ];

  if (d.taskId && d.completedSeconds > 0) {
    stmts.push(
      c.env.DB.prepare(
        'UPDATE tasks SET tracked_seconds = tracked_seconds + ?, updated_at = ? WHERE id = ? AND user_id = ?'
      ).bind(d.completedSeconds, now, d.taskId, auth.userId)
    );
  }

  await c.env.DB.batch(stmts);
  return c.json({ ok: true, id }, 201);
});

export default taskRoutes;
