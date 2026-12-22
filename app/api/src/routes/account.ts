// What a signed-in person can do with their own account: see their record,
// and change their password, login email or recovery code.
//
// Each change asks for the current password again. A session left open on a
// shared computer, or a stolen login cookie, is then not enough to take the
// account over.
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import {
  checkPassword, codeFingerprint, codeMatches, hashPassword, newRecoveryCode, passwordProblem, personalParts,
} from '../lib/credentials.js';
import { donationView, donorDetail } from '../lib/donorRecord.js';
import { firstProblem, handle, limiter } from '../lib/http.js';
import { decrypt, encrypt, maskCnic } from '../lib/pii.js';
import { emailField, passwordField, phoneField } from '../lib/validation.js';
import { requireAuth, setSessionCookie } from '../middleware/auth.js';
import { publicUser } from './auth.js';

export const accountRouter = Router();
accountRouter.use(requireAuth);

// The current password is checked on every change, so limit the guessing.
const changeLimiter = limiter(10, 15, 'Too many attempts. Try again in a few minutes');

accountRouter.get('/', handle(async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: req.user!.id },
    include: { hospital: true, donor: { include: { donations: { orderBy: { donatedAt: 'desc' } } } } },
  });
  const cnic = user.cnicEnc ? decrypt(user.cnicEnc, 'user.cnic') : null;
  res.json({
    user: {
      ...publicUser(user),
      // Masked even for the owner: they know their own number, and the
      // screen may be seen by someone standing behind them.
      cnic: cnic ? maskCnic(cnic) : null,
      passwordChangedAt: user.passwordChangedAt,
      hasRecoveryCode: user.recoveryCodeHash !== null,
      // False for a person who signs in with Google only and has not added a password.
      hasPassword: user.passwordHash !== null,
      // Which Google account opens this account, if any. Never Google's own number for it.
      google: user.googleSub ? { email: user.googleEmail, connectedAt: user.googleLinkedAt } : null,
    },
    donor: user.donor ? { ...donorDetail(user.donor, true), cnic: cnic ? maskCnic(cnic) : null } : null,
    // Staff notes stay with staff.
    donations: (user.donor?.donations ?? []).map((d) => ({ ...donationView(d), notes: undefined })),
  });
}));

/** Loads the signed-in user and confirms the password they just typed. */
async function confirmPassword(userId: string, password: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { hospital: true } });
  return user && (await checkPassword(password, user.passwordHash)) ? user : null;
}

const WRONG_PASSWORD = 'Your current password is not correct';

const passwordSchema = z.object({ currentPassword: passwordField, newPassword: passwordField });

accountRouter.post('/password', changeLimiter, handle(async (req, res) => {
  const parsed = passwordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Enter your current and new password') });
    return;
  }
  const { currentPassword, newPassword } = parsed.data;
  const user = await confirmPassword(req.user!.id, currentPassword);
  if (!user) {
    await audit(req, 'PASSWORD_CHANGE_FAILED', 'User', req.user!.id);
    res.status(403).json({ error: WRONG_PASSWORD });
    return;
  }
  if (newPassword === currentPassword) {
    res.status(400).json({ error: 'The new password must be different from the current one' });
    return;
  }
  const cnic = user.cnicEnc ? decrypt(user.cnicEnc, 'user.cnic') : undefined;
  const problem = passwordProblem(newPassword, personalParts(user.email, user.fullName, cnic));
  if (problem) {
    res.status(400).json({ error: problem });
    return;
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(newPassword), passwordChangedAt: new Date(), tokenVersion: { increment: 1 } },
  });
  // Every other device is now signed out. This one gets a fresh session.
  setSessionCookie(res, updated);
  await audit(req, 'PASSWORD_CHANGED', 'User', user.id);
  res.status(204).end();
}));

// A person who created their account with "Continue with Google" has no
// password. They can add one here. There is no current password to ask for,
// so the recovery code from registration is asked instead: something only
// the owner has, and that a session left open on a shared computer does not
// give away. The code works once, so a fresh one is handed back.
const firstPasswordSchema = z.object({
  recoveryCode: z.string({ message: 'Enter your recovery code' }).trim().min(8, 'Enter your recovery code').max(40, 'That code is too long'),
  newPassword: passwordField,
});

