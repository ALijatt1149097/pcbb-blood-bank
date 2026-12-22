// Small helpers shared by the routes.
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import rateLimit from 'express-rate-limit';
import type { ZodError } from 'zod';

/**
 * Wraps a route so that an unexpected error (the database is down, say)
 * reaches the error handler in app.ts and becomes a tidy "500" answer,
 * instead of leaving the request hanging.
 */
export function handle(route: (req: Request, res: Response, next: NextFunction) => Promise<void>): RequestHandler {
  return (req, res, next) => {
    route(req, res, next).catch(next);
  };
}

/** Allows `limit` requests per `minutes` from one internet address, then answers 429. */
export function limiter(limit: number, minutes: number, message: string) {
  return rateLimit({
    windowMs: minutes * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: message },
  });
}

/** The first problem zod found, in words a person can act on. */
export const firstProblem = (error: ZodError, fallback: string): string => error.issues[0]?.message ?? fallback;
