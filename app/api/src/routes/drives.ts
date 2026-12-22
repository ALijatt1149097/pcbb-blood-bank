// Blood drives, from an offer to host one to the day it takes place:
//
//   PROPOSED ──approve──▶ APPROVED ──complete──▶ COMPLETED
//      │                     │
//      ├─decline─▶ DECLINED  └─cancel─▶ CANCELLED
//      └─cancel──▶ CANCELLED
//
// Anyone with an account may offer to host a drive. The blood bank approves
// or declines it. An approved drive is on the public list, and donors sign
// up for a place. On the day, the blood bank marks who came, and afterwards
// closes the drive with the number of bags collected.
//
// As with hospital requests, every step is "move from status X to status Y,
// only if it is still X", done by the database in one go.
import { Router, type Request, type Response } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { centreById, CENTRES } from '../lib/centres.js';
import { addDays, bankToday, dayString, parseDay } from '../lib/dates.js';
import { dateOfBirthOf } from '../lib/donorRecord.js';
import {
  CANCELLABLE, DRIVE_EARLIEST, DRIVE_LATEST, DRIVE_MAX_DAYS_AHEAD, DRIVE_MAX_DONORS, DRIVE_MIN_DAYS_AHEAD, DRIVE_MIN_DONORS, DRIVE_MIN_HOURS,
  driveForHost, driveForStaff, driveInclude, drivePublic, driveRules, HOLDS_A_PLACE, MAX_OPEN_PROPOSALS, minutesOf, openForSignup,
  ORGANISATION_TYPES, readsDrives, runsDrives, sealContactPhone, staffInclude,
} from '../lib/drives.js';
import { CITY_NAMES, cityPoint, knownCity, nearestCentre } from '../lib/geo.js';
import { firstProblem, handle, limiter, Refusal } from '../lib/http.js';
import { remember } from '../lib/remember.js';
import { eligibility } from '../lib/rules.js';
import { phoneField } from '../lib/validation.js';
import { optionalAuth, requireAuth, requireRole } from '../middleware/auth.js';

export const drivesRouter = Router();

const canRead = requireRole('SUPER_ADMIN', 'BANK_STAFF', 'AUDITOR');
const canRun = requireRole('SUPER_ADMIN', 'BANK_STAFF');

const NOT_FOUND = 'Blood drive not found';
const MOVED_ON = 'This drive has changed since you opened it. Reload the page';

// ------------------------------------------------------------- Public list

/** How long the public list is reused, by this server and by browsers. */
export const PUBLIC_LIST_SECONDS = 60;

/** The drives people can come to: approved, and today or later. Kept for a minute (see remember.ts). */
export const publicDrives = remember(PUBLIC_LIST_SECONDS, async () => {
  const today = bankToday();
  const rows = await prisma.bloodDrive.findMany({
    where: openForSignup(today),
    orderBy: [{ day: 'asc' }, { startTime: 'asc' }, { serial: 'asc' }],
    include: driveInclude,
  });
  return { today: dayString(today)!, rules: driveRules, cities: CITY_NAMES, items: rows.map((row) => drivePublic(row, today)) };
});

// Anyone on the internet can call this, so one address gets a fair share and no more.
const publicLimiter = limiter(120, 1, 'Too many requests. Try again in a minute');

drivesRouter.get('/public', publicLimiter, handle(async (_req, res) => {
  res.set('Cache-Control', `public, max-age=${PUBLIC_LIST_SECONDS}`);
  res.json(await publicDrives());
}));

// ---------------------------------------------------- My drives, my places

drivesRouter.get('/mine', requireAuth, handle(async (req, res) => {
  const today = bankToday();
  const donor = await prisma.donor.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
  const [hosting, signups] = await Promise.all([
    prisma.bloodDrive.findMany({ where: { proposedById: req.user!.id }, orderBy: [{ day: 'desc' }, { serial: 'desc' }], include: driveInclude }),
    donor
      ? prisma.driveSignup.findMany({
          where: { donorId: donor.id },
          orderBy: { drive: { day: 'desc' } },
          include: { drive: { include: driveInclude } },
        })
      : [],
  ]);
  res.json({
    today: dayString(today)!,
    hasDonorRecord: donor !== null,
    hosting: hosting.map((drive) => driveForHost(drive, today)),
    signups: signups.map((signup) => ({ ...drivePublic(signup.drive, today), signup: { id: signup.id, status: signup.status, signedUpAt: signup.createdAt } })),
  });
}));