accountRouter.post('/password/first', changeLimiter, handle(async (req, res) => {
  const parsed = firstPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Enter your recovery code and a new password') });
    return;
  }
  const { recoveryCode, newPassword } = parsed.data;
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (user.passwordHash !== null) {
    res.status(400).json({ error: 'This account already has a password. Use "Change password"' });
    return;
  }
  if (!user.cnicHash || !codeMatches(recoveryCode, user.cnicHash, user.recoveryCodeHash)) {
    await audit(req, 'PASSWORD_ADD_FAILED', 'User', user.id);
    res.status(403).json({ error: 'That recovery code is not correct' });
    return;
  }
  const cnic = user.cnicEnc ? decrypt(user.cnicEnc, 'user.cnic') : undefined;
  const problem = passwordProblem(newPassword, personalParts(user.email, user.fullName, cnic));
  if (problem) {
    res.status(400).json({ error: problem });
    return;
  }

  const nextCode = newRecoveryCode();
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await hashPassword(newPassword),
      passwordChangedAt: new Date(),
      tokenVersion: { increment: 1 },
      recoveryCodeHash: codeFingerprint(nextCode, user.cnicHash),
    },
  });
  // Every other device is now signed out. This one gets a fresh session.
  setSessionCookie(res, updated);
  await audit(req, 'PASSWORD_ADDED', 'User', user.id);
  res.json({ recoveryCode: nextCode });
}));

const emailSchema = z.object({ currentPassword: passwordField, newEmail: emailField });

accountRouter.post('/email', changeLimiter, handle(async (req, res) => {
  const parsed = emailSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Enter your password and the new email') });
    return;
  }
  const { currentPassword, newEmail } = parsed.data;
  const user = await confirmPassword(req.user!.id, currentPassword);
  if (!user) {
    await audit(req, 'LOGIN_ID_CHANGE_FAILED', 'User', req.user!.id);
    res.status(403).json({ error: WRONG_PASSWORD });
    return;
  }
  if (newEmail === user.email) {
    res.status(400).json({ error: 'That is already your login email' });
    return;
  }
  if (await prisma.user.findUnique({ where: { email: newEmail }, select: { id: true } })) {
    res.status(409).json({ error: 'This email is already used by another account. Choose a different one' });
    return;
  }
  const updated = await prisma.user.update({ where: { id: user.id }, data: { email: newEmail }, include: { hospital: true } });
  await audit(req, 'LOGIN_ID_CHANGED', 'User', user.id);
  res.json(publicUser(updated));
}));

const confirmSchema = z.object({ currentPassword: passwordField });

accountRouter.post('/recovery-code', changeLimiter, handle(async (req, res) => {
  const parsed = confirmSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter your current password' });
    return;
  }
  const user = await confirmPassword(req.user!.id, parsed.data.currentPassword);
  if (!user) {
    await audit(req, 'RECOVERY_CODE_FAILED', 'User', req.user!.id);
    res.status(403).json({ error: WRONG_PASSWORD });
    return;
  }
  if (!user.cnicHash) {
    res.status(400).json({ error: 'Recovery codes are for accounts created with a CNIC. Ask an administrator to reset a staff account' });
    return;
  }
  const recoveryCode = newRecoveryCode();
  await prisma.user.update({ where: { id: user.id }, data: { recoveryCodeHash: codeFingerprint(recoveryCode, user.cnicHash) } });
  await audit(req, 'RECOVERY_CODE_RENEWED', 'User', user.id);
  res.json({ recoveryCode });
}));

const phoneSchema = z.object({ phone: phoneField });

// A phone number is not a way into the account, so no password is asked here.
accountRouter.post('/phone', changeLimiter, handle(async (req, res) => {
  const parsed = phoneSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Enter a mobile number') });
    return;
  }
  const donor = await prisma.donor.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
  if (!donor) {
    res.status(404).json({ error: 'This account has no donor record' });
    return;
  }
  await prisma.donor.update({ where: { id: donor.id }, data: { phoneEnc: encrypt(parsed.data.phone, 'donor.phone') } });
  await audit(req, 'PHONE_CHANGED', 'Donor', donor.id);
  res.status(204).end();
}));
