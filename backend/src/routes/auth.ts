import { Hono } from 'hono';
import type { AppVariables, Env } from '../types/env';
import {
  forgotPasswordSchema,
  googleAuthSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
} from '../validators/schemas';
import {
  generateRandomToken,
  generateUuid,
  hashPassword,
  sha256Base64Url,
  signAccessToken,
  verifyPassword,
} from '../utils/crypto';
import { AppError } from '../utils/errors';
import { nowUtcIso } from '../utils/time';
import { requireAuth } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';

const authRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const ACCESS_TTL_SECONDS = 900; // 15 minutes

async function createSessionTokens(
  db: D1Database,
  signingSecret: string,
  user: { id: string; email: string },
  meta: { deviceName?: string; platform?: string }
) {
  const sessionId = generateUuid();
  const refreshToken = generateRandomToken(32);
  const refreshTokenHash = await sha256Base64Url(refreshToken);
  const now = nowUtcIso();
  const expiresAt = new Date(Date.now() + REFRESH_TTL_MS).toISOString();

  await db
    .prepare(
      `INSERT INTO sessions (id, user_id, refresh_token_hash, device_name, platform, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      sessionId,
      user.id,
      refreshTokenHash,
      meta.deviceName ?? null,
      meta.platform ?? 'other',
      expiresAt,
      now,
      now
    )
    .run();

  const accessToken = await signAccessToken(
    { sub: user.id, sid: sessionId, email: user.email },
    signingSecret,
    ACCESS_TTL_SECONDS
  );

  return {
    sessionId,
    accessToken,
    refreshToken,
    expiresInSeconds: ACCESS_TTL_SECONDS,
  };
}

async function initializeUserRecords(
  db: D1Database,
  userId: string,
  name: string,
  timezone: string,
  now: string
) {
  await db.batch([
    db
      .prepare(
        `INSERT INTO user_profiles (id, user_id, name, timezone, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(generateUuid(), userId, name, timezone, now, now),
    db
      .prepare(
        `INSERT INTO ai_provider_settings (id, user_id, provider, created_at, updated_at)
         VALUES (?, ?, 'none', ?, ?)`
      )
      .bind(generateUuid(), userId, now, now),
    db
      .prepare(
        `INSERT INTO notification_preferences (id, user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?)`
      )
      .bind(generateUuid(), userId, now, now),
    db
      .prepare(
        `INSERT INTO sync_versions (id, user_id, entity_version, last_synced_at, updated_at)
         VALUES (?, ?, 1, ?, ?)`
      )
      .bind(generateUuid(), userId, now, now),
  ]);
}

authRoutes.post(
  '/register',
  rateLimit({ maxRequests: 15, windowMs: 60_000, keyPrefix: 'auth_register' }),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid registration details.', parsed.error.flatten());
    }

    const email = parsed.data.email.toLowerCase();
    const existing = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (existing) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    }

    const userId = generateUuid();
    const now = nowUtcIso();
    const { hash, salt } = await hashPassword(parsed.data.password);

    await c.env.DB.prepare(
      `INSERT INTO users (id, email, password_hash, password_salt, email_verified, onboarding_completed, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, 0, ?, ?)`
    )
      .bind(userId, email, hash, salt, now, now)
      .run();

    await initializeUserRecords(c.env.DB, userId, parsed.data.name, parsed.data.timezone, now);

    // Create email verification token (delivery via email provider in production)
    const verifyToken = generateRandomToken(24);
    const verifyTokenHash = await sha256Base64Url(verifyToken);
    const verifyExpires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await c.env.DB.prepare(
      `INSERT INTO auth_tokens (id, user_id, token_type, token_hash, expires_at, created_at)
       VALUES (?, ?, 'email_verify', ?, ?, ?)`
    )
      .bind(generateUuid(), userId, verifyTokenHash, verifyExpires, now)
      .run();

    const tokens = await createSessionTokens(
      c.env.DB,
      c.env.SESSION_SIGNING_SECRET,
      { id: userId, email },
      { deviceName: parsed.data.deviceName, platform: parsed.data.platform }
    );

    return c.json(
      {
        user: {
          id: userId,
          email,
          name: parsed.data.name,
          timezone: parsed.data.timezone,
          emailVerified: false,
          onboardingCompleted: false,
        },
        ...tokens,
      },
      201
    );
  }
);

