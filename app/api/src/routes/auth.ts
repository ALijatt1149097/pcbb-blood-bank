// Everything a visitor can do before they are signed in: sign in, create an
// account, and get back into an account. Plus sign out and "who am I".
import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import {
  checkPassword, codeFingerprint, codeMatches, hashPassword, newRecoveryCode, passwordProblem, personalParts,
  STAFF_CODE_MAX_TRIES,
} from '../lib/credentials.js';
import { newDonorData } from '../lib/donorRecord.js';
import { firstProblem, handle, limiter } from '../lib/http.js';
import { failIdentity, proveIdentity } from '../lib/identity.js';
import { encrypt } from '../lib/pii.js';
import { DEFAULT_PAUSED_MESSAGE, siteSettings } from '../lib/settings.js';
import { clearFailedChecks } from '../lib/throttle.js';
import { bloodGroupField, emailField, identityFields, passwordField, phoneField } from '../lib/validation.js';
import { clearSessionCookie, optionalAuth, requireAuth, setSessionCookie } from '../middleware/auth.js';

export const authRouter = Router();

// Each of these slows down guessing from one internet address.
const loginLimiter = limiter(10, 15, 'Too many sign-in attempts. Try again in a few minutes');
const registerLimiter = limiter(10, 15, 'Too many attempts to create an account. Try again in a few minutes');
const recoverLimiter = limiter(10, 15, 'Too many attempts. Try again in a few minutes');

type UserWithHospital = Prisma.UserGetPayload<{ include: { hospital: true } }>;

/** What the web app may know about the signed-in user. Never the password hash or codes. */
export function publicUser(user: UserWithHospital) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    hospital: user.hospital?.name ?? null,
    nadraVerified: user.nadraVerifiedAt !== null,
  };
}

// ------------------------------------------------------------------ Sign in

const loginSchema = z.object({ email: emailField, password: passwordField });

authRouter.post('/login', loginLimiter, handle(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email and password' });
    return;
  }
  const { email, password } = parsed.data;

  const user = await prisma.user.findUnique({ where: { email }, include: { hospital: true } });
  const passwordOk = await checkPassword(password, user?.passwordHash);
  if (!user || !passwordOk) {
    await audit(req, 'LOGIN_FAILED', 'User', user?.id, email);
    res.status(401).json({ error: 'Wrong email or password' });
    return;
  }

  // An administrator turned this account off. It is said only now, after
  // the right password, so that it tells a stranger nothing about which
  // accounts exist.
  if (user.disabledAt) {
    req.user = { id: user.id, role: user.role, hospitalId: user.hospitalId };
    await audit(req, 'LOGIN_REFUSED', 'User', user.id, 'account is turned off');
    res.status(403).json({ error: 'This account has been turned off. Ask an administrator to turn it back on' });
    return;
  }

  setSessionCookie(res, user);
  req.user = { id: user.id, role: user.role, hospitalId: user.hospitalId };
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit(req, 'LOGIN', 'User', user.id);
  res.json(publicUser(user));
}));

authRouter.post('/logout', requireAuth, handle(async (req, res) => {
  await audit(req, 'LOGOUT', 'User', req.user!.id);
  clearSessionCookie(res);
  res.status(204).end();
}));

// The web app asks this when it opens: "is somebody signed in on this
// browser?". Unlike /me below it answers 200 either way, because for a
// visitor on the home page "nobody" is a normal answer, not an error.
authRouter.get('/session', optionalAuth, handle(async (req, res) => {
  res.set('Cache-Control', 'no-store'); // the answer changes at sign-in and sign-out
  const user = req.user ? await prisma.user.findUnique({ where: { id: req.user.id }, include: { hospital: true } }) : null;
  res.json({ user: user ? publicUser(user) : null });
}));

