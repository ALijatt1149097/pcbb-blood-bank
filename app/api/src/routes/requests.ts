// Hospital blood requests, from asking to receiving:
//
//   PENDING ──approve──▶ APPROVED ──dispatch──▶ DISPATCHED ──deliver──▶ DELIVERED
//      │                    │  ▲
//      ├─reject─▶ REJECTED  │  └─ release (back to PENDING, bags return to stock)
//      └─cancel─▶ CANCELLED ◀─cancel
//
// The hospital asks, cancels and confirms delivery. The blood bank approves,
// rejects, releases and dispatches. Nobody does both sides: the one who
// sends the blood is never the one who says it arrived.
//
// Every step is "move from status X to status Y, only if it is still X",
// done by the database in one go. Two people pressing a button at the same
// moment cannot both succeed, and a request cannot skip a step.
import { Router, type Request } from 'express';
import type { Prisma, RequestStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { alertForEmergency } from '../lib/alerts.js';
import { audit } from '../lib/audit.js';
import { addDays, bankToday, dayString, parseDay } from '../lib/dates.js';
import { firstProblem, handle, limiter, Refusal } from '../lib/http.js';
import { OPEN_STATUSES, pickUnits, requestDetail, requestInclude, requestSummary, stockFor } from '../lib/requests.js';
import { MAX_DAYS_AHEAD, MAX_UNITS_PER_REQUEST, REQUEST_REASONS } from '../lib/rules.js';
import { requestNumberOf } from '../lib/stock.js';
import { bloodGroupField } from '../lib/validation.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const requestsRouter = Router();
requestsRouter.use(requireAuth);

const canSee = requireRole('SUPER_ADMIN', 'BANK_STAFF', 'AUDITOR', 'HOSPITAL_STAFF');
const bankOnly = requireRole('SUPER_ADMIN', 'BANK_STAFF');
const hospitalOnly = requireRole('HOSPITAL_STAFF');

/** The hospital a member of hospital staff belongs to. */
function ownHospital(req: Request): string {
  if (!req.user!.hospitalId) throw new Refusal(403, 'Your account is not linked to a hospital. Ask the administrator');
  return req.user!.hospitalId;
}

/**
 * Hospital staff see the requests of their own hospital and no others. This
 * condition is added to every query they cause, so the address of another
 * hospital's request leads to "not found", exactly like one that does not exist.
 */
const visibleTo = (req: Request): Prisma.BloodRequestWhereInput =>
  req.user!.role === 'HOSPITAL_STAFF' ? { hospitalId: ownHospital(req) } : {};

const NOT_FOUND = 'Request not found';
const MOVED_ON = 'This request has moved on since you opened it. Reload the page';

// -------------------------------------------------------------------- Lists

const VIEWS = ['open', 'waiting', 'closed', 'all'] as const;
const viewFilter: Record<(typeof VIEWS)[number], Prisma.BloodRequestWhereInput> = {
  open: { status: { in: OPEN_STATUSES } },
  waiting: { status: 'PENDING' },
  closed: { status: { notIn: OPEN_STATUSES } },
  all: {},
};

const listSchema = z.object({
  view: z.enum(VIEWS).default('open'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

requestsRouter.get('/', canSee, handle(async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid list options' });
    return;
  }
  const { view, page, pageSize } = parsed.data;
  const where = { ...visibleTo(req), ...viewFilter[view] };
  const waiting = view === 'open' || view === 'waiting';
  const [total, rows] = await Promise.all([
    prisma.bloodRequest.count({ where }),
    prisma.bloodRequest.findMany({
      where,
      // Work still to do: the most urgent first, and among equals the one
      // that has waited longest. Finished work: the newest first.
      orderBy: waiting ? [{ urgency: 'desc' }, { createdAt: 'asc' }] : [{ createdAt: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { hospital: { select: { name: true, city: true } } },
    }),
  ]);
  res.json({ total, page, pageSize, view, items: rows.map(requestSummary) });
}));

// How many requests are at each stage, for the dashboard.
requestsRouter.get('/summary', canSee, handle(async (req, res) => {
  const scope = visibleTo(req);
  const count = (where: Prisma.BloodRequestWhereInput) => prisma.bloodRequest.count({ where: { ...scope, ...where } });
  const [pending, emergencies, approved, dispatched] = await Promise.all([
    count({ status: 'PENDING' }),
    count({ status: 'PENDING', urgency: 'EMERGENCY' }),
    count({ status: 'APPROVED' }),
    count({ status: 'DISPATCHED' }),
  ]);
  res.json({ pending, emergencies, approved, dispatched });
}));

// --------------------------------------------------------- Asking for blood

const createSchema = z.object({
  // The hospital's own number for the patient. No name: PCBB does not need one.
  patientRef: z
    .string({ message: "Enter the patient's hospital number" })
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9/-]{2,29}$/, "The patient's hospital number is 3 to 30 letters, digits, dashes or slashes, for example MR-2026-00123"),
  bloodGroup: bloodGroupField,
  unitsRequested: z.coerce
    .number({ message: 'Enter how many bags are needed' })
    .int('Enter a whole number of bags')
    .min(1, 'Ask for at least 1 bag')
    .max(MAX_UNITS_PER_REQUEST, `One request can ask for up to ${MAX_UNITS_PER_REQUEST} bags. For more, phone the blood bank`),
  urgency: z.enum(['ROUTINE', 'URGENT', 'EMERGENCY'], { message: 'Choose how urgent the request is' }),
  reason: z.enum(REQUEST_REASONS, { message: 'Choose what the blood is needed for' }),
  neededBy: z
    .string({ message: 'Enter the date the blood is needed by' })
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date as year-month-day')
    .refine((value) => dayString(parseDay(value)) === value, 'That is not a real date'),
  ward: z.string().trim().max(80, 'Keep the ward under 80 characters').nullish(),
  notes: z.string().trim().max(500, 'Keep the notes under 500 characters').nullish(),
});

// A signed-in account is needed, so this is not open to the internet. The
// limit is for a stolen or misused hospital account: it cannot bury the
// blood bank in requests.
const createLimiter = limiter(30, 15, 'Too many requests in a short time. Try again in a few minutes');

requestsRouter.post('/', hospitalOnly, createLimiter, handle(async (req, res) => {
  // The hospital comes from the signed-in account, never from the form, so
  // nobody can file a request in another hospital's name.
  const hospitalId = ownHospital(req);
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid request details') });
    return;
  }
  const { neededBy, ward, notes, ...rest } = parsed.data;
  const today = bankToday();
  const day = parseDay(neededBy);
  // Yesterday is allowed for: where the person is, the date may not have changed yet.
  if (day < addDays(today, -1)) {
    res.status(400).json({ error: 'The date the blood is needed by is in the past' });
    return;
  }
  if (day > addDays(today, MAX_DAYS_AHEAD)) {
    res.status(400).json({ error: `Blood can be requested up to ${MAX_DAYS_AHEAD} days ahead` });
    return;
  }

  // One open request per patient at a time. A second one is nearly always a
  // double click or a colleague who did not know, and it would hold back
  // blood that another patient needs.
  const open = await prisma.bloodRequest.findFirst({
    where: { hospitalId, patientRef: rest.patientRef, status: { in: OPEN_STATUSES } },
    select: { id: true, serial: true, createdAt: true },
  });
  if (open) {
    res.status(409).json({ error: `This patient already has an open request (${requestNumberOf(open)})`, requestId: open.id });
    return;
  }

  const created = await prisma.bloodRequest.create({
    data: {
      ...rest, neededBy: day, ward: ward || null, notes: notes || null, hospitalId, requestedById: req.user!.id,
      events: { create: { kind: 'SUBMITTED', byId: req.user!.id } },
    },
    include: requestInclude,
  });
  await audit(req, 'CREATE', 'BloodRequest', created.id, `${rest.unitsRequested} x ${rest.bloodGroup}, ${rest.urgency}`);
  // An emergency that the shelf cannot cover with the patient's own group:
  // matching donors nearby are alerted straight away (see lib/alerts.ts).
  const alerted = await alertForEmergency(created);
  if (alerted) await audit(req, 'ALERT_SENT', 'DonorAlert', alerted.id, `automatic, ${alerted.donors} donors`);
  res.status(201).json(requestDetail(created, req.user!));
}));

// --------------------------------------------------------------- One request

requestsRouter.get('/:id', canSee, handle(async (req, res) => {
  const row = await prisma.bloodRequest.findFirst({ where: { id: req.params.id, ...visibleTo(req) }, include: requestInclude });
  if (!row) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  res.json(await withStock(row, req.user!));
}));

/**
 * The request as this person may see it. While a decision is due, the blood
 * bank also gets what is in stock for this patient, so every answer that
 * leaves a request waiting (opening it, taking an approval back) carries
 * fresh numbers.
 */
async function withStock(row: Parameters<typeof requestDetail>[0], viewer: Parameters<typeof requestDetail>[1]) {
  const detail = requestDetail(row, viewer);
  const stock = detail.can.approve ? await stockFor(prisma, row) : null;
  return { ...detail, stock };
}

/** Loads the request a step is about, or refuses. Hospital staff only ever reach their own. */
async function findVisible(req: Request) {
  const row = await prisma.bloodRequest.findFirst({ where: { id: req.params.id, ...visibleTo(req) } });
  if (!row) throw new Refusal(404, NOT_FOUND);
  return row;
}

/** Sends back the request as it now stands. */
async function answer(req: Request, id: string) {
  const row = await prisma.bloodRequest.findUniqueOrThrow({ where: { id }, include: requestInclude });
  return withStock(row, req.user!);
}

/** The one way a request changes status: only if it is still in one of `from`. */
async function move(tx: Prisma.TransactionClient, id: string, from: RequestStatus[], data: Prisma.BloodRequestUpdateManyMutationInput) {
  const changed = await tx.bloodRequest.updateMany({ where: { id, status: { in: from } }, data });
  if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
}

/** Puts the bags reserved for a request back into stock. */
const releaseUnits = (tx: Prisma.TransactionClient, requestId: string) =>
  tx.bloodUnit.updateMany({ where: { requestId, status: 'RESERVED' }, data: { status: 'AVAILABLE', requestId: null } });

const noteField = (max: number) => z.string().trim().max(max, `Keep the note under ${max} characters`).nullish();
const reasonField = z
  .string({ message: 'Give a short reason' })
  .trim()
  .min(5, 'Give a short reason, so the other side knows what happened')
  .max(300, 'Keep the reason under 300 characters');

// ---------------------------------------------------- Blood bank: decisions

const approveSchema = z.object({
  units: z.coerce.number({ message: 'Enter how many bags to send' }).int('Enter a whole number of bags').min(1, 'Approve at least 1 bag'),
  // Off: bags of the patient's own group only. On: other safe groups may fill the gap.
  allowCompatible: z.boolean().default(false),
  note: noteField(300),
});

requestsRouter.post('/:id/approve', bankOnly, handle(async (req, res) => {
  const parsed = approveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Enter how many bags to send') });
    return;
  }
  const { units, allowCompatible, note } = parsed.data;
  const request = await findVisible(req);
  if (units > request.unitsRequested) {
    res.status(400).json({ error: `The hospital asked for ${request.unitsRequested}. You cannot approve more than that` });
    return;
  }

  // Changing the request and reserving the bags happen together or not at all.
  const picked = await prisma.$transaction(async (tx) => {
    await move(tx, request.id, ['PENDING'], { status: 'APPROVED', unitsApproved: units, decisionNote: note || null });
    const bags = await pickUnits(tx, request, units, allowCompatible);
    if (bags.length < units) {
      const what = allowCompatible ? 'suitable blood' : `${request.bloodGroup} blood`;
      throw new Refusal(409, bags.length === 0
        ? `There is no ${what} in stock that will still be in date on ${dayString(request.neededBy)}`
        : `Only ${bags.length} ${bags.length === 1 ? 'bag' : 'bags'} of ${what} ${bags.length === 1 ? 'is' : 'are'} in stock. Approve that many, or fewer`);
    }
    // "Only if still available": a bag someone else reserved a moment ago is
    // not taken twice. If that happened, everything above is undone.
    const reserved = await tx.bloodUnit.updateMany({
      where: { id: { in: bags.map((bag) => bag.id) }, status: 'AVAILABLE' },
      data: { status: 'RESERVED', requestId: request.id },
    });
    if (reserved.count !== units) throw new Refusal(409, 'The stock changed while you were deciding. Try again');
    await tx.requestEvent.create({
      data: { requestId: request.id, kind: 'APPROVED', byId: req.user!.id, note: `${units} of ${request.unitsRequested} ${request.unitsRequested === 1 ? 'bag' : 'bags'}${note ? `. ${note}` : ''}` },
    });
    return bags;
  });
  const otherGroups = picked.filter((bag) => bag.bloodGroup !== request.bloodGroup).length;
  await audit(req, 'APPROVE', 'BloodRequest', request.id, `${units} bags${otherGroups ? `, ${otherGroups} of another group` : ''}`);
  res.json(await answer(req, request.id));
}));

