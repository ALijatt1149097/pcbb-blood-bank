// Login tokens and permission checks.
//
// After a successful login the API puts a signed token (a JWT) in a cookie.
// The browser sends that cookie back with every request, and requireAuth
// reads it to learn who is calling. requireRole then checks what they may do.
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { config } from '../config.js';
import { prisma } from '../lib/prisma.js';

export const COOKIE_NAME = 'pcbb_session';
const TOKEN_LIFETIME_SECONDS = 60 * 60 * 8; // one working shift

export interface SessionUser {
  id: string;
  role: Role;
  hospitalId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

/** Starts a session. `tokenVersion` comes from the user's row in the database. */
export function setSessionCookie(res: Response, user: SessionUser & { tokenVersion: number }): void {
  const token = jwt.sign({ v: user.tokenVersion }, config.jwtSecret, {
    subject: user.id,
    algorithm: 'HS256',
    expiresIn: TOKEN_LIFETIME_SECONDS,
  });
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true, // page scripts cannot read it, which blunts cookie theft
    sameSite: 'lax', // not sent on cross-site form posts
    secure: config.isProduction, // HTTPS only when deployed
    maxAge: TOKEN_LIFETIME_SECONDS * 1000,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

type SessionCheck = { user: SessionUser } | { user: null; message: string };

/** Works out who is calling from the login cookie, or says why nobody is signed in. */
async function readSession(req: Request, res: Response): Promise<SessionCheck> {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return { user: null, message: 'Please sign in' };

  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
  } catch {
    return { user: null, message: 'Your session has expired. Please sign in again' };
  }
  // The token proves who signed in. The database says whether that sign-in
  // still counts: the account must still exist, must not have been turned
  // off by an administrator, and its password must not have changed since
  // (tokenVersion). The role is read fresh as well, so a change of role
  // takes effect at once.
  const user = await prisma.user.findUnique({
    where: { id: String(payload.sub) },
    select: { id: true, role: true, hospitalId: true, tokenVersion: true, disabledAt: true },
  });
  if (!user || user.disabledAt || user.tokenVersion !== payload.v) {
    clearSessionCookie(res);
    return { user: null, message: 'Your session has ended. Please sign in again' };
  }
  return { user: { id: user.id, role: user.role, hospitalId: user.hospitalId } };
}

/** Lets the request through only when someone is signed in. Everyone else gets 401. */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const session = await readSession(req, res);
    if (!session.user) {
      res.status(401).json({ error: session.message });
      return;
    }
    req.user = session.user;
    next();
  } catch (error) {
    next(error);
  }
}

/**
 * For the few routes anyone may call: notes who is signed in, if anyone, and
 * never refuses. It gives no access by itself; a route that uses it must
 * treat a missing req.user as "a visitor".
 */
export async function optionalAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const session = await readSession(req, res);
    if (session.user) req.user = session.user;
    next();
  } catch (error) {
    next(error);
  }
}

/** Allows the request only when the signed-in user has one of the given roles. */
export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ error: 'You do not have permission to do this' });
      return;
    }
    next();
  };
}
