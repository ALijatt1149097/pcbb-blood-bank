// The admin control panel: what the person who runs PCBB uses once the site
// is live. Only a super admin may call anything in this file.
//
//   Overview   is the system well, how much is in it, what happened lately
//   Accounts   create staff accounts, change roles, turn accounts off and
//              on, sign people out, reset a forgotten password
//   Hospitals  add, rename and remove the hospitals PCBB serves
//   Settings   the announcement on every page, and pausing sign-up
//
// A super admin is the most powerful account there is, so this file is
// written on the assumption that one day such an account, or a browser left
// signed in with it, falls into the wrong hands. That is why:
//
//   - Nobody here ever sees or chooses a password. A new or reset account
//     gets a one-time code, and its owner chooses the password.
//   - Anything that gives, takes away or unlocks super admin power asks for
//     the acting admin's own password again. A stolen session alone cannot
//     make a second super admin or take over an existing one.
//   - An admin cannot change their own role or turn their own account off,
//     and the last working super admin can never be removed. PCBB cannot be
//     left with nobody able to run it.
//   - Donor accounts belong to a CNIC that the ID service confirmed. An
//     admin can turn one off, but cannot rename it or change its role.
//   - Every change is written to the audit log with who made it.
import { Router, type Request, type Response } from 'express';
import { Prisma, type Role } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { checkPassword, codeFingerprint, newStaffCode, NO_PASSWORD_YET, STAFF_CODE_HOURS } from '../lib/credentials.js';
import { BANK_UTC_OFFSET_HOURS, bankToday, dayString } from '../lib/dates.js';
import { systemHealth } from '../lib/health.js';
import { firstProblem, handle, limiter, Refusal } from '../lib/http.js';
import { ANNOUNCEMENT_MAX_LENGTH, saveSetting, settingHistory, settingSchemas, siteSettings } from '../lib/settings.js';
import { emailField } from '../lib/validation.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { ADMIN_ACTION_PREFIX, auditInclude, auditView, PROBLEM_FILTER } from './audit.js';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRole('SUPER_ADMIN'));

// A person clicking through the panel stays far below this. A script
// driving a stolen session does not.
const changeLimiter = limiter(100, 15, 'Too many changes in a short time. Wait a few minutes, then carry on');
// Counts only the requests that carry the admin's password, so that it
// cannot be guessed by trying one after another.
const confirmLimiter = limiter(
  20, 15, 'Too many password confirmations. Wait a few minutes, then try again',
  (req) => typeof req.body?.adminPassword === 'string' && req.body.adminPassword !== '',
);
const change = [changeLimiter, confirmLimiter];

/** The roles an admin can hand out. A donor account is only ever made by its owner, with their CNIC. */
export const STAFF_ROLES = ['SUPER_ADMIN', 'BANK_STAFF', 'LAB_TECH', 'HOSPITAL_STAFF', 'AUDITOR'] as const;
// A partner shop account is tied to its shop and comes with the shop, so it is
// listed, turned off and given a new code here, but not made or re-assigned.
const ALL_ROLES: Role[] = [...STAFF_ROLES, 'PARTNER_SHOP', 'DONOR'];

// ------------------------------------------------------------------ Helpers

/**
 * The step-up check. Returns true when the request carries the acting
 * admin's own password. Otherwise it answers the request (403) and returns
 * false. The web app reacts to the code by asking for the password.
 */
async function confirmedByPassword(req: Request, res: Response): Promise<boolean> {
  const password = typeof req.body?.adminPassword === 'string' ? req.body.adminPassword : '';
  if (password) {
    const me = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { passwordHash: true } });
    if (await checkPassword(password, me?.passwordHash)) return true;
    await audit(req, `${ADMIN_ACTION_PREFIX}CONFIRM_FAILED`, 'User', req.user!.id, 'wrong password on a protected change');
  }
  res.status(403).json({
    error: password ? 'Your password is not correct' : 'Enter your own password to confirm this change',
    code: 'CONFIRM_PASSWORD',
  });
  return false;
}