authRouter.get('/me', requireAuth, handle(async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, include: { hospital: true } });
  if (!user) {
    clearSessionCookie(res);
    res.status(401).json({ error: 'Please sign in' });
    return;
  }
  res.json(publicUser(user));
}));

// ------------------------------------------------------- Create an account
//
// Anyone may call this, so it is written to give nothing away:
//   - It only succeeds when the ID service confirms the CNIC, date of birth
//     and card issue date together. A made-up person is refused.
//   - A failed check gets one general message, whatever was wrong.
//   - Name and address are taken from the ID service and are never sent
//     back to the browser by this route.
//   - "This CNIC already has an account" is only said after the card details
//     were proven, so it cannot be used to find out who is registered.

const NOT_VERIFIED =
  'We could not verify these details with NADRA. Check the CNIC, date of birth and card issue date, then try again';

const registerSchema = z.object({
  ...identityFields,
  email: emailField,
  password: passwordField,
  phone: phoneField,
  bloodGroup: bloodGroupField.nullish(),
});

authRouter.post('/register', registerLimiter, handle(async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Check the details and try again') });
    return;
  }
  const { cnic, dateOfBirth, cnicIssueDate, email, password, phone, bloodGroup } = parsed.data;

  // An administrator can pause sign-up from the admin control panel, for
  // example while a flood of fake registrations is being dealt with.
  const { registration } = await siteSettings();
  if (!registration.open) {
    res.status(403).json({ error: registration.message || DEFAULT_PAUSED_MESSAGE, code: 'REGISTRATION_PAUSED' });
    return;
  }

  // Cheap checks first, before the ID service is asked anything.
  const weak = passwordProblem(password, [email.split('@')[0] ?? '', cnic]);
  if (weak) {
    res.status(400).json({ error: weak });
    return;
  }

  const proof = await proveIdentity(req, { cnic, dateOfBirth, cnicIssueDate }, 'REGISTER', NOT_VERIFIED);
  if (!proof.ok) {
    res.status(proof.status).json({ error: proof.error });
    return;
  }
  const { citizen, cnicHash } = proof;

  const tooPersonal = passwordProblem(password, personalParts(email, citizen.fullName, cnic));
  if (tooPersonal) {
    res.status(400).json({ error: tooPersonal });
    return;
  }

  // One person, one account. The database enforces it too (cnicHash is
  // unique), which covers two requests arriving at the same moment.
  if (await prisma.user.findUnique({ where: { cnicHash }, select: { id: true } })) {
    await audit(req, 'REGISTER_REFUSED', 'Citizen', cnicHash.slice(0, 16), 'CNIC already has an account');
    res.status(409).json({
      error: 'An account already exists for this CNIC. Use "Forgot password or login ID?" on the sign-in page to get back into it',
    });
    return;
  }
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    res.status(409).json({ error: 'This email is already used by another account. Choose a different one' });
    return;
  }

  const passwordHash = await hashPassword(password);
  const recoveryCode = newRecoveryCode();
  let user: UserWithHospital;
  try {
    user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          passwordHash,
          fullName: citizen.fullName,
          role: 'DONOR',
          cnicHash,
          cnicEnc: encrypt(cnic, 'user.cnic'),
          nadraVerifiedAt: new Date(),
          passwordChangedAt: new Date(),
          recoveryCodeHash: codeFingerprint(recoveryCode, cnicHash),
        },
        include: { hospital: true },
      });
      // The person's blood record is found by the same CNIC. If staff
      // already made one, attach it to the new account. If not, start one.
      const donor = await tx.donor.findUnique({ where: { cnicHash } });
      if (donor) {
        await tx.donor.update({
          where: { id: donor.id },
          data: {
            userId: created.id,
            phoneEnc: encrypt(phone, 'donor.phone'),
            bloodGroup: donor.bloodGroup ?? bloodGroup ?? null,
          },
        });
      } else {
        await tx.donor.create({ data: { ...newDonorData(citizen, phone, bloodGroup ?? null), userId: created.id } });
      }
      return created;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      res.status(409).json({ error: 'An account already exists for this CNIC or email' });
      return;
    }
    throw error;
  }

  await clearFailedChecks(cnicHash);
  setSessionCookie(res, user);
  req.user = { id: user.id, role: user.role, hospitalId: user.hospitalId };
  await audit(req, 'REGISTER', 'User', user.id, 'Identity verified with the ID service');
  // The recovery code is shown once, now. Only its fingerprint is stored.
  res.status(201).json({ user: publicUser(user), recoveryCode });
}));

