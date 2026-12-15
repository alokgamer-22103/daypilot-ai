import type { Context } from 'hono';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function errorResponse(c: Context, err: unknown) {
  const requestId = c.get('requestId') ?? 'unknown';

  if (err instanceof AppError) {
    return c.json(
      {
        error: {
          code: err.code,
          message: err.message,
          details: err.details ?? null,
          requestId,
        },
      },
      err.statusCode as 400
    );
  }

  // Never leak raw stack traces or secrets in production responses
  return c.json(
    {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred.',
        requestId,
      },
    },
    500
  );
}
