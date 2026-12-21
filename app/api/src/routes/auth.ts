// Sign in, sign out and "who am I".
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { clearSessionCookie, requireAuth, setSessionCookie } from '../middleware/auth.js';

export const authRouter = Router();

// Slows down password guessing: 10 attempts per 15 minutes from one address.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Try again in a few minutes' },
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
});

// A real bcrypt hash of a random string. Comparing against it when the email
// is unknown keeps the response time the same, so attackers cannot tell
// which emails exist.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomUUID(), 12);

authRouter.post('/login', loginLimiter, async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email and password' });
    return;
  }
  const { email, password } = parsed.data;

  const user = await prisma.user.findUnique({ where: { email }, include: { hospital: true } });
  const passwordOk = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !passwordOk) {
    await audit(req, 'LOGIN_FAILED', 'User', user?.id, email);
    res.status(401).json({ error: 'Wrong email or password' });
    return;
  }

  setSessionCookie(res, { id: user.id, role: user.role, hospitalId: user.hospitalId });
  req.user = { id: user.id, role: user.role, hospitalId: user.hospitalId };
  await audit(req, 'LOGIN', 'User', user.id);
  res.json({
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    hospital: user.hospital?.name ?? null,
  });
});

authRouter.post('/logout', requireAuth, async (req, res) => {
  await audit(req, 'LOGOUT', 'User', req.user!.id);
  clearSessionCookie(res);
  res.status(204).end();
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.id },
    include: { hospital: true },
  });
  if (!user) {
    clearSessionCookie(res);
    res.status(401).json({ error: 'Please sign in' });
    return;
  }
  res.json({
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    hospital: user.hospital?.name ?? null,
  });
});
