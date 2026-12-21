// Login tokens and permission checks.
//
// After a successful login the API puts a signed token (a JWT) in a cookie.
// The browser sends that cookie back with every request, and requireAuth
// reads it to learn who is calling. requireRole then checks what they may do.
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { config } from '../config.js';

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

export function setSessionCookie(res: Response, user: SessionUser): void {
  const token = jwt.sign({ role: user.role, hospitalId: user.hospitalId }, config.jwtSecret, {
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

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) {
    res.status(401).json({ error: 'Please sign in' });
    return;
  }
  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    req.user = {
      id: String(payload.sub),
      role: payload.role as Role,
      hospitalId: (payload.hospitalId as string | null) ?? null,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Your session has expired. Please sign in again' });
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