type Tx = Prisma.TransactionClient;

/**
 * Holds every super admin row until the transaction ends. Two admins who
 * demote or turn off each other in the same instant are then handled one
 * after the other, and the second one meets the check below.
 */
async function lockSuperAdmins(tx: Tx): Promise<void> {
  await tx.$queryRaw`select id from "User" where role = 'SUPER_ADMIN' order by id for update`;
}

/** Undoes the transaction if it would leave nobody able to run PCBB. */
async function anAdminMustRemain(tx: Tx): Promise<void> {
  const working = await tx.user.count({ where: { role: 'SUPER_ADMIN', disabledAt: null, passwordHash: { not: NO_PASSWORD_YET } } });
  if (working === 0) {
    throw new Refusal(422, 'This would leave PCBB without a working super admin. Make another super admin first');
  }
}

const userInclude = { hospital: true, donor: { select: { id: true } } } as const;
type AdminUser = Prisma.UserGetPayload<{ include: typeof userInclude }>;

const hasLiveCode = (user: AdminUser): boolean =>
  Boolean(user.resetCodeHash && user.resetCodeExpiresAt && user.resetCodeExpiresAt > new Date());

/** What the admin screens show about an account. Never the password hash, a code, or a CNIC. */
function userView(user: AdminUser, viewerId: string) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    hospital: user.hospital ? { id: user.hospital.id, name: user.hospital.name } : null,
    //   OFF      an administrator turned it off
    //   WAITING  no password yet: its owner has still to use their one-time code
    //   ACTIVE   everything else
    status: user.disabledAt ? 'OFF' : user.passwordHash === NO_PASSWORD_YET ? 'WAITING' : 'ACTIVE',
    disabledAt: user.disabledAt,
    disabledReason: user.disabledReason,
    // True while a one-time code is out and still valid.
    codePending: !user.cnicHash && hasLiveCode(user),
    codeExpiresAt: !user.cnicHash && hasLiveCode(user) ? user.resetCodeExpiresAt : null,
    identityVerified: user.nadraVerifiedAt !== null,
    donorId: user.donor?.id ?? null,
    lastLoginAt: user.lastLoginAt,
    passwordChangedAt: user.passwordChangedAt,
    createdAt: user.createdAt,
    isYou: user.id === viewerId,
  };
}

const findUser = (id: string) => prisma.user.findUnique({ where: { id }, include: userInclude });

/** Loads the account a route is about, or answers 404. */
async function targetUser(req: Request, res: Response): Promise<AdminUser | null> {
  const user = await findUser(String(req.params.id));
  if (!user) res.status(404).json({ error: 'Account not found' });
  return user;
}

const NOT_YOURSELF = 'You cannot do this to your own account. Ask another super admin, or use My account';

// ----------------------------------------------------------------- Overview

const DAY_MS = 24 * 3600 * 1000;
const DAYS_OF_SIGN_INS = 7;