// ------------------------------------------------------ The blood bank's lists

drivesRouter.get('/summary', requireAuth, canRead, handle(async (_req, res) => {
  const today = bankToday();
  const [waiting, upcoming, thisWeek, toClose] = await Promise.all([
    prisma.bloodDrive.count({ where: { status: 'PROPOSED' } }),
    prisma.bloodDrive.count({ where: openForSignup(today) }),
    prisma.bloodDrive.count({ where: { status: 'APPROVED', day: { gte: today, lte: addDays(today, 6) } } }),
    // Approved drives whose day has passed: someone has to close them with the number of bags.
    prisma.bloodDrive.count({ where: { status: 'APPROVED', day: { lt: today } } }),
  ]);
  res.json({ waiting, upcoming, thisWeek, toClose });
}));

const VIEWS = ['waiting', 'upcoming', 'past', 'all'] as const;
const viewFilter = (view: (typeof VIEWS)[number], today: Date): Prisma.BloodDriveWhereInput => {
  switch (view) {
    case 'waiting':
      return { status: 'PROPOSED' };
    case 'upcoming':
      return openForSignup(today);
    case 'past':
      return { OR: [{ status: { in: ['COMPLETED', 'DECLINED', 'CANCELLED'] } }, { status: 'APPROVED', day: { lt: today } }] };
    case 'all':
      return {};
  }
};