authRoutes.post(
  '/login',
  rateLimit({ maxRequests: 20, windowMs: 60_000, keyPrefix: 'auth_login' }),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid email or password format.');
    }

    const email = parsed.data.email.toLowerCase();
    const user = await c.env.DB.prepare(
      `SELECT u.id, u.email, u.password_hash, u.password_salt, u.email_verified,
              u.account_status, u.onboarding_completed, p.name, p.timezone
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE u.email = ?`
    )
      .bind(email)
      .first<{
        id: string;
        email: string;
        password_hash: string | null;
        password_salt: string | null;
        email_verified: number;
        account_status: string;
        onboarding_completed: number;
        name: string | null;
        timezone: string | null;
      }>();

    if (!user || !user.password_hash || !user.password_salt) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const valid = await verifyPassword(parsed.data.password, user.password_hash, user.password_salt);
    if (!valid) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    if (user.account_status !== 'active') {
      throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active.');
    }

    const tokens = await createSessionTokens(
      c.env.DB,
      c.env.SESSION_SIGNING_SECRET,
      { id: user.id, email: user.email },
      { deviceName: parsed.data.deviceName, platform: parsed.data.platform }
    );

    return c.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name ?? 'DayPilot User',
        timezone: user.timezone ?? 'UTC',
        emailVerified: Boolean(user.email_verified),
        onboardingCompleted: Boolean(user.onboarding_completed),
      },
      ...tokens,
    });
  }
);

authRoutes.post(
  '/google',
  rateLimit({ maxRequests: 20, windowMs: 60_000, keyPrefix: 'auth_google' }),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = googleAuthSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid Google authentication payload.', parsed.error.flatten());
    }

    let idToken = parsed.data.idToken;

    // Exchange authorization code + PKCE verifier if provided
    if (!idToken && parsed.data.code) {
      if (!c.env.GOOGLE_CLIENT_ID) {
        throw new AppError(501, 'GOOGLE_NOT_CONFIGURED', 'Google OAuth client ID is not configured on the server.');
      }
      const tokenParams = new URLSearchParams({
        code: parsed.data.code,
        client_id: c.env.GOOGLE_CLIENT_ID,
        grant_type: 'authorization_code',
      });
      if (c.env.GOOGLE_CLIENT_SECRET) {
        tokenParams.set('client_secret', c.env.GOOGLE_CLIENT_SECRET);
      }
      if (parsed.data.codeVerifier) {
        tokenParams.set('code_verifier', parsed.data.codeVerifier);
      }
      if (parsed.data.redirectUri) {
        tokenParams.set('redirect_uri', parsed.data.redirectUri);
      }

      const exchangeRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenParams.toString(),
      });

      if (!exchangeRes.ok) {
        throw new AppError(401, 'GOOGLE_AUTH_FAILED', 'Could not exchange Google authorization code.');
      }

      const exchangeJson = (await exchangeRes.json()) as { id_token?: string };
      idToken = exchangeJson.id_token;
    }

    if (!idToken) {
      throw new AppError(401, 'GOOGLE_AUTH_FAILED', 'Missing Google ID token.');
    }

    // Verify ID token via Google's tokeninfo endpoint
    const verifyRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
    );
    if (!verifyRes.ok) {
      throw new AppError(401, 'INVALID_GOOGLE_TOKEN', 'Google ID token verification failed.');
    }

    const tokenInfo = (await verifyRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: string;
      name?: string;
      aud?: string;
    };

    if (!tokenInfo.sub || !tokenInfo.email || tokenInfo.email_verified !== 'true') {
      throw new AppError(401, 'INVALID_GOOGLE_TOKEN', 'Google account email is not verified.');
    }

    if (c.env.GOOGLE_CLIENT_ID && tokenInfo.aud !== c.env.GOOGLE_CLIENT_ID) {
      throw new AppError(401, 'INVALID_GOOGLE_AUDIENCE', 'Google token audience mismatch.');
    }

    const email = tokenInfo.email.toLowerCase();
    const now = nowUtcIso();

    let user = await c.env.DB.prepare(
      `SELECT u.id, u.email, u.google_sub, u.onboarding_completed, u.account_status, p.name, p.timezone
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id
       WHERE u.google_sub = ? OR u.email = ?`
    )
      .bind(tokenInfo.sub, email)
      .first<{
        id: string;
        email: string;
        google_sub: string | null;
        onboarding_completed: number;
        account_status: string;
        name: string | null;
        timezone: string | null;
      }>();

    if (!user) {
      const userId = generateUuid();
      const displayName = tokenInfo.name?.trim() || email.split('@')[0] || 'DayPilot User';
      const timezone = parsed.data.timezone ?? 'UTC';

      await c.env.DB.prepare(
        `INSERT INTO users (id, email, google_sub, email_verified, onboarding_completed, created_at, updated_at)
         VALUES (?, ?, ?, 1, 0, ?, ?)`
      )
        .bind(userId, email, tokenInfo.sub, now, now)
        .run();

      await initializeUserRecords(c.env.DB, userId, displayName, timezone, now);

      user = {
        id: userId,
        email,
        google_sub: tokenInfo.sub,
        onboarding_completed: 0,
        account_status: 'active',
        name: displayName,
        timezone,
      };
    } else {
      if (user.account_status !== 'active') {
        throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active.');
      }
      if (!user.google_sub) {
        await c.env.DB.prepare(
          'UPDATE users SET google_sub = ?, email_verified = 1, updated_at = ? WHERE id = ?'
        )
          .bind(tokenInfo.sub, now, user.id)
          .run();
      }
    }

    const tokens = await createSessionTokens(
      c.env.DB,
      c.env.SESSION_SIGNING_SECRET,
      { id: user.id, email: user.email },
      { deviceName: parsed.data.deviceName, platform: parsed.data.platform }
    );

    return c.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name ?? 'DayPilot User',
        timezone: user.timezone ?? 'UTC',
        emailVerified: true,
        onboardingCompleted: Boolean(user.onboarding_completed),
      },
      ...tokens,
    });
  }
);

