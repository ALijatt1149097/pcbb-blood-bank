// Blood stock: what is in the fridge, by blood group and expiry date, the
// lab's test results, and removing bags that must not be used.
import { Router } from 'express';
import type { Prisma, Role } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { bankToday, dayString } from '../lib/dates.js';
import { firstProblem, handle, Refusal } from '../lib/http.js';
import { SCREENING_TESTS, type ScreeningTest } from '../lib/rules.js';
import {
  DISCARDABLE, sealScreening, STOCK_VIEWS, stockByGroup, stockRules, stockTotals, unitDetail, unitSummary, viewFilter, viewOrder,
} from '../lib/stock.js';
import { bloodGroupField, BLOOD_GROUPS } from '../lib/validation.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const stockRouter = Router();
stockRouter.use(requireAuth);

// Who may look at the bags one by one.
const canRead = requireRole('SUPER_ADMIN', 'BANK_STAFF', 'LAB_TECH', 'AUDITOR');
// Hospitals may see how much of each group there is, and nothing about any one bag.
const canSeeLevels = requireRole('SUPER_ADMIN', 'BANK_STAFF', 'LAB_TECH', 'AUDITOR', 'HOSPITAL_STAFF');
// The lab decides whether a bag is safe. The people who hand blood out do
// not test it, and the people who test it do not hand it out.
const canTest = requireRole('SUPER_ADMIN', 'LAB_TECH');
const canDiscard = requireRole('SUPER_ADMIN', 'BANK_STAFF');
/** Who is told which test reacted. Everyone else learns only "clear" or "not clear". */
const seesResults = (role: Role): boolean => role === 'SUPER_ADMIN' || role === 'LAB_TECH';

stockRouter.get('/summary', canSeeLevels, handle(async (req, res) => {
  const today = bankToday();
  const groups = await stockByGroup(today);
  if (req.user!.role === 'HOSPITAL_STAFF') {
    res.json({
      today: dayString(today),
      rules: stockRules,
      groups: groups.map(({ bloodGroup, available, level }) => ({ bloodGroup, available, level })),
    });
    return;
  }
  res.json({ today: dayString(today), rules: stockRules, groups, totals: await stockTotals(today) });
}));

const listSchema = z.object({
  view: z.enum(STOCK_VIEWS).default('available'),
  bloodGroup: z.enum(BLOOD_GROUPS).optional(),
  // Part of a bag number, as typed or read from the label.
  search: z.string().trim().max(30).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

stockRouter.get('/units', canRead, handle(async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid list options' });
    return;
  }
  const { view, bloodGroup, search, page, pageSize } = parsed.data;
  const today = bankToday();
  const where: Prisma.BloodUnitWhereInput = {
    ...viewFilter(view, today),
    ...(bloodGroup ? { bloodGroup } : {}),
    ...(search ? { bagNumber: { contains: search, mode: 'insensitive' } } : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.bloodUnit.count({ where }),
    prisma.bloodUnit.findMany({
      where,
      orderBy: viewOrder(view),
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { request: { select: { id: true, serial: true, createdAt: true, hospital: { select: { name: true } } } } },
    }),
  ]);
  res.json({ total, page, pageSize, view, items: rows.map((row) => unitSummary(row, today)) });
}));

const unitInclude = {
  testedBy: { select: { fullName: true } },
  discardedBy: { select: { fullName: true } },
  donation: { select: { donor: { select: { id: true, fullName: true } } } },
  request: { select: { id: true, serial: true, createdAt: true, hospital: { select: { name: true } } } },
} satisfies Prisma.BloodUnitInclude;

stockRouter.get('/units/:id', canRead, handle(async (req, res) => {
  const unit = await prisma.bloodUnit.findUnique({ where: { id: req.params.id }, include: unitInclude });
  if (!unit) {
    res.status(404).json({ error: 'Blood bag not found' });
    return;
  }
  const full = seesResults(req.user!.role);
  // Reading test results is reading health information, so it is logged.
  if (full && unit.testedAt) await audit(req, 'VIEW', 'BloodUnit', unit.id, 'test results');
  res.json(unitDetail(unit, full));
}));

// --------------------------------------------------------------- Lab tests

const outcome = z.enum(['NON_REACTIVE', 'REACTIVE'], { message: 'Choose a result for every test' });
const testSchema = z.object({
  // The group the lab found. It is the lab's answer that goes on the bag.
  bloodGroup: bloodGroupField,
  results: z.object(Object.fromEntries(SCREENING_TESTS.map((test) => [test, outcome])) as Record<ScreeningTest, typeof outcome>, {
    message: 'Choose a result for every test',
  }),
  // Must be true when the lab's group differs from the one on record.
  confirmGroupChange: z.boolean().optional(),
});

