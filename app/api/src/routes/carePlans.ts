// Thalassaemia care plans.
//
//   A hospital       registers a patient who needs blood every few weeks,
//                    keeps the dates up to date and records each transfusion.
//   The blood bank   matches regular donors to the patient: it is shown the
//                    best candidates, invites them, and can take a donor's
//                    answer by phone.
//   A donor          joins (or leaves) the regular donor programme, answers
//                    an invitation, and sees when their next turn is.
//
// The hospital never learns who the donors are, and a donor never learns
// who the patient is. Each side reaches this router with its own role, and
// every answer is built for that role (see lib/carePlans.ts).
import { Router, type Request } from 'express';
import { Prisma, type CarePlanStatus } from '@prisma/client';
import { z } from 'zod';
import { audit } from '../lib/audit.js';
import { ON_PANEL, openInvitations, ownMembershipView, panelNeeded, planDetail, planInclude, planNumberOf, planSummary } from '../lib/carePlans.js';
import type { BloodGroup } from '../lib/compatibility.js';
import { addDays, bankToday, dayString, parseDay } from '../lib/dates.js';
import { findDonors } from '../lib/donorMatch.js';
import { firstProblem, handle, limiter, Refusal } from '../lib/http.js';
import { CARE_INTERVAL_DAYS, CARE_MAX_UNITS_PER_VISIT, MAX_CANDIDATES, MAX_PANELS_PER_DONOR } from '../lib/matchRules.js';
import { decrypt } from '../lib/pii.js';
import { prisma } from '../lib/prisma.js';
import { isDonorAge, MIN_DAYS_BETWEEN_DONATIONS } from '../lib/rules.js';
import { bloodGroupField } from '../lib/validation.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const carePlansRouter = Router();
carePlansRouter.use(requireAuth);

const canSee = requireRole('SUPER_ADMIN', 'BANK_STAFF', 'AUDITOR', 'HOSPITAL_STAFF');
const bankOnly = requireRole('SUPER_ADMIN', 'BANK_STAFF');
const hospitalOnly = requireRole('HOSPITAL_STAFF');
const donorOnly = requireRole('DONOR');

const NOT_FOUND = 'Care plan not found';
const MOVED_ON = 'This has changed since you opened it. Reload the page';

function ownHospital(req: Request): string {
  if (!req.user!.hospitalId) throw new Refusal(403, 'Your account is not linked to a hospital. Ask the administrator');
  return req.user!.hospitalId;
}

/** Hospital staff reach the plans of their own hospital and no others. */
const visibleTo = (req: Request): Prisma.CarePlanWhereInput => (req.user!.role === 'HOSPITAL_STAFF' ? { hospitalId: ownHospital(req) } : {});

// ============================================================ For the donor

const ownDonor = (req: Request) => prisma.donor.findUnique({ where: { userId: req.user!.id } });

const membershipInclude = {
  plan: { include: { hospital: { select: { name: true, city: true } }, panel: planInclude.panel } },
} satisfies Prisma.CarePlanDonorInclude;

// My place in the regular donor programme: am I in it, who was I matched with, when is my turn.
carePlansRouter.get('/mine', donorOnly, handle(async (req, res) => {
  const donor = await ownDonor(req);
  const rules = { daysBetweenDonations: MIN_DAYS_BETWEEN_DONATIONS, usualIntervalDays: CARE_INTERVAL_DAYS.usual };
  if (!donor) {
    res.json({ hasDonorRecord: false, regularDonor: false, bloodGroup: null, memberships: [], rules });
    return;
  }
  const [preference, memberships] = await Promise.all([
    prisma.donorPreference.findUnique({ where: { donorId: donor.id } }),
    prisma.carePlanDonor.findMany({
      where: { donorId: donor.id, status: { in: ON_PANEL }, plan: { status: { not: 'ENDED' } } },
      include: membershipInclude,
      orderBy: { createdAt: 'desc' },
    }),
  ]);
  res.json({
    hasDonorRecord: true,
    regularDonor: preference?.regularDonor ?? false,
    bloodGroup: donor.bloodGroup,
    memberships: memberships.map((row) => ownMembershipView(row)),
    rules,
  });
}));

