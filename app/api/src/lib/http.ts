// Small helpers shared by the routes.
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import rateLimit from 'express-rate-limit';
import type { ZodError } from 'zod';

/**
 * A "no" that the caller should be told about, with its HTTP status: 409
 * when something changed in the meantime, 422 when a rule forbids it.
 * Throwing it inside a database transaction also undoes that transaction,
 * so a half-finished change is never left behind.
 */
export class Refusal extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Wraps a route so that a Refusal becomes its answer, and an unexpected
 * error (the database is down, say) reaches the error handler in app.ts and
 * becomes a tidy "500" answer, instead of leaving the request hanging.
 */
export function handle(route: (req: Request, res: Response, next: NextFunction) => Promise<void>): RequestHandler {
  return (req, res, next) => {
    route(req, res, next).catch((error: unknown) => {
      if (error instanceof Refusal) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      next(error);
    });
  };
}

/**
 * Allows `limit` requests per `minutes` from one internet address, then answers 429.
 * With `onlyWhen`, only the requests it says yes to are counted.
 */
export function limiter(limit: number, minutes: number, message: string, onlyWhen?: (req: Request) => boolean) {
  return rateLimit({
    windowMs: minutes * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: message },
    ...(onlyWhen ? { skip: (req: Request) => !onlyWhen(req) } : {}),
  });
}

/** The first problem zod found, in words a person can act on. */
export const firstProblem = (error: ZodError, fallback: string): string => error.issues[0]?.message ?? fallback;