authRoutes.post('/refresh', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = refreshSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Refresh token is required.');
  }

  const tokenHash = await sha256Base64Url(parsed.data.refreshToken);
  const now = nowUtcIso();

  const session = await c.env.DB.prepare(
    `SELECT s.id, s.user_id, s.expires_at, s.revoked_at, u.email, u.account_status
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.refresh_token_hash = ?`
  )
    .bind(tokenHash)
    .first<{
      id: string;
      user_id: string;
      expires_at: string;
      revoked_at: string | null;
      email: string;
      account_status: string;
    }>();

  if (!session || session.revoked_at !== null || session.expires_at <= now) {
    throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is invalid or expired.');
  }

  if (session.account_status !== 'active') {
    throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is not active.');
  }

  // Rotate refresh token
  const newRefreshToken = generateRandomToken(32);
  const newRefreshHash = await sha256Base64Url(newRefreshToken);
  const newExpiresAt = new Date(Date.now() + REFRESH_TTL_MS).toISOString();

  await c.env.DB.prepare(
    `UPDATE sessions SET refresh_token_hash = ?, expires_at = ?, updated_at = ? WHERE id = ?`
  )
    .bind(newRefreshHash, newExpiresAt, now, session.id)
    .run();

  const accessToken = await signAccessToken(
    { sub: session.user_id, sid: session.id, email: session.email },
    c.env.SESSION_SIGNING_SECRET,
    ACCESS_TTL_SECONDS
  );

  return c.json({
    accessToken,
    refreshToken: newRefreshToken,
    expiresInSeconds: ACCESS_TTL_SECONDS,
  });
});

authRoutes.post('/logout', requireAuth, async (c) => {
  const auth = c.get('auth')!;
  const allDevices = c.req.query('all') === 'true';
  const now = nowUtcIso();

  if (allDevices) {
    await c.env.DB.prepare(
      'UPDATE sessions SET revoked_at = ?, updated_at = ? WHERE user_id = ? AND revoked_at IS NULL'
    )
      .bind(now, now, auth.userId)
      .run();
  } else {
    await c.env.DB.prepare('UPDATE sessions SET revoked_at = ?, updated_at = ? WHERE id = ? AND user_id = ?')
      .bind(now, now, auth.sessionId, auth.userId)
      .run();
  }

  return c.json({ ok: true });
});

authRoutes.post(
  '/forgot-password',
  rateLimit({ maxRequests: 10, windowMs: 60_000, keyPrefix: 'auth_forgot' }),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = forgotPasswordSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Valid email is required.');
    }

    const email = parsed.data.email.toLowerCase();
    const user = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?')
      .bind(email)
      .first<{ id: string }>();

    if (user) {
      const resetToken = generateRandomToken(24);
      const resetHash = await sha256Base64Url(resetToken);
      const now = nowUtcIso();
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

      await c.env.DB.prepare(
        `INSERT INTO auth_tokens (id, user_id, token_type, token_hash, expires_at, created_at)
         VALUES (?, ?, 'password_reset', ?, ?, ?)`
      )
        .bind(generateUuid(), user.id, resetHash, expiresAt, now)
        .run();
    }

    // Always return generic success to prevent account enumeration
    return c.json({
      ok: true,
      message: 'If an account exists for this email, a password reset link has been generated.',
    });
  }
);

authRoutes.post(
  '/reset-password',
  rateLimit({ maxRequests: 10, windowMs: 60_000, keyPrefix: 'auth_reset' }),
  async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = resetPasswordSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid reset token or password strength.');
    }

    const tokenHash = await sha256Base64Url(parsed.data.token);
    const now = nowUtcIso();

    const tokenRow = await c.env.DB.prepare(
      `SELECT id, user_id, expires_at, used_at FROM auth_tokens
       WHERE token_hash = ? AND token_type = 'password_reset'`
    )
      .bind(tokenHash)
      .first<{ id: string; user_id: string; expires_at: string; used_at: string | null }>();

    if (!tokenRow || tokenRow.used_at !== null || tokenRow.expires_at <= now) {
      throw new AppError(400, 'INVALID_RESET_TOKEN', 'Password reset token is invalid or expired.');
    }

    const { hash, salt } = await hashPassword(parsed.data.newPassword);

    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?').bind(
        hash,
        salt,
        now,
        tokenRow.user_id
      ),
      c.env.DB.prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ?').bind(now, tokenRow.id),
      c.env.DB.prepare(
        'UPDATE sessions SET revoked_at = ?, updated_at = ? WHERE user_id = ? AND revoked_at IS NULL'
      ).bind(now, now, tokenRow.user_id),
    ]);

    return c.json({ ok: true });
  }
);

export default authRoutes;