const programmeSchema = z.object({ regularDonor: z.boolean({ message: 'Choose yes or no' }) });

// Joining is a promise to give several times a year, so it is the donor's own
// choice and theirs alone. Leaving also gives up any place on a panel.
carePlansRouter.put('/programme', donorOnly, handle(async (req, res) => {
  const parsed = programmeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose yes or no') });
    return;
  }
  const { regularDonor } = parsed.data;
  const donor = await ownDonor(req);
  if (!donor) {
    res.status(404).json({ error: 'This account has no donor record' });
    return;
  }
  if (regularDonor && !isDonorAge(decrypt(donor.dateOfBirthEnc, 'donor.dateOfBirth'))) {
    res.status(422).json({ error: 'Regular donors must be between 18 and 65 years old' });
    return;
  }
  await prisma.$transaction(async (tx) => {
    await tx.donorPreference.upsert({ where: { donorId: donor.id }, update: { regularDonor }, create: { donorId: donor.id, regularDonor } });
    if (!regularDonor) {
      const now = new Date();
      await tx.carePlanDonor.updateMany({ where: { donorId: donor.id, status: 'INVITED' }, data: { status: 'DECLINED', respondedAt: now, byStaff: false } });
      await tx.carePlanDonor.updateMany({ where: { donorId: donor.id, status: 'ACTIVE' }, data: { status: 'LEFT', respondedAt: now, byStaff: false } });
    }
  });
  await audit(req, 'REGULAR_DONOR', 'Donor', donor.id, regularDonor ? 'joined' : 'left');
  res.json({ regularDonor });
}));

const replySchema = z.object({ accept: z.boolean({ message: 'Choose yes or no' }) });

carePlansRouter.post('/mine/:memberId/respond', donorOnly, handle(async (req, res) => {
  const parsed = replySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose yes or no') });
    return;
  }
  const donor = await ownDonor(req);
  // "Only my own invitation, and only while it still stands", in one step.
  const changed = donor
    ? await prisma.carePlanDonor.updateMany({
        where: { id: req.params.memberId, ...openInvitations(donor.id) },
        data: { status: parsed.data.accept ? 'ACTIVE' : 'DECLINED', respondedAt: new Date(), byStaff: false },
      })
    : { count: 0 };
  if (changed.count !== 1) {
    res.status(404).json({ error: 'Invitation not found. It may have been withdrawn' });
    return;
  }
  await audit(req, 'PANEL_ANSWERED', 'CarePlanDonor', req.params.memberId, parsed.data.accept ? 'accepted' : 'declined');
  res.status(204).end();
}));

carePlansRouter.post('/mine/:memberId/leave', donorOnly, handle(async (req, res) => {
  const donor = await ownDonor(req);
  const changed = donor
    ? await prisma.carePlanDonor.updateMany({
        where: { id: req.params.memberId, donorId: donor.id, status: 'ACTIVE' },
        data: { status: 'LEFT', respondedAt: new Date(), byStaff: false },
      })
    : { count: 0 };
  if (changed.count !== 1) {
    res.status(404).json({ error: 'You are not on this panel' });
    return;
  }
  await audit(req, 'PANEL_LEFT', 'CarePlanDonor', req.params.memberId);
  res.status(204).end();
}));

// ==================================================================== Lists

