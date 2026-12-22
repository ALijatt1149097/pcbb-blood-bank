// Thank-you gifts: what a donor has to collect, where, and the till a
// partner shop uses to hand a gift over.
//
// Who may do what:
//   DONOR                     their own gifts, with the codes
//   BANK_STAFF, SUPER_ADMIN,  every gift and whether it was collected,
//   AUDITOR                   never a code
//   PARTNER_SHOP              check a code and redeem it at its own shop
//
// Nobody but a partner shop can redeem, not even the administrator. The
// people who issue gifts and the people who hand them over are kept apart.
import { Router, type Request } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { bankToday, dayString } from '../lib/dates.js';
import { GIFT, GIFT_VALID_DAYS, giftFingerprint, giftNumberOf, giftState, giftView, looksLikeGiftCode, shopView } from '../lib/gifts.js';
import { handle, limiter, Refusal } from '../lib/http.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const giftsRouter = Router();
giftsRouter.use(requireAuth);

const canSee = requireRole('DONOR', 'BANK_STAFF', 'SUPER_ADMIN', 'AUDITOR');
const staffOnly = requireRole('BANK_STAFF', 'SUPER_ADMIN', 'AUDITOR');
const shopOnly = requireRole('PARTNER_SHOP');

// ---------------------------------------------------------------- For donors

const listSchema = z.object({
  view: z.enum(['ready', 'collected', 'expired', 'all']).default('all'),
  donorId: z.string().trim().min(1).max(40).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/** The part of a query that picks gifts in one state. "Expired" is a matter of the date. */
function inState(view: 'ready' | 'collected' | 'expired' | 'all', today: Date): Prisma.GiftVoucherWhereInput {
  if (view === 'ready') return { status: 'ISSUED', expiresOn: { gte: today } };
  if (view === 'expired') return { status: 'ISSUED', expiresOn: { lt: today } };
  if (view === 'collected') return { status: 'REDEEMED' };
  return {};
}

giftsRouter.get('/', canSee, handle(async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid list options' });
    return;
  }
  const { view, donorId, page, pageSize } = parsed.data;
  const today = bankToday();
  const isDonor = req.user!.role === 'DONOR';

  let scope: Prisma.GiftVoucherWhereInput = donorId ? { donorId } : {};
  let city: string | null = null;
  if (isDonor) {
    // A donor always means themselves, whatever the request says.
    const own = await prisma.donor.findUnique({ where: { userId: req.user!.id }, select: { id: true, city: true } });
    scope = { donorId: own?.id ?? 'none' };
    city = own?.city ?? null;
  }
  const where = { ...scope, ...inState(view, today) };
  const [total, rows, shops] = await Promise.all([
    prisma.giftVoucher.count({ where }),
    prisma.giftVoucher.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { serial: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { shop: { select: { name: true, area: true, city: true } }, donor: { select: { id: true, fullName: true } } },
    }),
    // Where to collect: the partner shops in the donor's own city.
    city ? prisma.partnerShop.findMany({ where: { city }, orderBy: { name: 'asc' } }) : Promise.resolve([]),
  ]);
  if (isDonor && rows.some((row) => giftState(row, today) === 'READY')) {
    // The answer carries codes that work like cash, so note that they were shown.
    await audit(req, 'GIFT_CODES_SHOWN', 'Donor', (scope.donorId as string) ?? undefined);
  }
  res.set('Cache-Control', 'no-store');
  res.json({
    total,
    page,
    pageSize,
    items: rows.map((row) => giftView(row, { withCode: isDonor, withDonor: !isDonor }, today)),
    shops: shops.map(shopView),
    gift: { ...GIFT, validDays: GIFT_VALID_DAYS },
  });
}));

giftsRouter.get('/summary', staffOnly, handle(async (_req, res) => {
  const today = bankToday();
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const [ready, expired, collected, collectedThisMonth, shops] = await Promise.all([
    prisma.giftVoucher.count({ where: inState('ready', today) }),
    prisma.giftVoucher.count({ where: inState('expired', today) }),
    prisma.giftVoucher.count({ where: inState('collected', today) }),
    prisma.giftVoucher.count({ where: { status: 'REDEEMED', redeemedAt: { gte: monthStart } } }),
    prisma.partnerShop.count(),
  ]);
  res.json({ ready, expired, collected, collectedThisMonth, valueThisMonthRupees: collectedThisMonth * GIFT.valueRupees, shops });
}));

// ------------------------------------------------------- The partner's till
//
// A gift code works like cash, and a till is where someone would try to
// guess one. Three things stand in the way:
//   1. Only a signed-in partner shop reaches these routes at all.
//   2. Tries are limited per internet address (below) and per shop account
//      (tooManyWrongCodes), so guessing is slow whichever way it is spread.
//   3. A code has about 59 bits of randomness. At 20 tries per 15 minutes,
//      finding one by chance would take longer than the gifts stay valid by
//      many orders of magnitude.

