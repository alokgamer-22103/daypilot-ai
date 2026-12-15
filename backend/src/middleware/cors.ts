import type { MiddlewareHandler } from 'hono';
import type { AppVariables, Env } from '../types/env';

const DEFAULT_ORIGINS = ['http://localhost:8080', 'http://localhost:3000', 'app://daypilot.ai'];

export const corsMiddleware: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (c, next) => {
  const origin = c.req.header('Origin');
  const allowedRaw = c.env.ALLOWED_ORIGINS ?? DEFAULT_ORIGINS.join(',');
  const allowlist = allowedRaw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (origin && allowlist.includes(origin)) {
    c.header('Access-Control-Allow-Origin', origin);
    c.header('Vary', 'Origin');
    c.header('Access-Control-Allow-Credentials', 'true');
    c.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    c.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Request-Id, X-CSRF-Token');
  }

  // CSRF check for cookie-authenticated state-changing requests
  const method = c.req.method.toUpperCase();
  const hasCookieAuth = Boolean(c.req.header('Cookie')?.includes('dp_session='));
  const hasBearerAuth = Boolean(c.req.header('Authorization')?.startsWith('Bearer '));
  if (hasCookieAuth && !hasBearerAuth && ['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
    const csrfHeader = c.req.header('X-CSRF-Token');
    if (!csrfHeader || (origin && !allowlist.includes(origin))) {
      return c.json({ error: { code: 'CSRF_FAILED', message: 'Invalid CSRF token or origin.' } }, 403);
    }
  }

  if (method === 'OPTIONS') {
    return c.body(null, 204);
  }

  await next();
};