const listSchema = z.object({
  view: z.enum(VIEWS).default('waiting'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

drivesRouter.get('/', requireAuth, canRead, handle(async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid list options' });
    return;
  }
  const { view, page, pageSize } = parsed.data;
  const today = bankToday();
  const where = viewFilter(view, today);
  const [total, rows] = await Promise.all([
    prisma.bloodDrive.count({ where }),
    prisma.bloodDrive.findMany({
      where,
      // Work to do and drives to come: the soonest first. Finished ones: the latest first.
      orderBy: view === 'past' || view === 'all' ? [{ day: 'desc' }, { serial: 'desc' }] : [{ day: 'asc' }, { serial: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { ...driveInclude, proposedBy: { select: { fullName: true } } },
    }),
  ]);
  res.json({
    total, page, pageSize, view,
    items: rows.map((row) => ({ ...driveForHost(row, today), proposedBy: row.proposedBy.fullName })),
  });
}));

// --------------------------------------------------------- Offering to host

const timeField = (what: string) =>
  z
    .string({ message: `Enter the ${what} time` })
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, `Enter the ${what} time as hours and minutes, for example 09:00`);

const proposeSchema = z
  .object({
    organisation: z
      .string({ message: 'Enter the name of the organisation' })
      .trim()
      .min(3, 'Enter the name of the organisation, at least 3 letters')
      .max(100, 'Keep the name of the organisation under 100 characters'),
    organisationType: z.enum(ORGANISATION_TYPES, { message: 'Choose what kind of organisation it is' }),
    city: z
      .string({ message: 'Choose the city' })
      .trim()
      .refine((value) => knownCity(value) !== undefined, 'Choose a city from the list'),
    venue: z
      .string({ message: 'Enter where the drive will be held' })
      .trim()
      .min(5, 'Say where the drive will be held, for example "Main hall, Block B"')
      .max(160, 'Keep the place under 160 characters'),
    day: z
      .string({ message: 'Choose the day of the drive' })
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the day as year-month-day, for example 2027-01-15')
      .refine((value) => dayString(parseDay(value)) === value, 'That day is not a real date'),
    startTime: timeField('start'),
    endTime: timeField('end'),
    expectedDonors: z.coerce
      .number({ message: 'Enter how many donors you expect' })
      .int('Enter a whole number of donors')
      .min(DRIVE_MIN_DONORS, `A drive needs at least ${DRIVE_MIN_DONORS} donors to be worth the team's day`)
      .max(DRIVE_MAX_DONORS, `For more than ${DRIVE_MAX_DONORS} donors, plan two drives`),
    contactPhone: phoneField.nullish(),
    notes: z.string().trim().max(500, 'Keep the notes under 500 characters').nullish(),
  })
  .refine((value) => value.startTime >= DRIVE_EARLIEST && value.endTime <= DRIVE_LATEST, {
    message: `A drive runs between ${DRIVE_EARLIEST} and ${DRIVE_LATEST}`,
  })
  .refine((value) => minutesOf(value.endTime) - minutesOf(value.startTime) >= DRIVE_MIN_HOURS * 60, {
    message: `A drive lasts at least ${DRIVE_MIN_HOURS} hours`,
  });

// A person fills this form in a few times a year. More than this from one
// address in an hour is not a person.
const proposeLimiter = limiter(10, 60, 'Too many proposals from this address. Try again in an hour');

drivesRouter.post('/', requireAuth, proposeLimiter, handle(async (req, res) => {
  const parsed = proposeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Check the details of the drive') });
    return;
  }
  const { organisation, organisationType, venue, startTime, endTime, expectedDonors, contactPhone, notes } = parsed.data;
  const city = knownCity(parsed.data.city)!;
  const day = parseDay(parsed.data.day);
  const today = bankToday();
  // The blood bank's own staff may add a drive at shorter notice: they know whether a team is free.
  const minAhead = runsDrives(req.user!.role) ? 1 : DRIVE_MIN_DAYS_AHEAD;
  if (day < addDays(today, minAhead) || day > addDays(today, DRIVE_MAX_DAYS_AHEAD)) {
    res.status(422).json({
      error: `Choose a day from ${dayString(addDays(today, minAhead))} to ${dayString(addDays(today, DRIVE_MAX_DAYS_AHEAD))}. The team needs at least ${minAhead === 1 ? 'a day' : `${minAhead} days`} to prepare`,
    });
    return;
  }

  const waiting = await prisma.bloodDrive.count({ where: { proposedById: req.user!.id, status: 'PROPOSED' } });
  if (waiting >= MAX_OPEN_PROPOSALS) {
    res.status(422).json({ error: `You already have ${waiting} proposals waiting for an answer. Wait for the blood bank to reply before sending another` });
    return;
  }
  const same = await prisma.bloodDrive.findFirst({
    where: { proposedById: req.user!.id, day, status: { in: CANCELLABLE }, organisation: { equals: organisation, mode: 'insensitive' } },
    select: { id: true },
  });
  if (same) {
    res.status(409).json({ error: 'You have already proposed a drive for this organisation on that day', driveId: same.id });
    return;
  }

  const created = await prisma.bloodDrive.create({
    data: {
      organisation, organisationType, city, venue, day, startTime, endTime, expectedDonors,
      centreId: nearestCentre(cityPoint(city)!).id,
      notes: notes || null,
      contactPhoneEnc: contactPhone ? sealContactPhone(contactPhone) : null,
      proposedById: req.user!.id,
    },
    include: driveInclude,
  });
  await audit(req, 'CREATE', 'BloodDrive', created.id, `${city}, ${parsed.data.day}`);
  res.status(201).json(driveForHost(created, today));
}));

// ------------------------------------------------------------------ One drive

/** The donor record of whoever is signed in, when they have one. */
const donorOf = (req: Request) => (req.user ? prisma.donor.findUnique({ where: { userId: req.user.id } }) : null);

/**
 * One drive, described for whoever asks: the blood bank gets everything, the
 * host gets the answer and the numbers, and everyone else gets the public
 * description, and only of a drive that was approved. A drive that is still
 * a proposal, or was declined, is "not found" to them, exactly like one that
 * does not exist.
 */
async function viewFor(req: Request, id: string) {
  const today = bankToday();
  const role = req.user?.role;
  const drive = await prisma.bloodDrive.findUnique({ where: { id }, include: staffInclude });
  if (!drive) return null;

  const isStaff = role !== undefined && readsDrives(role);
  const isHost = req.user !== undefined && drive.proposedById === req.user.id;
  // "Approved at some point": the number of places is set by the approval and never removed.
  const wasPublished = drive.capacity !== null && drive.status !== 'DECLINED' && drive.status !== 'PROPOSED';
  if (!isStaff && !isHost && !wasPublished) return null;

  const donor = await donorOf(req);
  const mine = donor ? await prisma.driveSignup.findUnique({ where: { driveId_donorId: { driveId: id, donorId: donor.id } } }) : null;
  const held = mine && mine.status !== 'CANCELLED' ? { id: mine.id, status: mine.status } : null;
  const check = donor ? eligibility(dateOfBirthOf(donor), donor.lastDonationAt, drive.day) : null;

  const canRunIt = role !== undefined && runsDrives(role);
  const upcoming = drive.day >= today;
  const open = drivePublic(drive, today).open;
  const base = isStaff ? driveForStaff(drive, canRunIt, today) : isHost ? driveForHost(drive, today) : drivePublic(drive, today);
  return {
    ...base,
    viewer: isStaff ? ('staff' as const) : isHost ? ('host' as const) : ('public' as const),
    isHost,
    mySignup: held,
    /** Whether this person may give blood on the day of the drive. Null for someone with no donor record. */
    eligibility: check,
    // What this person may do with the drive right now. The screen shows only these buttons.
    can: {
      approve: canRunIt && drive.status === 'PROPOSED' && upcoming,
      decline: canRunIt && drive.status === 'PROPOSED',
      cancel: (canRunIt || isHost) && CANCELLABLE.includes(drive.status) && upcoming,
      complete: canRunIt && drive.status === 'APPROVED' && drive.day <= today,
      markAttendance: canRunIt && drive.status === 'APPROVED' && drive.day <= today,
      signUp: donor !== null && !held && open && check !== null && check.eligible,
      cancelSignup: held?.status === 'SIGNED_UP' && drive.status === 'APPROVED' && upcoming,
    },
  };
}

// The address of a drive can be guessed at, so one address gets a fair share of tries.
const readLimiter = limiter(240, 1, 'Too many requests. Try again in a minute');

drivesRouter.get('/:id', readLimiter, optionalAuth, handle(async (req, res) => {
  const view = await viewFor(req, req.params.id!);
  if (!view) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  res.json(view);
}));

/** Sends the drive back as its reader now sees it, after a change. */
async function answer(req: Request, res: Response, id: string, status = 200) {
  publicDrives.forget();
  res.status(status).json(await viewFor(req, id));
}

// ---------------------------------------------- The blood bank's decision

const approveSchema = z.object({
  capacity: z.coerce
    .number({ message: 'Enter how many places the drive has' })
    .int('Enter a whole number of places')
    .min(5, 'A drive has at least 5 places')
    .max(DRIVE_MAX_DONORS, `A drive has at most ${DRIVE_MAX_DONORS} places`),
  centreId: z
    .string()
    .refine((value) => centreById(value) !== undefined, 'Choose a centre from the list')
    .optional(),
  note: z.string().trim().max(300, 'Keep the note under 300 characters').nullish(),
});

drivesRouter.post('/:id/approve', requireAuth, canRun, handle(async (req, res) => {
  const parsed = approveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Enter how many places the drive has') });
    return;
  }
  const { capacity, centreId, note } = parsed.data;
  const drive = await prisma.bloodDrive.findUnique({ where: { id: req.params.id } });
  if (!drive) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  if (drive.status !== 'PROPOSED') {
    res.status(409).json({ error: MOVED_ON });
    return;
  }
  if (drive.day < bankToday()) {
    res.status(422).json({ error: 'The day of this drive has passed. Decline it, and ask the host to propose a new day' });
    return;
  }
  const changed = await prisma.bloodDrive.updateMany({
    where: { id: drive.id, status: 'PROPOSED' },
    data: { status: 'APPROVED', capacity, centreId: centreId ?? drive.centreId, decisionNote: note || null, decidedById: req.user!.id, decidedAt: new Date() },
  });
  if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
  await audit(req, 'APPROVE', 'BloodDrive', drive.id, `${capacity} places`);
  await answer(req, res, drive.id);
}));

