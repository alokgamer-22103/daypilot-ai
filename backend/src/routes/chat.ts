import { Hono } from 'hono';
import type { AppVariables, Env } from '../types/env';
import { requireAuth } from '../middleware/auth';
import { chatMessageSchema } from '../validators/schemas';
import { AppError } from '../utils/errors';
import { decryptSecret, generateUuid } from '../utils/crypto';
import { getLocalDateString, getNextLocalMidnightUtc, nowUtcIso } from '../utils/time';

const chatRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

chatRoutes.use('*', requireAuth);

async function getOrCreateTodaySession(db: D1Database, userId: string, timezone: string, localDate: string) {
  const now = nowUtcIso();

  // Enforce server-side expiration check
  await db.prepare('DELETE FROM chat_messages WHERE user_id = ? AND expires_at <= ?').bind(userId, now).run();
  await db
    .prepare('DELETE FROM chat_sessions WHERE user_id = ? AND expires_at <= ? AND history_retained = 0')
    .bind(userId, now)
    .run();

  const existing = await db
    .prepare('SELECT * FROM chat_sessions WHERE user_id = ? AND local_date = ?')
    .bind(userId, localDate)
    .first<{ id: string; local_date: string; expires_at: string; history_retained: number }>();

  if (existing) return existing;

  const aiSettings = await db
    .prepare('SELECT chat_retention_days FROM ai_provider_settings WHERE user_id = ?')
    .bind(userId)
    .first<{ chat_retention_days: number }>();

  const retentionDays = aiSettings?.chat_retention_days ?? 0;
  const nextMidnight = new Date(getNextLocalMidnightUtc(timezone));
  const expiresAt =
    retentionDays > 0
      ? new Date(nextMidnight.getTime() + retentionDays * 24 * 60 * 60 * 1000).toISOString()
      : nextMidnight.toISOString();

  const id = generateUuid();
  await db
    .prepare(
      `INSERT INTO chat_sessions (id, user_id, local_date, timezone, history_retained, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(id, userId, localDate, timezone, retentionDays > 0 ? 1 : 0, expiresAt, now, now)
    .run();

  return { id, local_date: localDate, expires_at: expiresAt, history_retained: retentionDays > 0 ? 1 : 0 };
}

chatRoutes.get('/today', async (c) => {
  const auth = c.get('auth')!;
  const localDate = c.req.query('date') ?? getLocalDateString(auth.timezone);
  const now = nowUtcIso();

  const session = await getOrCreateTodaySession(c.env.DB, auth.userId, auth.timezone, localDate);
  const messages = await c.env.DB.prepare(
    `SELECT id, role, content, suggested_action_json, action_confirmed, created_at
     FROM chat_messages
     WHERE session_id = ? AND user_id = ? AND expires_at > ?
     ORDER BY created_at ASC`
  )
    .bind(session.id, auth.userId, now)
    .all();

  return c.json({
    localDate,
    session,
    retentionNotice:
      session.history_retained === 1
        ? 'Chat history retention is enabled in your settings.'
        : 'Daily chats reset automatically after your local day ends. Tasks and summaries are preserved.',
    messages: messages.results,
  });
});

chatRoutes.post('/message', async (c) => {
  const auth = c.get('auth')!;
  const body = await c.req.json().catch(() => null);
  const parsed = chatMessageSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid chat message.', parsed.error.flatten());
  }

  const d = parsed.data;
  const localDate = d.localDate ?? getLocalDateString(auth.timezone);
  const now = nowUtcIso();
  const session = await getOrCreateTodaySession(c.env.DB, auth.userId, auth.timezone, localDate);

  // If user is confirming a suggested schedule change from an assistant message
  if (d.confirmActionId) {
    const msgRow = await c.env.DB.prepare(
      'SELECT id, suggested_action_json, action_confirmed FROM chat_messages WHERE id = ? AND user_id = ? AND session_id = ?'
    )
      .bind(d.confirmActionId, auth.userId, session.id)
      .first<{ id: string; suggested_action_json: string | null; action_confirmed: number }>();

    if (!msgRow || !msgRow.suggested_action_json) {
      throw new AppError(404, 'ACTION_NOT_FOUND', 'Suggested action not found.');
    }
    if (msgRow.action_confirmed === 1) {
      return c.json({ ok: true, alreadyApplied: true });
    }

    const action = JSON.parse(msgRow.suggested_action_json) as {
      type: string;
      taskId?: string;
      startTime?: string;
      endTime?: string;
    };

    if (action.type === 'reschedule_task' && action.taskId && action.startTime) {
      await c.env.DB.prepare(
        'UPDATE tasks SET start_time = ?, end_time = COALESCE(?, end_time), version = version + 1, updated_at = ? WHERE id = ? AND user_id = ?'
      )
        .bind(action.startTime, action.endTime ?? null, now, action.taskId, auth.userId)
        .run();
    }

    await c.env.DB.prepare('UPDATE chat_messages SET action_confirmed = 1 WHERE id = ? AND user_id = ?')
      .bind(msgRow.id, auth.userId)
      .run();

    return c.json({ ok: true, appliedAction: action });
  }

  // Save user message
  const userMsgId = generateUuid();
  await c.env.DB.prepare(
    `INSERT INTO chat_messages (id, user_id, session_id, role, content, expires_at, created_at)
     VALUES (?, ?, ?, 'user', ?, ?, ?)`
  )
    .bind(userMsgId, auth.userId, session.id, d.message, session.expires_at, now)
    .run();

  // Gather today's context (strictly scoped to user and today's date)
  const [profile, tasks, goals, aiSettings] = await Promise.all([
    c.env.DB.prepare('SELECT name, ai_data_consent FROM user_profiles WHERE user_id = ?')
      .bind(auth.userId)
      .first<{ name: string; ai_data_consent: number }>(),
    c.env.DB.prepare(
      `SELECT id, title, category, start_time, end_time, status, priority
       FROM tasks WHERE user_id = ? AND local_date = ? AND deleted_at IS NULL
       ORDER BY COALESCE(start_time, '99:99') ASC`
    )
      .bind(auth.userId, localDate)
      .all<{ id: string; title: string; category: string; start_time: string | null; end_time: string | null; status: string; priority: string }>(),
    c.env.DB.prepare("SELECT title, category FROM goals WHERE user_id = ? AND status = 'active' LIMIT 10")
      .bind(auth.userId)
      .all<{ title: string; category: string }>(),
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

  let replyText = '';
  let suggestedAction: Record<string, unknown> | null = null;

  // Detect simple schedule change intent so user can confirm before applying
  const lower = d.message.toLowerCase();
  const nextPending = tasks.results.find((t) => t.status === 'pending' || t.status === 'in_progress');

  if (lower.includes('what should i do') || lower.includes('next')) {
    replyText = nextPending
      ? `Your next priority is "${nextPending.title}" (${nextPending.category}${nextPending.start_time ? ` at ${nextPending.start_time}` : ''}). Would you like to start a 25-minute focus session on it?`
      : `You have no pending tasks left for today (${localDate}). Great job! You can review your day or add a goal for tomorrow.`;
  } else if (profile?.ai_data_consent === 1 && aiSettings && aiSettings.provider !== 'none' && aiSettings.provider !== 'manual') {
    try {
      const apiKey =
        aiSettings.encrypted_api_key && aiSettings.api_key_iv
          ? await decryptSecret(aiSettings.encrypted_api_key, aiSettings.api_key_iv, c.env.ENCRYPTION_MASTER_KEY)
          : null;

      const contextSummary = `User: ${profile.name}. Date: ${localDate}. Tasks: ${JSON.stringify(tasks.results)}. Goals: ${JSON.stringify(goals.results)}.`;

      if (aiSettings.provider === 'gemini' && apiKey) {
        const model = aiSettings.model_name || 'gemini-2.0-flash';
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: `You are DayPilot AI, a concise personal productivity coach. Context: ${contextSummary}\n\nUser message: ${d.message}`,
                    },
                  ],
                },
              ],
            }),
          }
        );
        if (res.ok) {
          const json = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          replyText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        }
      } else if (aiSettings.provider === 'openai' && apiKey) {
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            model: aiSettings.model_name || 'gpt-4o-mini',
            messages: [
              { role: 'system', content: `You are DayPilot AI, a concise productivity coach. Context: ${contextSummary}` },
              { role: 'user', content: d.message },
            ],
          }),
        });
        if (res.ok) {
          const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
          replyText = json.choices?.[0]?.message?.content ?? '';
        }
      }
    } catch {
      // Fall back to helpful local assistant response
    }
  }

  if (!replyText) {
    if (lower.includes('move') && nextPending) {
      suggestedAction = {
        type: 'reschedule_task',
        taskId: nextPending.id,
        taskTitle: nextPending.title,
        startTime: '17:00',
        endTime: '18:00',
      };
      replyText = `I can move "${nextPending.title}" to 17:00 - 18:00. Please confirm if you want me to apply this change.`;
    } else {
      const completedCount = tasks.results.filter((t) => t.status === 'completed').length;
      replyText = `Today (${localDate}) you have completed ${completedCount} of ${tasks.results.length} tasks.${
        nextPending ? ` Next up: "${nextPending.title}".` : ''
      } Configure an AI provider in Settings for deeper conversational coaching, or ask me about your schedule.`;
    }
  }

  const assistantMsgId = generateUuid();
  const replyNow = nowUtcIso();
  await c.env.DB.prepare(
    `INSERT INTO chat_messages (id, user_id, session_id, role, content, suggested_action_json, action_confirmed, expires_at, created_at)
     VALUES (?, ?, ?, 'assistant', ?, ?, 0, ?, ?)`
  )
    .bind(
      assistantMsgId,
      auth.userId,
      session.id,
      replyText,
      suggestedAction ? JSON.stringify(suggestedAction) : null,
      session.expires_at,
      replyNow
    )
    .run();

  return c.json({
    userMessageId: userMsgId,
    assistantMessage: {
      id: assistantMsgId,
      role: 'assistant',
      content: replyText,
      suggestedAction,
      actionConfirmed: false,
      createdAt: replyNow,
    },
  });
});

chatRoutes.delete('/today', async (c) => {
  const auth = c.get('auth')!;
  const localDate = c.req.query('date') ?? getLocalDateString(auth.timezone);

  const session = await c.env.DB.prepare('SELECT id FROM chat_sessions WHERE user_id = ? AND local_date = ?')
    .bind(auth.userId, localDate)
    .first<{ id: string }>();

  if (session) {
    await c.env.DB.prepare('DELETE FROM chat_messages WHERE session_id = ? AND user_id = ?')
      .bind(session.id, auth.userId)
      .run();
  }

  return c.json({ ok: true });
});

export default chatRoutes;