adminRouter.get('/overview', handle(async (req, res) => {
  const since = new Date(Date.now() - DAY_MS);
  const lastDay = { createdAt: { gte: since } };
  // The first of the seven days on the chart, as the blood bank's calendar counts days.
  const today = bankToday();
  const firstDay = new Date(today.getTime() - (DAYS_OF_SIGN_INS - 1) * DAY_MS);
  const firstMoment = new Date(firstDay.getTime() - BANK_UTC_OFFSET_HOURS * 3600 * 1000);
  const bankInterval = `${BANK_UTC_OFFSET_HOURS} hours`;

  const [
    health, roles, off, waiting, hospitals, donors, donations, bags, requests, auditLines,
    signIns, failedSignIns, refusedSignIns, identityFailures, newAccounts, adminChanges, problems,
    perDay, recent, settings,
  ] = await Promise.all([
    systemHealth(),
    prisma.user.groupBy({ by: ['role'], _count: { _all: true } }),
    prisma.user.count({ where: { disabledAt: { not: null } } }),
    prisma.user.count({ where: { disabledAt: null, passwordHash: NO_PASSWORD_YET } }),
    prisma.hospital.count(),
    prisma.donor.count(),
    prisma.donation.count(),
    prisma.bloodUnit.count(),
    prisma.bloodRequest.count(),
    prisma.auditLog.count(),
    prisma.auditLog.count({ where: { ...lastDay, action: 'LOGIN' } }),
    prisma.auditLog.count({ where: { ...lastDay, action: 'LOGIN_FAILED' } }),
    prisma.auditLog.count({ where: { ...lastDay, action: 'LOGIN_REFUSED' } }),
    prisma.auditLog.count({ where: { ...lastDay, action: { in: ['IDENTITY_CHECK_FAILED', 'IDENTITY_CHECK_BLOCKED'] } } }),
    prisma.auditLog.count({ where: { ...lastDay, action: 'REGISTER' } }),
    prisma.auditLog.count({ where: { ...lastDay, action: { startsWith: ADMIN_ACTION_PREFIX } } }),
    prisma.auditLog.count({ where: { ...lastDay, ...PROBLEM_FILTER } }),
    prisma.$queryRaw<{ day: string; ok: number; failed: number }[]>`
      select to_char(("createdAt" + ${bankInterval}::interval)::date, 'YYYY-MM-DD') as day,
             count(*) filter (where action = 'LOGIN')::int as ok,
             count(*) filter (where action <> 'LOGIN')::int as failed
      from "AuditLog"
      where "createdAt" >= ${firstMoment} and action in ('LOGIN', 'LOGIN_FAILED', 'LOGIN_REFUSED')
      group by 1`,
    prisma.auditLog.findMany({
      where: { action: { startsWith: ADMIN_ACTION_PREFIX } },
      include: auditInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 6,
    }),
    siteSettings(),
  ]);

  const byRole = Object.fromEntries(ALL_ROLES.map((role) => [role, 0])) as Record<Role, number>;
  for (const row of roles) byRole[row.role] = row._count._all;
  const total = roles.reduce((sum, row) => sum + row._count._all, 0);
  const counted = new Map(perDay.map((row) => [row.day, row]));

  res.set('Cache-Control', 'no-store');
  res.json({
    health,
    accounts: { total, off, waiting, staff: total - byRole.DONOR, byRole },
    records: { hospitals, donors, donations, bags, requests, auditLines },
    lastDay: { since, signIns, failedSignIns, refusedSignIns, identityFailures, newAccounts, adminChanges, problems },
    // One entry per day, oldest first, including days on which nothing happened.
    signInsByDay: Array.from({ length: DAYS_OF_SIGN_INS }, (_unused, i) => {
      const day = dayString(new Date(firstDay.getTime() + i * DAY_MS))!;
      return { day, ok: counted.get(day)?.ok ?? 0, failed: counted.get(day)?.failed ?? 0 };
    }),
    site: {
      announcementOn: settings.announcement.enabled && settings.announcement.text !== '',
      registrationOpen: settings.registration.open,
    },
    recentChanges: recent.map(auditView),
  });
}));

// ----------------------------------------------------------------- Accounts