const reasonSchema = z.object({
  reason: z
    .string({ message: 'Give a short reason' })
    .trim()
    .min(5, 'Give a short reason, so the host knows what to do next')
    .max(300, 'Keep the reason under 300 characters'),
});

drivesRouter.post('/:id/decline', requireAuth, canRun, handle(async (req, res) => {
  const parsed = reasonSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Give a short reason') });
    return;
  }
  const changed = await prisma.bloodDrive.updateMany({
    where: { id: req.params.id, status: 'PROPOSED' },
    data: { status: 'DECLINED', decisionNote: parsed.data.reason, decidedById: req.user!.id, decidedAt: new Date() },
  });
  if (changed.count !== 1) {
    const exists = await prisma.bloodDrive.count({ where: { id: req.params.id } });
    res.status(exists ? 409 : 404).json({ error: exists ? MOVED_ON : NOT_FOUND });
    return;
  }
  await audit(req, 'DECLINE', 'BloodDrive', req.params.id);
  await answer(req, res, req.params.id!);
}));

// Calling a drive off: the host may, and so may the blood bank.
drivesRouter.post('/:id/cancel', requireAuth, handle(async (req, res) => {
  const drive = await prisma.bloodDrive.findUnique({ where: { id: req.params.id } });
  const isHost = drive?.proposedById === req.user!.id;
  // To anyone else a drive they may not cancel is "not found", so its address tells them nothing.
  if (!drive || (!isHost && !runsDrives(req.user!.role))) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  if (!CANCELLABLE.includes(drive.status)) {
    res.status(409).json({ error: MOVED_ON });
    return;
  }
  if (drive.day < bankToday()) {
    res.status(422).json({ error: 'The day of this drive has passed. It can no longer be cancelled' });
    return;
  }
  // Once people may have signed up, they are owed a reason.
  const needsReason = drive.status === 'APPROVED';
  const parsed = reasonSchema.partial().safeParse(req.body ?? {});
  const reason = parsed.success ? parsed.data.reason : undefined;
  if (!parsed.success || (needsReason && !reason)) {
    res.status(400).json({ error: 'Give a short reason, so the people who signed up know why' });
    return;
  }
  const changed = await prisma.bloodDrive.updateMany({
    where: { id: drive.id, status: drive.status },
    data: { status: 'CANCELLED', decisionNote: reason ?? drive.decisionNote },
  });
  if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
  await audit(req, 'CANCEL', 'BloodDrive', drive.id, isHost ? 'by the host' : 'by the blood bank');
  await answer(req, res, drive.id);
}));

