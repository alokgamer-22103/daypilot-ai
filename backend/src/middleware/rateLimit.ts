import type { MiddlewareHandler } from 'hono';
import type { AppVariables, Env } from '../types/env';
import { AppError } from '../utils/errors';

interface Bucket {
  count: number;
  resetAt: number;
}

// Per-isolate sliding-window rate limiter (for multi-POP production, pair with Cloudflare Rate Limiting rules)
const buckets = new Map<string, Bucket>();

export function rateLimit(options: { maxRequests: number; windowMs: number; keyPrefix: string }): MiddlewareHandler<{
  Bindings: Env;
  Variables: AppVariables;
}> {
  return async (c, next) => {
    const ip = c.req.header('CF-Connecting-IP') ?? c.req.header('X-Forwarded-For') ?? 'local';
    const userId = c.get('auth')?.userId ?? 'anon';
    const key = `${options.keyPrefix}:${userId}:${ip}`;
    const now = Date.now();

    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
    } else {
      current.count += 1;
      if (current.count > options.maxRequests) {
        c.header('Retry-After', String(Math.ceil((current.resetAt - now) / 1000)));
        throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Please slow down and try again.');
      }
    }

    if (buckets.size > 5000) {
      for (const [k, v] of buckets.entries()) {
        if (v.resetAt <= now) buckets.delete(k);
      }
    }

    await next();
  };
}