const listSchema = z.object({
  search: z.string().trim().max(100).optional(),
  // STAFF means every role except donor. It is what an admin manages most.
  role: z.enum(['STAFF', 'ALL', ...ALL_ROLES] as [string, ...string[]]).default('STAFF'),
  status: z.enum(['ACTIVE', 'OFF', 'WAITING']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

adminRouter.get('/users', handle(async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid list options' });
    return;
  }
  const { search, role, status, page, pageSize } = parsed.data;
  const where: Prisma.UserWhereInput = {
    ...(role === 'ALL' ? {} : role === 'STAFF' ? { role: { not: 'DONOR' } } : { role: role as Role }),
    ...(status === 'OFF' ? { disabledAt: { not: null } } : {}),
    ...(status === 'WAITING' ? { disabledAt: null, passwordHash: NO_PASSWORD_YET } : {}),
    ...(status === 'ACTIVE' ? { disabledAt: null, passwordHash: { not: NO_PASSWORD_YET } } : {}),
    ...(search
      ? { OR: [{ fullName: { contains: search, mode: 'insensitive' } }, { email: { contains: search, mode: 'insensitive' } }] }
      : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      include: userInclude,
      orderBy: [{ createdAt: 'desc' }, { email: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  res.json({ total, page, pageSize, items: rows.map((user) => userView(user, req.user!.id)) });
}));

adminRouter.get('/users/:id', handle(async (req, res) => {
  const user = await targetUser(req, res);
  if (!user) return;
  const activity = await prisma.auditLog.findMany({
    where: { userId: user.id },
    include: auditInclude,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 12,
  });
  res.json({ user: userView(user, req.user!.id), activity: activity.map(auditView) });
}));

const nameField = z
  .string({ message: 'Enter the full name' })
  .trim()
  .min(2, 'Enter the full name')
  .max(80, 'That name is too long')
  .regex(/^[\p{L}\p{M}][\p{L}\p{M} .'’()-]*$/u, 'Use letters and spaces in the name');
const roleField = z.enum(STAFF_ROLES, { message: 'Choose a role from the list' });
const hospitalIdField = z.string().trim().min(1).max(40).nullish();

/** A hospital account needs its hospital. Every other role has none. */
async function hospitalFor(role: Role, hospitalId: string | null | undefined): Promise<string | null> {
  if (role !== 'HOSPITAL_STAFF') return null;
  if (!hospitalId) throw new Refusal(400, 'Choose the hospital this person works at');
  const hospital = await prisma.hospital.findUnique({ where: { id: hospitalId }, select: { id: true } });
  if (!hospital) throw new Refusal(400, 'Choose a hospital from the list');
  return hospital.id;
}

/** Makes a fresh one-time code for a staff account and stores its fingerprint. Returns what to show once. */
async function issueCode(tx: Tx, userId: string) {
  const code = newStaffCode();
  const expiresAt = new Date(Date.now() + STAFF_CODE_HOURS * 3600 * 1000);
  await tx.user.update({
    where: { id: userId },
    data: { resetCodeHash: codeFingerprint(code, userId), resetCodeExpiresAt: expiresAt, resetCodeFailures: 0 },
  });
  return { code, expiresAt, validHours: STAFF_CODE_HOURS };
}

const createSchema = z.object({ fullName: nameField, email: emailField, role: roleField, hospitalId: hospitalIdField });

adminRouter.post('/users', ...change, handle(async (req, res) => {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Check the details and try again') });
    return;
  }
  const { fullName, email, role } = parsed.data;
  const hospitalId = await hospitalFor(role, parsed.data.hospitalId);
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
    res.status(409).json({ error: 'This email is already used by another account' });
    return;
  }
  if (role === 'SUPER_ADMIN' && !(await confirmedByPassword(req, res))) return;

  let created;
  try {
    created = await prisma.$transaction(async (tx) => {
      // No password yet. The owner chooses one with the code below.
      const user = await tx.user.create({ data: { fullName, email, role, hospitalId, passwordHash: NO_PASSWORD_YET } });
      const issued = await issueCode(tx, user.id);
      return { user: await tx.user.findUniqueOrThrow({ where: { id: user.id }, include: userInclude }), issued };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      res.status(409).json({ error: 'This email is already used by another account' });
      return;
    }
    throw error;
  }
  const where = created.user.hospital ? ` at ${created.user.hospital.name}` : '';
  await audit(req, `${ADMIN_ACTION_PREFIX}USER_CREATED`, 'User', created.user.id, `${role}${where}`);
  // The code is shown once, now. Only its fingerprint is stored.
  res.status(201).json({ user: userView(created.user, req.user!.id), ...created.issued });
}));

const updateSchema = z
  .object({ fullName: nameField.optional(), role: roleField.optional(), hospitalId: hospitalIdField })
  .refine((value) => value.fullName !== undefined || value.role !== undefined || value.hospitalId !== undefined, 'Nothing to change');

adminRouter.patch('/users/:id', ...change, handle(async (req, res) => {
  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Check the details and try again') });
    return;
  }
  const user = await targetUser(req, res);
  if (!user) return;
  if (user.role === 'DONOR') {
    res.status(422).json({
      error: 'A donor account belongs to the person whose CNIC was verified. Its name and role cannot be changed here',
    });
    return;
  }
  if (user.role === 'PARTNER_SHOP') {
    res.status(422).json({
      error: 'A partner shop account belongs to its shop. Its name and role cannot be changed here. Turn it off instead',
    });
    return;
  }
  const role = parsed.data.role ?? user.role;
  const roleChanges = role !== user.role;
  if (roleChanges && user.id === req.user!.id) {
    res.status(422).json({ error: 'You cannot change your own role. Ask another super admin' });
    return;
  }
  // Keep the hospital a ward account already has, unless another was chosen.
  const hospitalId = await hospitalFor(role, parsed.data.hospitalId === undefined ? user.hospitalId : parsed.data.hospitalId);
  const touchesAdminPower = roleChanges && (user.role === 'SUPER_ADMIN' || role === 'SUPER_ADMIN');
  if (touchesAdminPower && !(await confirmedByPassword(req, res))) return;

  const updated = await prisma.$transaction(async (tx) => {
    if (touchesAdminPower) await lockSuperAdmins(tx);
    const saved = await tx.user.update({
      where: { id: user.id },
      data: { fullName: parsed.data.fullName ?? user.fullName, role, hospitalId },
      include: userInclude,
    });
    if (touchesAdminPower) await anAdminMustRemain(tx);
    return saved;
  });

  const changes = [
    roleChanges ? `role ${user.role} to ${role}` : '',
    updated.hospitalId !== user.hospitalId ? `hospital ${updated.hospital?.name ?? 'none'}` : '',
    updated.fullName !== user.fullName ? 'name' : '',
  ].filter(Boolean);
  if (changes.length > 0) {
    await audit(req, `${ADMIN_ACTION_PREFIX}${roleChanges ? 'USER_ROLE_CHANGED' : 'USER_UPDATED'}`, 'User', user.id, changes.join(', '));
  }
  res.json({ user: userView(updated, req.user!.id) });
}));

const disableSchema = z.object({ reason: z.string().trim().max(200, 'Keep the reason under 200 characters').optional() });

adminRouter.post('/users/:id/disable', ...change, handle(async (req, res) => {
  const parsed = disableSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Check the details and try again') });
    return;
  }
  const user = await targetUser(req, res);
  if (!user) return;
  if (user.id === req.user!.id) {
    res.status(422).json({ error: NOT_YOURSELF });
    return;
  }
  if (user.disabledAt) {
    res.status(409).json({ error: 'This account is already turned off' });
    return;
  }
  const isAdmin = user.role === 'SUPER_ADMIN';
  if (isAdmin && !(await confirmedByPassword(req, res))) return;

  const updated = await prisma.$transaction(async (tx) => {
    if (isAdmin) await lockSuperAdmins(tx);
    const saved = await tx.user.update({
      where: { id: user.id },
      // Raising tokenVersion means a session from before this moment stays
      // dead even after the account is turned back on.
      data: { disabledAt: new Date(), disabledReason: parsed.data.reason || null, tokenVersion: { increment: 1 } },
      include: userInclude,
    });
    if (isAdmin) await anAdminMustRemain(tx);
    return saved;
  });
  await audit(req, `${ADMIN_ACTION_PREFIX}USER_TURNED_OFF`, 'User', user.id, parsed.data.reason || undefined);
  res.json({ user: userView(updated, req.user!.id) });
}));

adminRouter.post('/users/:id/enable', ...change, handle(async (req, res) => {
  const user = await targetUser(req, res);
  if (!user) return;
  if (!user.disabledAt) {
    res.status(409).json({ error: 'This account is not turned off' });
    return;
  }
  if (user.role === 'SUPER_ADMIN' && !(await confirmedByPassword(req, res))) return;
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { disabledAt: null, disabledReason: null },
    include: userInclude,
  });
  await audit(req, `${ADMIN_ACTION_PREFIX}USER_TURNED_ON`, 'User', user.id);
  res.json({ user: userView(updated, req.user!.id) });
}));

// Ends every session of an account, on every device, without changing its
// password. For a phone that was lost, or a computer left signed in.
adminRouter.post('/users/:id/sign-out', ...change, handle(async (req, res) => {
  const user = await targetUser(req, res);
  if (!user) return;
  if (user.id === req.user!.id) {
    res.status(422).json({ error: 'To sign yourself out everywhere, change your password under My account' });
    return;
  }
  await prisma.user.update({ where: { id: user.id }, data: { tokenVersion: { increment: 1 } } });
  await audit(req, `${ADMIN_ACTION_PREFIX}USER_SIGNED_OUT`, 'User', user.id);
  res.status(204).end();
}));

// A member of staff forgot their password, or the account may be in the
// wrong hands. The old password stops working now, every session ends, and
// the owner gets a one-time code to choose a new password with.
adminRouter.post('/users/:id/reset-password', ...change, handle(async (req, res) => {
  const user = await targetUser(req, res);
  if (!user) return;
  if (user.id === req.user!.id) {
    res.status(422).json({ error: 'Change your own password under My account' });
    return;
  }
  if (user.cnicHash) {
    res.status(422).json({
      error: 'This account was created with a CNIC. Its owner resets the password with their card details on the sign-in page, or with a code from the blood bank counter',
    });
    return;
  }
  if (user.role === 'SUPER_ADMIN' && !(await confirmedByPassword(req, res))) return;

  const issued = await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash: NO_PASSWORD_YET, tokenVersion: { increment: 1 } } });
    return issueCode(tx, user.id);
  });
  await audit(req, `${ADMIN_ACTION_PREFIX}PASSWORD_RESET_ISSUED`, 'User', user.id);
  res.status(201).json({ user: userView((await findUser(user.id))!, req.user!.id), ...issued });
}));