stockRouter.post('/units/:id/test', canTest, handle(async (req, res) => {
  const parsed = testSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose a result for every test') });
    return;
  }
  const { bloodGroup, results, confirmGroupChange } = parsed.data;
  const unit = await prisma.bloodUnit.findUnique({ where: { id: req.params.id }, include: { donation: { select: { donorId: true } } } });
  if (!unit) {
    res.status(404).json({ error: 'Blood bag not found' });
    return;
  }
  if (unit.status !== 'QUARANTINE') {
    res.status(409).json({ error: 'This bag has already been tested or removed' });
    return;
  }
  const today = bankToday();
  if (unit.expiresOn < today) {
    res.status(409).json({ error: 'This bag is past its expiry date. It cannot be released, only removed' });
    return;
  }
  const groupChanged = bloodGroup !== unit.bloodGroup;
  if (groupChanged && !confirmGroupChange) {
    res.status(409).json({
      error: `The record says ${unit.bloodGroup} and you chose ${bloodGroup}. Check the sample again, then confirm the change`,
      needsConfirmation: true,
    });
    return;
  }

  const reactive = SCREENING_TESTS.filter((test) => results[test] === 'REACTIVE');
  const safe = reactive.length === 0;
  await prisma.$transaction(async (tx) => {
    // "Only if it is still in quarantine": two people saving at once cannot both win.
    const changed = await tx.bloodUnit.updateMany({
      where: { id: unit.id, status: 'QUARANTINE' },
      data: {
        bloodGroup,
        status: safe ? 'AVAILABLE' : 'DISCARDED',
        testedAt: new Date(),
        testedById: req.user!.id,
        screeningEnc: sealScreening(reactive),
        ...(safe ? {} : { discardReason: 'FAILED_SCREENING', discardedAt: new Date(), discardedById: req.user!.id }),
      },
    });
    if (changed.count !== 1) throw new Refusal(409, 'This bag has already been tested or removed');
    // The lab's result is the tested truth, so the donor's record follows it.
    if (groupChanged) await tx.donor.update({ where: { id: unit.donation.donorId }, data: { bloodGroup } });
  });
  // The log says that a bag passed or failed, never which test reacted.
  await audit(req, 'TEST_RECORDED', 'BloodUnit', unit.id, safe ? 'clear, released to stock' : 'not clear, removed');
  if (groupChanged) await audit(req, 'BLOOD_GROUP_CORRECTED', 'Donor', unit.donation.donorId, `${unit.bloodGroup} to ${bloodGroup}, bag ${unit.bagNumber}`);

  const saved = await prisma.bloodUnit.findUniqueOrThrow({ where: { id: unit.id }, include: unitInclude });
  res.json(unitDetail(saved, seesResults(req.user!.role)));
}));

// ---------------------------------------------------------- Removing a bag

const DISCARD_REASONS = ['EXPIRED', 'DAMAGED', 'OTHER'] as const;
const discardSchema = z
  .object({
    reason: z.enum(DISCARD_REASONS, { message: 'Choose why the bag is being removed' }),
    note: z.string().trim().max(300, 'Keep the note under 300 characters').optional(),
  })
  .refine((value) => value.reason !== 'OTHER' || (value.note ?? '').length >= 5, { message: 'Say in a few words why the bag is being removed' });

stockRouter.post('/units/:id/discard', canDiscard, handle(async (req, res) => {
  const parsed = discardSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose why the bag is being removed') });
    return;
  }
  const { reason, note } = parsed.data;
  const unit = await prisma.bloodUnit.findUnique({ where: { id: req.params.id } });
  if (!unit) {
    res.status(404).json({ error: 'Blood bag not found' });
    return;
  }
  if (unit.status === 'RESERVED') {
    res.status(409).json({ error: 'This bag is reserved for a hospital request. Release it from the request first' });
    return;
  }
  if (!DISCARDABLE.includes(unit.status)) {
    res.status(409).json({ error: unit.status === 'ISSUED' ? 'This bag has already been sent to a hospital' : 'This bag has already been removed' });
    return;
  }
  if (reason === 'EXPIRED' && unit.expiresOn >= bankToday()) {
    res.status(422).json({ error: `This bag is in date until ${dayString(unit.expiresOn)}. Choose another reason` });
    return;
  }
  const changed = await prisma.bloodUnit.updateMany({
    where: { id: unit.id, status: { in: DISCARDABLE } },
    data: { status: 'DISCARDED', discardReason: reason, discardNote: note || null, discardedAt: new Date(), discardedById: req.user!.id },
  });
  if (changed.count !== 1) throw new Refusal(409, 'This bag was changed by someone else just now. Reload the page');
  await audit(req, 'DISCARD', 'BloodUnit', unit.id, reason);
  const saved = await prisma.bloodUnit.findUniqueOrThrow({ where: { id: unit.id }, include: unitInclude });
  res.json(unitDetail(saved, seesResults(req.user!.role)));
}));