const VIEWS = ['active', 'all'] as const;
const listSchema = z.object({
  view: z.enum(VIEWS).default('active'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

carePlansRouter.get('/', canSee, handle(async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid list options' });
    return;
  }
  const { view, page, pageSize } = parsed.data;
  const where: Prisma.CarePlanWhereInput = { ...visibleTo(req), ...(view === 'active' ? { status: { not: 'ENDED' } } : {}) };
  const [total, rows] = await Promise.all([
    prisma.carePlan.count({ where }),
    prisma.carePlan.findMany({
      where,
      // The transfusion that is due soonest comes first.
      orderBy: [{ status: 'asc' }, { nextVisitOn: 'asc' }, { serial: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: planInclude,
    }),
  ]);
  res.json({ total, page, pageSize, view, items: rows.map((row) => planSummary(row)) });
}));

// The numbers for the dashboard: how many patients, how many are due this week, how many lack donors.
carePlansRouter.get('/summary', canSee, handle(async (req, res) => {
  const today = bankToday();
  const rows = await prisma.carePlan.findMany({ where: { ...visibleTo(req), status: 'ACTIVE' }, include: planInclude });
  const plans = rows.map((row) => planSummary(row, today));
  const soon = dayString(addDays(today, 7))!;
  res.json({
    active: plans.length,
    dueSoon: plans.filter((plan) => plan.nextVisitOn! <= soon).length,
    shortOfDonors: plans.filter((plan) => plan.panel.short > 0).length,
  });
}));

// ===================================================== Hospital: the patient

const dayField = (name: string) =>
  z
    .string({ message: `Enter the ${name}` })
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `Enter the ${name} as year-month-day`)
    .refine((value) => dayString(parseDay(value)) === value, 'That is not a real date');

const scheduleFields = {
  unitsPerVisit: z.coerce
    .number({ message: 'Enter how many bags each transfusion needs' })
    .int('Enter a whole number of bags')
    .min(1, 'A transfusion needs at least 1 bag')
    .max(CARE_MAX_UNITS_PER_VISIT, `A plan covers up to ${CARE_MAX_UNITS_PER_VISIT} bags per transfusion`),
  intervalDays: z.coerce
    .number({ message: 'Enter how many days there are between transfusions' })
    .int('Enter a whole number of days')
    .min(CARE_INTERVAL_DAYS.min, `Transfusions are ${CARE_INTERVAL_DAYS.min} to ${CARE_INTERVAL_DAYS.max} days apart`)
    .max(CARE_INTERVAL_DAYS.max, `Transfusions are ${CARE_INTERVAL_DAYS.min} to ${CARE_INTERVAL_DAYS.max} days apart`),
  nextVisitOn: dayField('date of the next transfusion'),
  notes: z.string().trim().max(300, 'Keep the notes under 300 characters').nullish(),
};

const createSchema = z.object({
  // The hospital's own number for the patient. No name: PCBB does not need one.
  patientRef: z
    .string({ message: "Enter the patient's hospital number" })
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9/-]{2,29}$/, "The patient's hospital number is 3 to 30 letters, digits, dashes or slashes, for example MR-2026-00123"),
  bloodGroup: bloodGroupField,
  ...scheduleFields,
});

/** The next transfusion may be dated from yesterday (time zones) to two intervals ahead. */
function checkNextVisit(day: Date): void {
  const today = bankToday();
  if (day < addDays(today, -1)) throw new Refusal(400, 'The date of the next transfusion is in the past');
  if (day > addDays(today, 2 * CARE_INTERVAL_DAYS.max)) throw new Refusal(400, `The next transfusion can be at most ${2 * CARE_INTERVAL_DAYS.max} days ahead`);
}

const writeLimiter = limiter(30, 15, 'Too many changes in a short time. Try again in a few minutes');

carePlansRouter.post('/', hospitalOnly, writeLimiter, handle(async (req, res) => {
  const hospitalId = ownHospital(req);
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid care plan details') });
    return;
  }
  const { nextVisitOn, notes, ...rest } = parsed.data;
  const day = parseDay(nextVisitOn);
  checkNextVisit(day);
  try {
    const created = await prisma.carePlan.create({
      data: { ...rest, nextVisitOn: day, notes: notes || null, hospitalId, createdById: req.user!.id },
      include: planInclude,
    });
    await audit(req, 'CREATE', 'CarePlan', created.id, `${rest.bloodGroup}, every ${rest.intervalDays} days`);
    res.status(201).json(planDetail(created, req.user!));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const existing = await prisma.carePlan.findUnique({ where: { hospitalId_patientRef: { hospitalId, patientRef: rest.patientRef } } });
      res.status(409).json({
        error: `This patient already has a care plan${existing ? ` (${planNumberOf(existing)})` : ''}. Open it to change it or to start it again`,
        planId: existing?.id,
      });
      return;
    }
    throw error;
  }
}));

/** Loads the plan a step is about, or refuses. Hospital staff only ever reach their own. */
async function findVisible(req: Request) {
  const row = await prisma.carePlan.findFirst({ where: { id: req.params.id, ...visibleTo(req) } });
  if (!row) throw new Refusal(404, NOT_FOUND);
  return row;
}