const reasonSchema = z.object({ reason: reasonField });

requestsRouter.post('/:id/reject', bankOnly, handle(async (req, res) => {
  const parsed = reasonSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Give a short reason') });
    return;
  }
  const request = await findVisible(req);
  await prisma.$transaction(async (tx) => {
    await move(tx, request.id, ['PENDING'], { status: 'REJECTED', decisionNote: parsed.data.reason });
    await tx.requestEvent.create({ data: { requestId: request.id, kind: 'REJECTED', byId: req.user!.id, note: parsed.data.reason } });
  });
  await audit(req, 'REJECT', 'BloodRequest', request.id);
  res.json(await answer(req, request.id));
}));

// Takes an approval back: the bags return to stock and the request waits
// for a new decision. For a wrong click, a damaged bag, or stock that is
// needed more urgently elsewhere.
requestsRouter.post('/:id/release', bankOnly, handle(async (req, res) => {
  const parsed = reasonSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Give a short reason') });
    return;
  }
  const request = await findVisible(req);
  await prisma.$transaction(async (tx) => {
    await move(tx, request.id, ['APPROVED'], { status: 'PENDING', unitsApproved: null, decisionNote: null });
    await releaseUnits(tx, request.id);
    await tx.requestEvent.create({ data: { requestId: request.id, kind: 'RELEASED', byId: req.user!.id, note: parsed.data.reason } });
  });
  await audit(req, 'RELEASE', 'BloodRequest', request.id);
  res.json(await answer(req, request.id));
}));

