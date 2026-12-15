import type { MiddlewareHandler } from 'hono';
import type { AppVariables, Env } from '../types/env';
import { verifyAccessToken } from '../utils/crypto';
import { AppError } from '../utils/errors';
import { nowUtcIso } from '../utils/time';

export const requireAuth: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  const authHeader = c.req.header('Authorization');
  let token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

  if (!token) {
    const cookieHeader = c.req.header('Cookie') ?? '';
    const match = cookieHeader.match(/(?:^|;\s*)dp_session=([^;]+)/);
    token = match?.[1] ? decodeURIComponent(match[1]) : null;
  }

  if (!token) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required.');
  }

  const payload = await verifyAccessToken(token, c.env.SESSION_SIGNING_SECRET);
  if (!payload) {
    throw new AppError(401, 'INVALID_TOKEN', 'Session token is invalid or expired.');
  }

  // Verify session is active and not revoked/expired in D1
  const sessionRow = await c.env.DB.prepare(
    `SELECT s.id, s.user_id, s.expires_at, s.revoked_at, u.email, u.account_status,
            COALESCE(p.timezone, 'UTC') AS timezone
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN user_profiles p ON p.user_id = u.id
     WHERE s.id = ? AND s.user_id = ?`
  )
    .bind(payload.sid, payload.sub)
    .first<{
      id: string;
      user_id: string;
      expires_at: string;
      revoked_at: string | null;
      email: string;
      account_status: string;
      timezone: string;
    }>();

  if (!sessionRow || sessionRow.revoked_at !== null || sessionRow.expires_at <= nowUtcIso()) {
    throw new AppError(401, 'SESSION_EXPIRED', 'Session has expired or been revoked.');
  }

  if (sessionRow.account_status !== 'active') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active.');
  }

  c.set('auth', {
    userId: sessionRow.user_id,
    sessionId: sessionRow.id,
    email: sessionRow.email,
    timezone: sessionRow.timezone,
  });

  await next();
};