async function answer(req: Request, id: string) {
  const row = await prisma.carePlan.findUniqueOrThrow({ where: { id }, include: planInclude });
  return planDetail(row, req.user!);
}

carePlansRouter.get('/:id', canSee, handle(async (req, res) => {
  const row = await prisma.carePlan.findFirst({ where: { id: req.params.id, ...visibleTo(req) }, include: planInclude });
  if (!row) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  res.json(planDetail(row, req.user!));
}));

const editSchema = z.object(scheduleFields);

carePlansRouter.put('/:id', hospitalOnly, writeLimiter, handle(async (req, res) => {
  const parsed = editSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid care plan details') });
    return;
  }
  const plan = await findVisible(req);
  const { nextVisitOn, notes, ...rest } = parsed.data;
  const day = parseDay(nextVisitOn);
  checkNextVisit(day);
  const changed = await prisma.carePlan.updateMany({
    where: { id: plan.id, status: { not: 'ENDED' } },
    data: { ...rest, nextVisitOn: day, notes: notes || null },
  });
  if (changed.count !== 1) throw new Refusal(409, 'This care plan has ended. Start it again before changing it');
  await audit(req, 'UPDATE', 'CarePlan', plan.id);
  res.json(await answer(req, plan.id));
}));

const visitSchema = z.object({ givenOn: dayField('date of the transfusion') });

// The transfusion happened. The plan moves on to the next one.
carePlansRouter.post('/:id/visit', hospitalOnly, handle(async (req, res) => {
  const parsed = visitSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Enter the date of the transfusion') });
    return;
  }
  const plan = await findVisible(req);
  const givenOn = parseDay(parsed.data.givenOn);
  // Tomorrow is allowed for: where the person is, the date may already have changed.
  if (givenOn > addDays(bankToday(), 1)) throw new Refusal(400, 'The date of the transfusion is in the future');
  if (plan.lastVisitOn && givenOn <= plan.lastVisitOn) {
    throw new Refusal(409, `A transfusion on ${dayString(plan.lastVisitOn)} is already recorded. Enter a later date`);
  }
  // "Only if nobody recorded one in the meantime": a double click counts once.
  const changed = await prisma.carePlan.updateMany({
    where: { id: plan.id, status: 'ACTIVE', visitsDone: plan.visitsDone },
    data: { lastVisitOn: givenOn, nextVisitOn: addDays(givenOn, plan.intervalDays), visitsDone: { increment: 1 } },
  });
  if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
  await audit(req, 'VISIT_RECORDED', 'CarePlan', plan.id, parsed.data.givenOn);
  res.json(await answer(req, plan.id));
}));

const statusSchema = z.object({ status: z.enum(['ACTIVE', 'PAUSED', 'ENDED'], { message: 'Choose what to do with the plan' }) });

carePlansRouter.post('/:id/status', hospitalOnly, handle(async (req, res) => {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose what to do with the plan') });
    return;
  }
  const plan = await findVisible(req);
  const status: CarePlanStatus = parsed.data.status;
  if (plan.status === status) throw new Refusal(409, MOVED_ON);
  await prisma.$transaction(async (tx) => {
    const changed = await tx.carePlan.updateMany({ where: { id: plan.id, status: plan.status }, data: { status } });
    if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
    // A plan that ends sets its donors free, so they can be matched with another patient.
    if (status === 'ENDED') {
      await tx.carePlanDonor.updateMany({ where: { planId: plan.id, status: { in: ON_PANEL } }, data: { status: 'REMOVED', respondedAt: new Date(), byStaff: true } });
    }
  });
  await audit(req, 'STATUS', 'CarePlan', plan.id, status);
  res.json(await answer(req, plan.id));
}));

// ================================================ Blood bank: the donor panel

/**
 * The donors who could join this patient's panel, best first: the patient's
 * own blood group before other safe groups, the same city before a nearby
 * one, proven donors first. Only people who joined the regular donor
 * programme, who are not already promised to a patient, and who were not
 * asked for this patient before.
 */