// ---------------------------------------------------------------- Hospitals

const hospitalSchema = z.object({
  name: z.string({ message: 'Enter the name of the hospital' }).trim().min(3, 'Enter the name of the hospital').max(100, 'That name is too long'),
  city: z.string({ message: 'Enter the city' }).trim().min(2, 'Enter the city').max(60, 'That city name is too long'),
});

const hospitalInclude = { _count: { select: { users: true, requests: true } } } as const;
type HospitalRow = Prisma.HospitalGetPayload<{ include: typeof hospitalInclude }>;
const hospitalView = (hospital: HospitalRow) => ({
  id: hospital.id,
  name: hospital.name,
  city: hospital.city,
  accounts: hospital._count.users,
  requests: hospital._count.requests,
  createdAt: hospital.createdAt,
});

/** Turns the database's "that name is taken" into an answer a person can act on. */
function refuseDuplicateHospital(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    throw new Refusal(409, 'A hospital with this name is already on the list');
  }
  throw error;
}

adminRouter.get('/hospitals', handle(async (_req, res) => {
  const hospitals = await prisma.hospital.findMany({ include: hospitalInclude, orderBy: { name: 'asc' } });
  res.json({ items: hospitals.map(hospitalView) });
}));

adminRouter.post('/hospitals', ...change, handle(async (req, res) => {
  const parsed = hospitalSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Check the details and try again') });
    return;
  }
  const hospital = await prisma.hospital.create({ data: parsed.data, include: hospitalInclude }).catch(refuseDuplicateHospital);
  await audit(req, `${ADMIN_ACTION_PREFIX}HOSPITAL_ADDED`, 'Hospital', hospital.id, `${hospital.name}, ${hospital.city}`);
  res.status(201).json(hospitalView(hospital));
}));

