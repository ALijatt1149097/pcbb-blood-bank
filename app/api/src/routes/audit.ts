// The activity log on screen: every line the API has written with
// lib/audit.ts, newest first, with ways to narrow it down.
//
// Two roles may read it. The auditor, whose whole job it is, and the super
// admin, who has to be able to answer "what happened?". Nobody can change or
// delete a line: this file only reads.
import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { BANK_UTC_OFFSET_HOURS } from '../lib/dates.js';
import { handle } from '../lib/http.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const auditRouter = Router();
auditRouter.use(requireAuth, requireRole('SUPER_ADMIN', 'AUDITOR'));

/** The line as the screens get it. */
export type AuditLine = Prisma.AuditLogGetPayload<{ include: { user: { select: { id: true; fullName: true; role: true } } } }>;

export function auditView(line: AuditLine) {
  return {
    id: line.id,
    at: line.createdAt,
    action: line.action,
    entity: line.entity,
    entityId: line.entityId,
    detail: line.detail,
    ip: line.ip,
    // Null for something a visitor did before signing in, such as a failed sign-in.
    by: line.user ? { id: line.user.id, fullName: line.user.fullName, role: line.user.role } : null,
  };
}

export const auditInclude = { user: { select: { id: true, fullName: true, role: true } } } as const;

// The log is long, so the screen offers it in parts. Each part is a rule for
// which lines belong to it.
const SIGN_IN_ACTIONS = ['LOGIN', 'LOGIN_FAILED', 'LOGIN_REFUSED', 'LOGOUT'];
const ACCOUNT_ACTIONS = [
  'REGISTER', 'REGISTER_REFUSED', 'PASSWORD_CHANGED', 'PASSWORD_CHANGE_FAILED', 'PASSWORD_RESET', 'PASSWORD_SET', 'SET_PASSWORD_FAILED',
  'LOGIN_ID_CHANGED', 'LOGIN_ID_CHANGE_FAILED', 'LOGIN_ID_RECOVERED', 'RECOVERY_CODE_RENEWED', 'RECOVERY_CODE_FAILED',
  'RESET_CODE_ISSUED', 'IDENTITY_CHECK_FAILED', 'IDENTITY_CHECK_BLOCKED', 'PHONE_CHANGED',
];
/** Everything done from the admin control panel is logged under a name that starts with this. */
export const ADMIN_ACTION_PREFIX = 'ADMIN_';

export const AUDIT_GROUPS = ['SIGN_IN', 'ACCOUNTS', 'DONORS', 'STOCK', 'REQUESTS', 'ADMIN'] as const;
type AuditGroup = (typeof AUDIT_GROUPS)[number];

const GROUP_FILTERS: Record<AuditGroup, Prisma.AuditLogWhereInput> = {
  SIGN_IN: { action: { in: SIGN_IN_ACTIONS } },
  ACCOUNTS: { action: { in: ACCOUNT_ACTIONS } },
  DONORS: { OR: [{ entity: { in: ['Donor', 'Donation'] }, action: { notIn: ACCOUNT_ACTIONS } }, { action: 'CNIC_LOOKUP' }] },
  STOCK: { entity: 'BloodUnit' },
  REQUESTS: { entity: 'BloodRequest' },
  ADMIN: { action: { startsWith: ADMIN_ACTION_PREFIX } },
};

/** Lines that record something being refused: a wrong password, a blocked CNIC, a failed check. */
export const PROBLEM_FILTER: Prisma.AuditLogWhereInput = {
  OR: [{ action: { endsWith: '_FAILED' } }, { action: { endsWith: '_REFUSED' } }, { action: { endsWith: '_BLOCKED' } }],
};

const dayField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const listSchema = z.object({
  group: z.enum(AUDIT_GROUPS).optional(),
  problems: z.enum(['1']).optional(),
  // Part of a name, an action, a detail, or the start of an internet address.
  q: z.string().trim().max(80).optional(),
  userId: z.string().trim().max(40).optional(),
  from: dayField.optional(),
  to: dayField.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

/** The moment a day begins at the blood bank (Pakistan time), as the database stores moments. */
function startOfBankDay(day: string): Date | null {
  const time = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(time) ? null : new Date(time - BANK_UTC_OFFSET_HOURS * 3600 * 1000);
}

auditRouter.get('/', handle(async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid list options' });
    return;
  }
  const { group, problems, q, userId, from, to, page, pageSize } = parsed.data;
  const fromTime = from ? startOfBankDay(from) : null;
  const toDay = to ? startOfBankDay(to) : null;
  if ((from && !fromTime) || (to && !toDay)) {
    res.status(400).json({ error: 'Enter the dates as year-month-day' });
    return;
  }
  // "To 22 December" includes the whole of that day.
  const toTime = toDay ? new Date(toDay.getTime() + 24 * 3600 * 1000) : null;

  // Prisma builds a parameterized query from this object, so what is typed
  // in the search box is always data, never SQL.
  const where: Prisma.AuditLogWhereInput = {
    AND: [
      group ? GROUP_FILTERS[group] : {},
      problems ? PROBLEM_FILTER : {},
      userId ? { userId } : {},
      fromTime || toTime ? { createdAt: { ...(fromTime ? { gte: fromTime } : {}), ...(toTime ? { lt: toTime } : {}) } } : {},
      q
        ? {
            OR: [
              { action: { contains: q.replace(/\s+/g, '_'), mode: 'insensitive' } },
              { detail: { contains: q, mode: 'insensitive' } },
              { ip: { startsWith: q } },
              { user: { fullName: { contains: q, mode: 'insensitive' } } },
              { user: { email: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {},
    ],
  };

  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      include: auditInclude,
      // Newest first. Lines written in the same instant keep a fixed order.
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  res.json({ total, page, pageSize, items: rows.map(auditView) });
}));
