import { Hono } from 'hono';
import type { AppVariables, Env } from './types/env';
import { requestIdMiddleware } from './middleware/requestId';
import { corsMiddleware } from './middleware/cors';
import { errorResponse } from './utils/errors';
import { nowUtcIso } from './utils/time';
import authRoutes from './routes/auth';
import profileRoutes from './routes/profile';
import checkinRoutes from './routes/checkins';
import planRoutes from './routes/plans';
import taskRoutes from './routes/tasks';
import goalRoutes from './routes/goals';
import calendarRoutes from './routes/calendar';
import chatRoutes from './routes/chat';
import photoRoutes from './routes/photos';
import settingsRoutes from './routes/settings';

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use('*', requestIdMiddleware);
app.use('*', corsMiddleware);

app.onError((err, c) => {
  return errorResponse(c, err);
});

app.get('/health', (c) => {
  return c.json({
    ok: true,
    service: 'daypilot-ai-backend',
    timestamp: nowUtcIso(),
  });
});

app.route('/auth', authRoutes);
app.route('/', profileRoutes);
app.route('/checkins', checkinRoutes);
app.route('/plans', planRoutes);
app.route('/tasks', taskRoutes);
app.route('/goals', goalRoutes);
app.route('/calendar', calendarRoutes);
app.route('/chat', chatRoutes);
app.route('/photos', photoRoutes);
app.route('/settings', settingsRoutes);

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: Env, _ctx: ExecutionContext): Promise<void> {
    const now = nowUtcIso();
    // 1. Clean up expired daily chat messages and non-retained sessions
    await env.DB.batch([
      env.DB.prepare('DELETE FROM chat_messages WHERE expires_at <= ?').bind(now),
      env.DB.prepare('DELETE FROM chat_sessions WHERE expires_at <= ? AND history_retained = 0').bind(now),
      env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL').bind(now),
      env.DB.prepare('DELETE FROM auth_tokens WHERE expires_at <= ? OR used_at IS NOT NULL').bind(now),
    ]);
  },
};

export { app };