// ------------------------------------------------ Get back into an account
//
// There is no email or SMS in this system, so a reset link cannot be sent.
// Instead the person proves who they are twice over:
//   1. the card details, confirmed by the ID service again, and
//   2. a secret: the recovery code from registration (or a one-time code
//      from blood bank staff) to set a new password, or the password to be
//      told the login ID.
// Every failure gets the same message, and failures are counted per CNIC.

const NO_MATCH = 'These details do not match our records. Check each one and try again';

const resetPasswordSchema = z.object({
  ...identityFields,
  code: z.string({ message: 'Enter your recovery code' }).trim().min(8, 'Enter your recovery code').max(40, 'That code is too long'),
  newPassword: passwordField,
});

authRouter.post('/recover/password', recoverLimiter, handle(async (req, res) => {
  const parsed = resetPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Check the details and try again') });
    return;
  }
  const { cnic, dateOfBirth, cnicIssueDate, code, newPassword } = parsed.data;
  const weak = passwordProblem(newPassword, [cnic]);
  if (weak) {
    res.status(400).json({ error: weak });
    return;
  }

  const proof = await proveIdentity(req, { cnic, dateOfBirth, cnicIssueDate }, 'PASSWORD_RESET', NO_MATCH);
  if (!proof.ok) {
    res.status(proof.status).json({ error: proof.error });
    return;
  }
  const { citizen, cnicHash } = proof;

  const user = await prisma.user.findUnique({ where: { cnicHash } });
  const byRecoveryCode = codeMatches(code, cnicHash, user?.recoveryCodeHash);
  const byStaffCode =
    Boolean(user?.resetCodeExpiresAt && user.resetCodeExpiresAt > new Date()) && codeMatches(code, cnicHash, user?.resetCodeHash);
  if (!user || !(byRecoveryCode || byStaffCode)) {
    await failIdentity(req, cnicHash, 'PASSWORD_RESET', user ? 'wrong code' : 'no account');
    res.status(422).json({ error: NO_MATCH });
    return;
  }

  const tooPersonal = passwordProblem(newPassword, personalParts(user.email, citizen.fullName, cnic));
  if (tooPersonal) {
    res.status(400).json({ error: tooPersonal });
    return;
  }

  // A used code must never work again, so a fresh recovery code replaces the
  // old one and any staff code is wiped. Raising tokenVersion signs out
  // every device that was signed in with the old password.
  const recoveryCode = newRecoveryCode();
  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await hashPassword(newPassword),
      passwordChangedAt: new Date(),
      tokenVersion: { increment: 1 },
      recoveryCodeHash: codeFingerprint(recoveryCode, cnicHash),
      resetCodeHash: null,
      resetCodeExpiresAt: null,
    },
  });
  await clearFailedChecks(cnicHash);
  await audit(req, 'PASSWORD_RESET', 'User', user.id, byRecoveryCode ? 'with recovery code' : 'with staff code');
  res.json({ recoveryCode });
}));

const loginIdSchema = z.object({ ...identityFields, password: passwordField });