adminRouter.patch('/hospitals/:id', ...change, handle(async (req, res) => {
  const parsed = hospitalSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Check the details and try again') });
    return;
  }
  const before = await prisma.hospital.findUnique({ where: { id: String(req.params.id) } });
  if (!before) {
    res.status(404).json({ error: 'Hospital not found' });
    return;
  }
  const hospital = await prisma.hospital
    .update({ where: { id: before.id }, data: parsed.data, include: hospitalInclude })
    .catch(refuseDuplicateHospital);
  await audit(req, `${ADMIN_ACTION_PREFIX}HOSPITAL_CHANGED`, 'Hospital', hospital.id, `${before.name}, ${before.city} to ${hospital.name}, ${hospital.city}`);
  res.json(hospitalView(hospital));
}));

// A hospital with accounts or requests is part of the record and stays.
// Only one that was added by mistake, and never used, can be removed.
adminRouter.delete('/hospitals/:id', ...change, handle(async (req, res) => {
  const hospital = await prisma.hospital.findUnique({ where: { id: String(req.params.id) }, include: hospitalInclude });
  if (!hospital) {
    res.status(404).json({ error: 'Hospital not found' });
    return;
  }
  if (hospital._count.users > 0 || hospital._count.requests > 0) {
    res.status(409).json({
      error: 'This hospital has accounts or blood requests, so it stays on the list. Its history must remain traceable',
    });
    return;
  }
  try {
    await prisma.hospital.delete({ where: { id: hospital.id } });
  } catch (error) {
    // Something was attached to it between the check and the delete.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
      throw new Refusal(409, 'This hospital is in use now, so it stays on the list');
    }
    throw error;
  }
  await audit(req, `${ADMIN_ACTION_PREFIX}HOSPITAL_REMOVED`, 'Hospital', hospital.id, `${hospital.name}, ${hospital.city}`);
  res.status(204).end();
}));