requestsRouter.post('/:id/dispatch', bankOnly, handle(async (req, res) => {
  const request = await findVisible(req);
  const today = bankToday();
  await prisma.$transaction(async (tx) => {
    await move(tx, request.id, ['APPROVED'], { status: 'DISPATCHED' });
    // A bag can run out of date while it waits on the reserved shelf. It
    // must not leave the building.
    const tooOld = await tx.bloodUnit.findFirst({
      where: { requestId: request.id, status: 'RESERVED', expiresOn: { lt: today } },
      select: { bagNumber: true },
    });
    if (tooOld) {
      throw new Refusal(409, `Bag ${tooOld.bagNumber} has passed its expiry date. Take the approval back, then approve again to choose fresh bags`);
    }
    const sent = await tx.bloodUnit.updateMany({
      where: { requestId: request.id, status: 'RESERVED' },
      data: { status: 'ISSUED', issuedAt: new Date() },
    });
    if (sent.count === 0) throw new Refusal(409, 'No bags are reserved for this request. Take the approval back and approve again');
    await tx.requestEvent.create({ data: { requestId: request.id, kind: 'DISPATCHED', byId: req.user!.id, note: `${sent.count} ${sent.count === 1 ? 'bag' : 'bags'}` } });
  });
  await audit(req, 'DISPATCH', 'BloodRequest', request.id);
  res.json(await answer(req, request.id));
}));