authRouter.post('/recover/login-id', recoverLimiter, handle(async (req, res) => {
  const parsed = loginIdSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Check the details and try again') });
    return;
  }
  const { cnic, dateOfBirth, cnicIssueDate, password } = parsed.data;

  const proof = await proveIdentity(req, { cnic, dateOfBirth, cnicIssueDate }, 'LOGIN_ID_RECOVERY', NO_MATCH);
  if (!proof.ok) {
    res.status(proof.status).json({ error: proof.error });
    return;
  }

  const user = await prisma.user.findUnique({ where: { cnicHash: proof.cnicHash } });
  if (!(await checkPassword(password, user?.passwordHash)) || !user) {
    await failIdentity(req, proof.cnicHash, 'LOGIN_ID_RECOVERY', user ? 'wrong password' : 'no account');
    res.status(422).json({ error: NO_MATCH });
    return;
  }

  await clearFailedChecks(proof.cnicHash);
  await audit(req, 'LOGIN_ID_RECOVERED', 'User', user.id);
  res.json({ email: user.email });
}));

// ------------------------------------------- Staff: choose your own password
//
// Staff accounts are made by an administrator, not by registering with a
// CNIC, so the card-details route above is closed to them. Instead the
// administrator hands over a one-time code (see routes/admin.ts) and the
// member of staff chooses a password here. The administrator never learns
// that password.
//
// The code is the whole proof, so it is guarded three ways: it works once,
// it runs out after a day, and after a few wrong tries it stops working
// altogether and a new one has to be issued. Every failure gets the same
// message, so this page cannot be used to find out which emails are staff.

const CODE_REFUSED = 'This email and code do not match, or the code is no longer valid. Ask an administrator for a new code';

const setPasswordSchema = z.object({
  email: emailField,
  code: z.string({ message: 'Enter the code you were given' }).trim().min(8, 'Enter the code you were given').max(40, 'That code is too long'),
  newPassword: passwordField,
});

authRouter.post('/set-password', recoverLimiter, handle(async (req, res) => {
  const parsed = setPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Check the details and try again') });
    return;
  }
  const { email, code, newPassword } = parsed.data;
  const weak = passwordProblem(newPassword, [email.split('@')[0] ?? '']);
  if (weak) {
    res.status(400).json({ error: weak });
    return;
  }

  const user = await prisma.user.findUnique({ where: { email } });
  // An account made with a CNIC proves itself with the card details, never here.
  const pending =
    user && !user.cnicHash && user.resetCodeHash && user.resetCodeExpiresAt && user.resetCodeExpiresAt > new Date() ? user : null;
  if (!pending || !codeMatches(code, pending.id, pending.resetCodeHash)) {
    if (pending) {
      // Count the wrong try. At the limit the code is wiped: guessing on is pointless.
      const tries = pending.resetCodeFailures + 1;
      const spent = tries >= STAFF_CODE_MAX_TRIES;
      await prisma.user.update({
        where: { id: pending.id },
        data: spent ? { resetCodeHash: null, resetCodeExpiresAt: null, resetCodeFailures: 0 } : { resetCodeFailures: tries },
      });
      await audit(req, 'SET_PASSWORD_FAILED', 'User', pending.id, spent ? 'wrong code, the code is now cancelled' : 'wrong code');
    } else {
      await audit(req, 'SET_PASSWORD_FAILED', 'User', user?.id, 'no valid code for this email');
    }
    res.status(422).json({ error: CODE_REFUSED });
    return;
  }

  const tooPersonal = passwordProblem(newPassword, personalParts(pending.email, pending.fullName));
  if (tooPersonal) {
    res.status(400).json({ error: tooPersonal });
    return;
  }

  // The code is used up, and anything still signed in with an older password is signed out.
  await prisma.user.update({
    where: { id: pending.id },
    data: {
      passwordHash: await hashPassword(newPassword),
      passwordChangedAt: new Date(),
      tokenVersion: { increment: 1 },
      resetCodeHash: null,
      resetCodeExpiresAt: null,
      resetCodeFailures: 0,
    },
  });
  await audit(req, 'PASSWORD_SET', 'User', pending.id, 'with a code from an administrator');
  res.status(204).end();
}));