const completeSchema = z.object({
  bagsCollected: z.coerce
    .number({ message: 'Enter how many bags were collected' })
    .int('Enter a whole number of bags')
    .min(0, 'Enter 0 or more')
    .max(DRIVE_MAX_DONORS, `Enter at most ${DRIVE_MAX_DONORS}`),
});

drivesRouter.post('/:id/complete', requireAuth, canRun, handle(async (req, res) => {
  const parsed = completeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Enter how many bags were collected') });
    return;
  }
  const drive = await prisma.bloodDrive.findUnique({ where: { id: req.params.id } });
  if (!drive) {
    res.status(404).json({ error: NOT_FOUND });
    return;
  }
  if (drive.status !== 'APPROVED') {
    res.status(409).json({ error: MOVED_ON });
    return;
  }
  if (drive.day > bankToday()) {
    res.status(422).json({ error: 'This drive has not taken place yet' });
    return;
  }
  await prisma.$transaction(async (tx) => {
    const changed = await tx.bloodDrive.updateMany({
      where: { id: drive.id, status: 'APPROVED' },
      data: { status: 'COMPLETED', bagsCollected: parsed.data.bagsCollected },
    });
    if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
    // Anyone who was never marked as having come did not come.
    await tx.driveSignup.updateMany({ where: { driveId: drive.id, status: 'SIGNED_UP' }, data: { status: 'NO_SHOW' } });
  });
  await audit(req, 'COMPLETE', 'BloodDrive', drive.id, `${parsed.data.bagsCollected} bags`);
  await answer(req, res, drive.id);
}));

// ---------------------------------------------------------- A donor's place

// Signing up and cancelling are a click each. This is far more than a person needs.
const signupLimiter = limiter(30, 60, 'Too many sign-ups from this address. Try again in an hour');

