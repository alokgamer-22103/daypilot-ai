import { Hono } from 'hono';
import { z } from 'zod';
import type { AppVariables, Env } from '../types/env';
import { requireAuth } from '../middleware/auth';
import { AppError } from '../utils/errors';
import { generateUuid } from '../utils/crypto';
import { getLocalDateString, nowUtcIso } from '../utils/time';

const calendarRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

calendarRoutes.use('*', requireAuth);

export type CalendarColor = 'green' | 'yellow' | 'red' | 'gray';

export function computeCalendarDayStatus(params: {
  date: string;
  today: string;
  hasCheckin: boolean;
  hasReview: boolean;
  totalTasks: number;
  completedTasks: number;
  overrideType?: string | null;
  missedDayLabel: string;
}): { color: CalendarColor; label: string; completionRate: number } {
  if (params.overrideType === 'rest_day') {
    return { color: 'gray', label: 'Scheduled rest day', completionRate: 0 };
  }
  if (params.overrideType === 'manual_completed') {
    return { color: 'green', label: 'Completed (Manual)', completionRate: 100 };
  }
  if (params.date > params.today) {
    return { color: 'gray', label: 'Upcoming', completionRate: 0 };
  }

  const rate = params.totalTasks > 0 ? Math.round((params.completedTasks / params.totalTasks) * 100) : 0;

  if (!params.hasCheckin && params.date < params.today && params.completedTasks === 0) {
    return { color: 'red', label: params.missedDayLabel, completionRate: 0 };
  }

  if (params.hasCheckin && (params.hasReview || rate >= 75 || (params.totalTasks === 0 && params.hasCheckin))) {
    return { color: 'green', label: 'Goals achieved', completionRate: rate || 100 };
  }

  if (params.hasCheckin || params.completedTasks > 0) {
    return { color: 'yellow', label: 'Partial progress', completionRate: rate };
  }

  return { color: 'gray', label: 'Pending today', completionRate: 0 };
}

calendarRoutes.get('/', async (c) => {
  const auth = c.get('auth')!;
  const today = getLocalDateString(auth.timezone);
  const monthParam = c.req.query('month') ?? today.slice(0, 7); // YYYY-MM

  if (!/^\d{4}-\d{2}$/.test(monthParam)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'month query must be YYYY-MM.');
  }

  const [yearNum, monthNum] = monthParam.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(yearNum!, monthNum!, 0)).getUTCDate();
  const startDate = `${monthParam}-01`;
  const endDate = `${monthParam}-${String(daysInMonth).padStart(2, '0')}`;

  const [profile, checkins, reviews, taskAgg, overrides] = await Promise.all([
    c.env.DB.prepare('SELECT missed_day_label FROM user_profiles WHERE user_id = ?')
      .bind(auth.userId)
      .first<{ missed_day_label: string }>(),
    c.env.DB.prepare('SELECT local_date FROM daily_checkins WHERE user_id = ? AND local_date BETWEEN ? AND ?')
      .bind(auth.userId, startDate, endDate)
      .all<{ local_date: string }>(),
    c.env.DB.prepare('SELECT local_date, completion_percentage FROM daily_reviews WHERE user_id = ? AND local_date BETWEEN ? AND ?')
      .bind(auth.userId, startDate, endDate)
      .all<{ local_date: string; completion_percentage: number }>(),
    c.env.DB.prepare(
      `SELECT local_date,
              COUNT(*) AS total,
              SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed
       FROM tasks
       WHERE user_id = ? AND local_date BETWEEN ? AND ? AND deleted_at IS NULL AND is_break_or_meal = 0
       GROUP BY local_date`
    )
      .bind(auth.userId, startDate, endDate)
      .all<{ local_date: string; total: number; completed: number }>(),
    c.env.DB.prepare('SELECT local_date, day_type, custom_label FROM calendar_day_overrides WHERE user_id = ? AND local_date BETWEEN ? AND ?')
      .bind(auth.userId, startDate, endDate)
      .all<{ local_date: string; day_type: string; custom_label: string | null }>(),
  ]);

  const checkinSet = new Set(checkins.results.map((r) => r.local_date));
  const reviewSet = new Set(reviews.results.map((r) => r.local_date));
  const taskMap = new Map(taskAgg.results.map((r) => [r.local_date, r]));
  const overrideMap = new Map(overrides.results.map((r) => [r.local_date, r]));
  const missedDayLabel = profile?.missed_day_label ?? 'Waste / No check-in';

  const days = [];
  let greenCount = 0;
  let yellowCount = 0;
  let redCount = 0;
  let currentStreak = 0;
  let bestStreak = 0;
  let runningStreak = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const date = `${monthParam}-${String(day).padStart(2, '0')}`;
    const t = taskMap.get(date);
    const ov = overrideMap.get(date);
    const status = computeCalendarDayStatus({
      date,
      today,
      hasCheckin: checkinSet.has(date),
      hasReview: reviewSet.has(date),
      totalTasks: Number(t?.total ?? 0),
      completedTasks: Number(t?.completed ?? 0),
      overrideType: ov?.day_type,
      missedDayLabel,
    });

    if (status.color === 'green') {
      greenCount += 1;
      runningStreak += 1;
      if (runningStreak > bestStreak) bestStreak = runningStreak;
    } else if (status.color === 'yellow') {
      yellowCount += 1;
      runningStreak += 1;
      if (runningStreak > bestStreak) bestStreak = runningStreak;
    } else if (status.color === 'red') {
      redCount += 1;
      runningStreak = 0;
    }

    if (date <= today) {
      currentStreak = runningStreak;
    }

    days.push({
      date,
      color: status.color,
      label: ov?.custom_label ?? status.label,
      completionRate: status.completionRate,
      hasCheckin: checkinSet.has(date),
      hasReview: reviewSet.has(date),
      totalTasks: Number(t?.total ?? 0),
      completedTasks: Number(t?.completed ?? 0),
    });
  }

  return c.json({
    month: monthParam,
    today,
    days,
    stats: {
      greenDays: greenCount,
      yellowDays: yellowCount,
      redDays: redCount,
      currentStreak,
      bestStreak,
    },
  });
});