// ----------------------------------------------------------------- Settings

adminRouter.get('/settings', handle(async (_req, res) => {
  // Read fresh, not from memory: this is the screen the settings are changed on.
  siteSettings.forget();
  const [settings, history] = await Promise.all([siteSettings(), settingHistory()]);
  res.set('Cache-Control', 'no-store');
  res.json({ ...settings, history, limits: { textLength: ANNOUNCEMENT_MAX_LENGTH } });
}));

adminRouter.put('/settings/announcement', ...change, handle(async (req, res) => {
  const parsed = settingSchemas.announcement.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Check the announcement and try again') });
    return;
  }
  const announcement = parsed.data;
  if (announcement.enabled && !announcement.text) {
    res.status(400).json({ error: 'Write the announcement before you turn it on' });
    return;
  }
  await saveSetting('announcement', announcement, req.user!.id);
  // The text is public, so the log may hold it: it shows who put what on the site.
  await audit(
    req, `${ADMIN_ACTION_PREFIX}SETTING_CHANGED`, 'Setting', 'announcement',
    announcement.enabled ? `shown (${announcement.tone.toLowerCase()}): ${announcement.text}` : 'hidden',
  );
  res.json(announcement);
}));

adminRouter.put('/settings/registration', ...change, handle(async (req, res) => {
  const parsed = settingSchemas.registration.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Check the details and try again') });
    return;
  }
  const registration = parsed.data;
  await saveSetting('registration', registration, req.user!.id);
  await audit(req, `${ADMIN_ACTION_PREFIX}SETTING_CHANGED`, 'Setting', 'registration', registration.open ? 'new accounts allowed' : 'new accounts paused');
  res.json(registration);
}));