drivesRouter.post('/:id/signup', requireAuth, signupLimiter, handle(async (req, res) => {
  const donor = await donorOf(req);
  if (!donor) {
    res.status(422).json({ error: 'Your account has no donor record. Only a registered donor can take a place at a drive' });
    return;
  }
  const today = bankToday();
  const id = req.params.id!;
  await prisma.$transaction(async (tx) => {
    // Lock the drive's row until this sign-up is saved. Two people reaching
    // for the last place are then served one after the other, and the
    // second finds the drive full.
    const locked = await tx.$queryRaw<{ id: string }[]>`select id from "BloodDrive" where id = ${id} for update`;
    if (locked.length === 0) throw new Refusal(404, NOT_FOUND);
    const drive = await tx.bloodDrive.findUniqueOrThrow({ where: { id }, include: driveInclude });
    if (drive.status === 'PROPOSED' || drive.status === 'DECLINED') throw new Refusal(404, NOT_FOUND);
    if (drive.status !== 'APPROVED' || drive.day < today) throw new Refusal(409, 'This drive is no longer open for sign-up');

    const existing = await tx.driveSignup.findUnique({ where: { driveId_donorId: { driveId: id, donorId: donor.id } } });
    if (existing && existing.status !== 'CANCELLED') throw new Refusal(409, 'You already have a place at this drive');
    if (drive.capacity === null || drive._count.signups >= drive.capacity) throw new Refusal(409, 'This drive is full. Every place has been taken');

    // A person can give blood once in twelve weeks, so one place at a time is all they can use.
    const other = await tx.driveSignup.findFirst({
      where: { donorId: donor.id, status: 'SIGNED_UP', driveId: { not: id }, drive: openForSignup(today) },
      include: { drive: { select: { id: true, organisation: true, day: true } } },
    });
    if (other) {
      throw new Refusal(409, `You already have a place at the ${other.drive.organisation} drive on ${dayString(other.drive.day)}. Cancel that one first`);
    }
    const check = eligibility(dateOfBirthOf(donor), donor.lastDonationAt, drive.day);
    if (!check.eligible) throw new Refusal(422, `You cannot give blood on the day of this drive. ${check.reason}`);

    if (existing) await tx.driveSignup.update({ where: { id: existing.id }, data: { status: 'SIGNED_UP', cancelledAt: null, createdAt: new Date() } });
    else await tx.driveSignup.create({ data: { driveId: id, donorId: donor.id } });
  });
  await audit(req, 'DRIVE_SIGNUP', 'BloodDrive', id);
  await answer(req, res, id, 201);
}));

drivesRouter.delete('/:id/signup', requireAuth, signupLimiter, handle(async (req, res) => {
  const donor = await donorOf(req);
  const id = req.params.id!;
  const changed = donor
    ? await prisma.driveSignup.updateMany({
        where: { driveId: id, donorId: donor.id, status: 'SIGNED_UP', drive: openForSignup(bankToday()) },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      })
    : { count: 0 };
  if (changed.count !== 1) {
    res.status(409).json({ error: 'You have no place at this drive to cancel' });
    return;
  }
  await audit(req, 'DRIVE_SIGNUP_CANCELLED', 'BloodDrive', id);
  await answer(req, res, id);
}));

// -------------------------------------------------------------- Who came

const attendanceSchema = z.object({ status: z.enum(['ATTENDED', 'NO_SHOW', 'SIGNED_UP'], { message: 'Choose whether the donor came' }) });

drivesRouter.post('/:id/signups/:signupId', requireAuth, canRun, handle(async (req, res) => {
  const parsed = attendanceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose whether the donor came') });
    return;
  }
  const signup = await prisma.driveSignup.findFirst({ where: { id: req.params.signupId, driveId: req.params.id }, include: { drive: true } });
  if (!signup) {
    res.status(404).json({ error: 'Sign-up not found' });
    return;
  }
  if (signup.drive.status !== 'APPROVED') {
    res.status(409).json({ error: MOVED_ON });
    return;
  }
  if (signup.drive.day > bankToday()) {
    res.status(422).json({ error: 'This drive has not taken place yet' });
    return;
  }
  const changed = await prisma.driveSignup.updateMany({
    where: { id: signup.id, status: { not: 'CANCELLED' } },
    data: { status: parsed.data.status },
  });
  if (changed.count !== 1) throw new Refusal(409, 'This donor cancelled their place');
  await audit(req, 'DRIVE_ATTENDANCE', 'DriveSignup', signup.id, parsed.data.status);
  await answer(req, res, req.params.id!);
}));

/** The centres a drive can be given to, for the approval form. */
drivesRouter.get('/options/centres', requireAuth, canRead, handle(async (_req, res) => {
  res.json({ centres: CENTRES.map(({ id, name, city }) => ({ id, name, city })) });
}));