calendarRoutes.get('/:date', async (c) => {
  const auth = c.get('auth')!;
  const date = c.req.param('date');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Date must be YYYY-MM-DD.');
  }

  const [checkin, tasks, focusAgg, review, override] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM daily_checkins WHERE user_id = ? AND local_date = ?')
      .bind(auth.userId, date)
      .first(),
    c.env.DB.prepare(
      `SELECT * FROM tasks WHERE user_id = ? AND local_date = ? AND deleted_at IS NULL
       ORDER BY COALESCE(start_time, '99:99') ASC, sort_order ASC`
    )
      .bind(auth.userId, date)
      .all(),
    c.env.DB.prepare(
      `SELECT COALESCE(SUM(completed_seconds), 0) AS total_seconds FROM focus_sessions
       WHERE user_id = ? AND local_date = ? AND status = 'completed'`
    )
      .bind(auth.userId, date)
      .first<{ total_seconds: number }>(),
    c.env.DB.prepare('SELECT * FROM daily_reviews WHERE user_id = ? AND local_date = ?')
      .bind(auth.userId, date)
      .first(),
    c.env.DB.prepare('SELECT * FROM calendar_day_overrides WHERE user_id = ? AND local_date = ?')
      .bind(auth.userId, date)
      .first(),
  ]);

  return c.json({
    date,
    morningCheckin: checkin ?? null,
    tasks: tasks.results,
    focusMinutes: Math.round(Number(focusAgg?.total_seconds ?? 0) / 60),
    nightReview: review ?? null,
    override: override ?? null,
  });
});

calendarRoutes.put('/:date/override', async (c) => {
  const auth = c.get('auth')!;
  const date = c.req.param('date');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Date must be YYYY-MM-DD.');
  }

  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      dayType: z.enum(['normal', 'rest_day', 'manual_completed']),
      customLabel: z.string().max(60).optional(),
      note: z.string().max(500).optional(),
    })
    .safeParse(body);

  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid override payload.');
  }

  const now = nowUtcIso();
  await c.env.DB.prepare(
    `INSERT INTO calendar_day_overrides (id, user_id, local_date, day_type, custom_label, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, local_date) DO UPDATE SET
       day_type = excluded.day_type,
       custom_label = excluded.custom_label,
       note = excluded.note,
       updated_at = excluded.updated_at`
  )
    .bind(
      generateUuid(),
      auth.userId,
      date,
      parsed.data.dayType,
      parsed.data.customLabel ?? null,
      parsed.data.note ?? null,
      now,
      now
    )
    .run();

  return c.json({ ok: true });
});

export default calendarRoutes;