const tillLimiter = limiter(40, 15, 'Too many codes tried from here. Wait a few minutes and try again');
const WRONG_CODES_ALLOWED = 10;
const WRONG_CODE_WINDOW_MS = 15 * 60 * 1000;

async function tooManyWrongCodes(userId: string): Promise<boolean> {
  const recent = await prisma.auditLog.count({
    where: { userId, action: 'GIFT_CODE_REFUSED', createdAt: { gt: new Date(Date.now() - WRONG_CODE_WINDOW_MS) } },
  });
  return recent >= WRONG_CODES_ALLOWED;
}

/** The shop this account works at. An account without one can do nothing here. */
async function shopOf(req: Request) {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, include: { shop: true } });
  if (!user?.shop) throw new Refusal(403, 'This account is not linked to a partner shop');
  return user.shop;
}

const codeSchema = z.object({ code: z.string({ message: 'Enter the gift code' }).trim().min(1, 'Enter the gift code').max(40, 'That is too long to be a gift code') });

/**
 * Finds the voucher a typed code belongs to and says whether it can be
 * handed over. Every refusal is logged against the shop's account.
 */
async function voucherFor(req: Request) {
  const parsed = codeSchema.safeParse(req.body);
  if (!parsed.success) throw new Refusal(400, parsed.error.issues[0]?.message ?? 'Enter the gift code');
  if (await tooManyWrongCodes(req.user!.id)) {
    throw new Refusal(429, 'Too many codes that did not work. Wait 15 minutes, then try again');
  }
  const refuse = async (status: number, message: string, why: string, id?: string): Promise<never> => {
    await audit(req, 'GIFT_CODE_REFUSED', 'GiftVoucher', id, why);
    throw new Refusal(status, message);
  };
  const { code } = parsed.data;
  const voucher = looksLikeGiftCode(code) ? await prisma.giftVoucher.findUnique({ where: { codeHash: giftFingerprint(code) } }) : null;
  if (!voucher) return refuse(404, 'This is not a PCBB gift code. Check it with the customer and try again', 'unknown code');
  const state = giftState(voucher);
  if (state === 'COLLECTED') {
    return refuse(409, `This gift was already collected on ${dayString(bankToday(voucher.redeemedAt ?? new Date()))}`, 'already collected', voucher.id);
  }
  if (state === 'EXPIRED') {
    return refuse(410, `This gift code ran out on ${dayString(voucher.expiresOn)} and can no longer be used`, 'expired', voucher.id);
  }
  return voucher;
}

// What the till screen shows when it opens: whose till it is and what it handed over lately.
giftsRouter.get('/till', shopOnly, handle(async (req, res) => {
  const shop = await shopOf(req);
  const today = bankToday();
  // The bank's day starts five hours before midnight UTC.
  const dayStart = new Date(today.getTime() - 5 * 3600 * 1000);
  const [todayCount, recent] = await Promise.all([
    prisma.giftVoucher.count({ where: { shopId: shop.id, redeemedAt: { gte: dayStart } } }),
    prisma.giftVoucher.findMany({ where: { shopId: shop.id, status: 'REDEEMED' }, orderBy: { redeemedAt: 'desc' }, take: 10 }),
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({
    shop: shopView(shop),
    gift: GIFT,
    handedOverToday: todayCount,
    // The shop sees gift numbers and times. It is never told who the donor was.
    recent: recent.map((row) => ({ number: giftNumberOf(row), at: row.redeemedAt })),
  });
}));

// Step 1 at the till: "is this code good?" Nothing changes yet.
giftsRouter.post('/check', shopOnly, tillLimiter, handle(async (req, res) => {
  await shopOf(req);
  const voucher = await voucherFor(req);
  res.json({ number: giftNumberOf(voucher), label: GIFT.label, valueRupees: GIFT.valueRupees, expiresOn: dayString(voucher.expiresOn) });
}));

// Step 2: the gift is handed over. A code works exactly once.
giftsRouter.post('/redeem', shopOnly, tillLimiter, handle(async (req, res) => {
  const shop = await shopOf(req);
  const voucher = await voucherFor(req);
  const now = new Date();
  // The check and the change are one step. If two tills send the same code
  // at the same moment, only one of them finds the voucher still unused.
  const changed = await prisma.giftVoucher.updateMany({
    where: { id: voucher.id, status: 'ISSUED' },
    data: { status: 'REDEEMED', redeemedAt: now, shopId: shop.id, redeemedById: req.user!.id },
  });
  if (changed.count === 0) {
    await audit(req, 'GIFT_CODE_REFUSED', 'GiftVoucher', voucher.id, 'already collected');
    throw new Refusal(409, 'This gift was collected a moment ago');
  }
  await audit(req, 'GIFT_REDEEMED', 'GiftVoucher', voucher.id, `${giftNumberOf(voucher)} at shop ${shop.id}`);
  res.json({ number: giftNumberOf(voucher), label: GIFT.label, valueRupees: GIFT.valueRupees, collectedAt: now });
}));