// -------------------------------------------------- Hospital: cancel, receive

const noteSchema = z.object({ note: noteField(300) });

requestsRouter.post('/:id/cancel', hospitalOnly, handle(async (req, res) => {
  const parsed = noteSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid note') });
    return;
  }
  const request = await findVisible(req);
  await prisma.$transaction(async (tx) => {
    await move(tx, request.id, ['PENDING', 'APPROVED'], { status: 'CANCELLED' });
    // Bags that were set aside go straight back into stock for someone else.
    await releaseUnits(tx, request.id);
    await tx.requestEvent.create({ data: { requestId: request.id, kind: 'CANCELLED', byId: req.user!.id, note: parsed.data.note || null } });
  });
  await audit(req, 'CANCEL', 'BloodRequest', request.id);
  res.json(await answer(req, request.id));
}));

requestsRouter.post('/:id/deliver', hospitalOnly, handle(async (req, res) => {
  const parsed = noteSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid note') });
    return;
  }
  const request = await findVisible(req);
  await prisma.$transaction(async (tx) => {
    await move(tx, request.id, ['DISPATCHED'], { status: 'DELIVERED' });
    await tx.requestEvent.create({ data: { requestId: request.id, kind: 'DELIVERED', byId: req.user!.id, note: parsed.data.note || null } });
  });
  await audit(req, 'DELIVER', 'BloodRequest', request.id);
  res.json(await answer(req, request.id));
}));