async function candidatesFor(db: Prisma.TransactionClient, plan: { id: string; bloodGroup: string; hospital: { city: string } }) {
  const [busy, asked] = await Promise.all([
    db.carePlanDonor.groupBy({ by: ['donorId'], where: { status: { in: ON_PANEL }, plan: { status: { not: 'ENDED' } } }, _count: { _all: true } }),
    db.carePlanDonor.findMany({ where: { planId: plan.id }, select: { donorId: true } }),
  ]);
  const taken = busy.filter((row) => row._count._all >= MAX_PANELS_PER_DONOR).map((row) => row.donorId);
  return findDonors(db, {
    patientGroup: plan.bloodGroup as BloodGroup,
    city: plan.hospital.city,
    consent: 'REGULAR',
    excludeDonorIds: [...taken, ...asked.map((row) => row.donorId)],
  });
}

carePlansRouter.get('/:id/candidates', bankOnly, handle(async (req, res) => {
  const plan = await prisma.carePlan.findUnique({ where: { id: req.params.id }, include: { hospital: { select: { city: true } }, panel: { select: { status: true } } } });
  if (!plan) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  const all = await candidatesFor(prisma, plan);
  const onPanel = plan.panel.filter((member) => ON_PANEL.includes(member.status)).length;
  res.json({
    total: all.length,
    stillNeeded: Math.max(0, panelNeeded(plan) - onPanel),
    items: all.slice(0, MAX_CANDIDATES).map((donor) => ({
      donorId: donor.id,
      fullName: donor.fullName,
      bloodGroup: donor.bloodGroup,
      sameGroup: donor.sameGroup,
      city: donor.city,
      km: donor.km,
      donations: donor.donations,
      nextEligibleOn: dayString(donor.nextEligibleOn),
      hasAccount: donor.hasAccount,
    })),
  });
}));

const inviteSchema = z.object({ donorId: z.string({ message: 'Choose a donor' }).min(1).max(40) });

carePlansRouter.post('/:id/panel', bankOnly, handle(async (req, res) => {
  const parsed = inviteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Choose a donor' });
    return;
  }
  const { donorId } = parsed.data;
  const plan = await prisma.carePlan.findUnique({ where: { id: req.params.id }, include: { hospital: { select: { city: true } } } });
  if (!plan) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  if (plan.status !== 'ACTIVE') throw new Refusal(409, 'Donors can only be invited to a plan that is running');
  await prisma.$transaction(async (tx) => {
    // The list is worked out again here, so a donor can only be invited if
    // every rule still holds at this very moment: programme, blood group,
    // city, age, not promised elsewhere.
    const allowed = (await candidatesFor(tx, plan)).some((donor) => donor.id === donorId);
    if (!allowed) throw new Refusal(422, 'This donor cannot be invited to this panel. Reload the list of suggested donors');
    await tx.carePlanDonor.create({ data: { planId: plan.id, donorId, invitedById: req.user!.id } });
  });
  await audit(req, 'PANEL_INVITED', 'CarePlan', plan.id, `donor ${donorId}`);
  res.status(201).json(await answer(req, plan.id));
}));

const memberSchema = z.object({ status: z.enum(['ACTIVE', 'DECLINED', 'REMOVED'], { message: 'Choose what to record' }) });

// The donor answered by phone or at the counter (ACTIVE, DECLINED), or the
// blood bank takes them off the panel (REMOVED).
carePlansRouter.post('/:id/panel/:memberId', bankOnly, handle(async (req, res) => {
  const parsed = memberSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose what to record') });
    return;
  }
  const { status } = parsed.data;
  const changed = await prisma.carePlanDonor.updateMany({
    where: { id: req.params.memberId, planId: req.params.id, status: status === 'REMOVED' ? { in: ON_PANEL } : 'INVITED' },
    data: { status, respondedAt: new Date(), byStaff: true },
  });
  if (changed.count !== 1) {
    const exists = await prisma.carePlanDonor.findFirst({ where: { id: req.params.memberId, planId: req.params.id }, select: { id: true } });
    res.status(exists ? 409 : 404).json({ error: exists ? MOVED_ON : 'This donor is not on the panel' });
    return;
  }
  await audit(req, 'PANEL_RECORDED', 'CarePlanDonor', req.params.memberId, status);
  res.json(await answer(req, req.params.id!));
}));
