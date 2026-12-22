// Appointments: a donor books a visit to a donation centre, and the desk
// works through the day's list.
//
//   BOOKED ──check in──▶ ARRIVED ──a donation is recorded──▶ DONATED
//     │  ▲                 │
//     │  └── undo ─────────┤
//     │                    └─did not give today─▶ DEFERRED
//     ├─cancel─▶ CANCELLED
//     └─the day passes─▶ MISSED
//
// A donor books, moves and cancels their own visit and sees nobody else's.
// Blood bank staff do the same for any donor (at the counter or on the
// phone) and check people in. Auditors may read the day's list.
//
// Like hospital requests, every step is "move from status X to status Y,
// only if it is still X", done by the database in one go.
import { Router, type Request } from 'express';
import { Prisma, type Donor } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import {
  appointmentNumberOf, BOOK_AHEAD_DAYS, CLOSES, freePlace, FRIDAY_BREAK, lastBookableDay, MAX_MISSED, MISSED_WINDOW_DAYS,
  NOTICE_MINUTES, OPEN_VISIT, OPENS, PLACES_PER_SLOT, recentlyMissed, settleVisits, SLOT_MINUTES, slotClosed, slotEnd, slotsOn,
  takenPlaces, visitInclude, visitView,
} from '../lib/appointments.js';
import { audit } from '../lib/audit.js';
import { centreById, CENTRES, centresIn } from '../lib/centres.js';
import { addDays, bankToday, dayString, parseDay } from '../lib/dates.js';
import { readCardCode } from '../lib/donorCard.js';
import { dateOfBirthOf } from '../lib/donorRecord.js';
import { firstProblem, handle, limiter, Refusal } from '../lib/http.js';
import { DONOR_MIN_AGE, eligibility, nextEligibleDate } from '../lib/rules.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const appointmentsRouter = Router();
appointmentsRouter.use(requireAuth);

const canBook = requireRole('DONOR', 'BANK_STAFF', 'SUPER_ADMIN');
const canLook = requireRole('DONOR', 'BANK_STAFF', 'SUPER_ADMIN', 'AUDITOR');
const canSeeList = requireRole('BANK_STAFF', 'SUPER_ADMIN', 'AUDITOR');
const deskOnly = requireRole('BANK_STAFF', 'SUPER_ADMIN');

const isDesk = (req: Request): boolean => req.user!.role === 'BANK_STAFF' || req.user!.role === 'SUPER_ADMIN';

const NOT_FOUND = 'Appointment not found';
const MOVED_ON = 'This appointment has changed since you opened it. Reload the page';
const SLOT_FULL = 'That time has just filled up. Choose another time';
const NO_RECORD = 'There is no donor record linked to this account yet';

// A signed-in account is needed for all of this, so the limit is not about
// strangers. It stops one account from booking and cancelling in a loop to
// keep every chair busy.
const bookLimiter = limiter(20, 15, 'Too many bookings in a short time. Try again in a few minutes');

const dayField = (name: string) =>
  z
    .string({ message: `Choose ${name}` })
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `Choose ${name}`)
    .refine((value) => dayString(parseDay(value)) === value, 'That is not a real date');
const centreField = z.string({ message: 'Choose a donation centre' }).trim().refine((id) => centreById(id) !== undefined, 'Choose a donation centre from the list');
const slotField = z.string({ message: 'Choose a time' }).trim().regex(/^\d{2}:\d{2}$/, 'Choose a time from the list');

/** The donor record of the signed-in donor, or a refusal when there is none. */
async function ownDonor(req: Request): Promise<Donor> {
  const donor = await prisma.donor.findUnique({ where: { userId: req.user!.id } });
  if (!donor) throw new Refusal(404, NO_RECORD);
  return donor;
}

/**
 * A donor sees and changes their own visits and no others. This condition
 * is added to every query a donor causes, so the address of someone else's
 * appointment leads to "not found", exactly like one that does not exist.
 */
const visibleTo = (req: Request): Prisma.AppointmentWhereInput => (req.user!.role === 'DONOR' ? { donor: { userId: req.user!.id } } : {});

// ------------------------------------------------- Centres, hours and places

const rules = {
  opens: OPENS,
  closes: CLOSES,
  slotMinutes: SLOT_MINUTES,
  fridayBreak: FRIDAY_BREAK,
  placesPerSlot: PLACES_PER_SLOT,
  bookAheadDays: BOOK_AHEAD_DAYS,
  noticeMinutes: NOTICE_MINUTES,
  maxMissed: MAX_MISSED,
  missedWindowDays: MISSED_WINDOW_DAYS,
};

appointmentsRouter.get('/centres', canLook, handle(async (_req, res) => {
  res.json({ centres: CENTRES, rules });
}));

const availabilitySchema = z.object({ centre: centreField });

// Every day that can be booked at one centre, with the free places in each
// slot. One answer covers the whole booking screen, so choosing another day
// there needs no further waiting.
appointmentsRouter.get('/availability', canLook, handle(async (req, res) => {
  const parsed = availabilitySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose a donation centre') });
    return;
  }
  const centre = centreById(parsed.data.centre)!;
  const now = new Date();
  const today = bankToday(now);
  const last = lastBookableDay(today);
  const taken = await takenPlaces(centre.id, today, last);
  const days = [];
  for (let day = today; day <= last; day = addDays(day, 1)) {
    const date = dayString(day)!;
    const slots = slotsOn(day).map((time) => {
      const left = PLACES_PER_SLOT - (taken.get(`${date} ${time}`) ?? 0);
      return { time, ends: slotEnd(time), left: Math.max(left, 0), tooLate: slotClosed(isDesk(req), day, time, now) };
    });
    days.push({ day: date, open: slots.length > 0, free: slots.filter((s) => !s.tooLate).reduce((sum, s) => sum + s.left, 0), slots });
  }
  res.json({ centre, today: dayString(today), lastDay: dayString(last), rules, days });
}));

// ---------------------------------------------------- May this donor book?

const DAY_MS = 24 * 3600 * 1000;

/**
 * The first day from today on which the donor may give blood: after the
 * wait since their last donation, and not before they are 18. Null when
 * there is no such day, because the donor has passed the upper age limit.
 */
function firstDonationDay(donor: Donor, today: Date): Date | null {
  const dateOfBirth = dateOfBirthOf(donor);
  const eighteenth = new Date(Math.ceil((Date.parse(dateOfBirth) + DONOR_MIN_AGE * 365.25 * DAY_MS) / DAY_MS) * DAY_MS);
  const afterWait = nextEligibleDate(donor.lastDonationAt);
  const day = [today, eighteenth, ...(afterWait ? [afterWait] : [])].reduce((a, b) => (a > b ? a : b));
  // Old enough and rested by then. If the answer is still no, it is the
  // upper age limit, and that will not change on a later day.
  return eligibility(dateOfBirth, donor.lastDonationAt, day).eligible ? day : null;
}

/**
 * What the booking screen needs to know about one donor before it offers
 * any times: whether they may book at all, and from which day.
 */
async function bookingFor(donor: Donor, req: Request) {
  const today = bankToday();
  const open = await prisma.appointment.findFirst({ where: { donorId: donor.id, status: { in: OPEN_VISIT } }, include: visitInclude });
  const first = firstDonationDay(donor, today);
  const last = lastBookableDay(today);
  let allowed = true;
  let reason: string | null = null;
  if (open) {
    allowed = false;
    reason = `There is already a visit booked (${appointmentNumberOf(open)}). Change or cancel it first`;
  } else if (!first) {
    allowed = false;
    reason = eligibility(dateOfBirthOf(donor), donor.lastDonationAt, today).reason;
  } else if (first > last) {
    allowed = false;
    reason = `The next donation is possible from ${dayString(first)}. Booking opens ${BOOK_AHEAD_DAYS} days before that`;
  } else if (!isDesk(req) && (await recentlyMissed(donor.id, today)) >= MAX_MISSED) {
    allowed = false;
    reason = `${MAX_MISSED} booked visits were missed in the last ${MISSED_WINDOW_DAYS} days, so online booking is paused. Phone or visit the blood bank and the staff will book for you`;
  }
  // The centre in the donor's own city, to offer first.
  const suggestedCentre = centresIn(donor.city)[0]?.id ?? null;
  return { allowed, reason, earliestDay: first ? dayString(first) : null, suggestedCentre, open: open ? visitView(open, req.user!) : null };
}

// A donor's own visits: the one ahead of them, and the ones behind.
appointmentsRouter.get('/mine', requireRole('DONOR'), handle(async (req, res) => {
  const donor = await ownDonor(req);
  await settleVisits();
  const [booking, past] = await Promise.all([
    bookingFor(donor, req),
    prisma.appointment.findMany({
      where: { donorId: donor.id, status: { notIn: OPEN_VISIT } },
      orderBy: [{ day: 'desc' }, { slot: 'desc' }],
      take: 20,
      include: visitInclude,
    }),
  ]);
  res.json({ upcoming: booking.open, booking: { ...booking, open: undefined }, past: past.map((row) => visitView(row, req.user!)) });
}));

// The same question about any donor, for staff who book on a donor's behalf.
appointmentsRouter.get('/for/:donorId', deskOnly, handle(async (req, res) => {
  const donor = await prisma.donor.findUnique({ where: { id: req.params.donorId } });
  if (!donor) {
    res.status(404).json({ error: 'Donor not found' });
    return;
  }
  await settleVisits();
  const booking = await bookingFor(donor, req);
  res.json({
    donor: { id: donor.id, fullName: donor.fullName, bloodGroup: donor.bloodGroup, city: donor.city },
    upcoming: booking.open,
    booking: { ...booking, open: undefined },
  });
}));

// ------------------------------------------------------------------ Booking

/** Refuses a centre, day and time that cannot be booked by this person now. */
function checkSlot(req: Request, day: Date, slot: string): void {
  const now = new Date();
  const today = bankToday(now);
  if (day < today) throw new Refusal(400, 'That day has passed. Choose a later day');
  if (day > lastBookableDay(today)) throw new Refusal(400, `A visit can be booked up to ${BOOK_AHEAD_DAYS} days ahead`);
  const slots = slotsOn(day);
  if (slots.length === 0) throw new Refusal(400, 'The centres are closed on Sundays. Choose another day');
  if (!slots.includes(slot)) throw new Refusal(400, 'The centre takes no donors at that time. Choose a time from the list');
  if (slotClosed(isDesk(req), day, slot, now)) {
    throw new Refusal(400, isDesk(req) ? 'That time has passed. Choose a later time' : `That time is too soon. Book at least ${NOTICE_MINUTES} minutes ahead`);
  }
}

/** Refuses a day on which the donor may not give blood, with the reason. */
function checkMayGive(donor: Donor, day: Date): void {
  const check = eligibility(dateOfBirthOf(donor), donor.lastDonationAt, day);
  if (!check.eligible) throw new Refusal(422, check.reason);
}

const isClash = (error: unknown): error is Prisma.PrismaClientKnownRequestError =>
  error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
const clashOn = (error: Prisma.PrismaClientKnownRequestError, column: string): boolean => {
  const target = error.meta?.target;
  return Array.isArray(target) ? target.includes(column) : String(target ?? '').includes(column);
};

/**
 * Tries to take a chair in the slot and runs `save` with it. The database
 * refuses a chair that is already taken (see `place` in schema.prisma). When
 * that happens because someone else was a moment faster, look again for the
 * next free chair, until the slot is full.
 */
async function withFreePlace<T>(centreId: string, day: Date, slot: string, save: (place: number) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt <= PLACES_PER_SLOT; attempt++) {
    const place = await freePlace(centreId, day, slot);
    if (place === null) break;
    try {
      return await save(place);
    } catch (error) {
      if (!isClash(error) || !clashOn(error, 'place')) throw error;
    }
  }
  throw new Refusal(409, SLOT_FULL);
}

const bookSchema = z.object({
  centreId: centreField,
  day: dayField('a day'),
  slot: slotField,
  // Only staff say whom the booking is for. A donor always books for themselves.
  donorId: z.string().trim().min(1).max(40).optional(),
});

appointmentsRouter.post('/', canBook, bookLimiter, handle(async (req, res) => {
  const parsed = bookSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose a centre, a day and a time') });
    return;
  }
  const { centreId, slot } = parsed.data;
  const day = parseDay(parsed.data.day);
  const desk = isDesk(req);

  // The donor comes from the signed-in account, never from the form, unless
  // the caller is staff. Nobody can book in another person's name.
  let donor: Donor;
  if (desk) {
    if (!parsed.data.donorId) throw new Refusal(400, 'Choose the donor the visit is for');
    const found = await prisma.donor.findUnique({ where: { id: parsed.data.donorId } });
    if (!found) throw new Refusal(404, 'Donor not found');
    donor = found;
  } else {
    donor = await ownDonor(req);
  }

  await settleVisits();
  checkSlot(req, day, slot);
  checkMayGive(donor, day);
  if (!desk && (await recentlyMissed(donor.id)) >= MAX_MISSED) {
    throw new Refusal(422, `Online booking is paused after ${MAX_MISSED} missed visits. Phone or visit the blood bank and the staff will book for you`);
  }
  const alreadyBooked = async () => {
    const open = await prisma.appointment.findFirst({ where: { donorId: donor.id, status: { in: OPEN_VISIT } } });
    return open
      ? { status: 409, body: { error: `There is already a visit booked (${appointmentNumberOf(open)}). Change or cancel it first`, appointmentId: open.id } }
      : null;
  };
  const existing = await alreadyBooked();
  if (existing) {
    res.status(existing.status).json(existing.body);
    return;
  }

  let created;
  try {
    created = await withFreePlace(centreId, day, slot, (place) =>
      prisma.appointment.create({
        data: { donorId: donor.id, centreId, day, slot, place, openFor: donor.id, bookedById: req.user!.id },
        include: visitInclude,
      }),
    );
  } catch (error) {
    // The same donor booked twice in the same instant (a double click, two
    // open tabs). The database let one through. Tell the other.
    if (isClash(error) && clashOn(error, 'openFor')) {
      const now = await alreadyBooked();
      res.status(409).json(now?.body ?? { error: MOVED_ON });
      return;
    }
    throw error;
  }
  await audit(req, 'BOOK', 'Appointment', created.id, `${centreId} ${parsed.data.day} ${slot}${desk ? `, by staff for donor ${donor.id}` : ''}`);
  res.status(201).json(visitView(created, req.user!));
}));

// -------------------------------------------------------- The day's list

const listSchema = z.object({ centre: centreField, day: dayField('a day').optional() });

appointmentsRouter.get('/', canSeeList, handle(async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose a centre and a day') });
    return;
  }
  await settleVisits();
  const today = bankToday();
  const day = parsed.data.day ? parseDay(parsed.data.day) : today;
  const rows = await prisma.appointment.findMany({
    where: { centreId: parsed.data.centre, day },
    orderBy: [{ slot: 'asc' }, { serial: 'asc' }],
    include: visitInclude,
  });
  const counts = { booked: 0, arrived: 0, donated: 0, deferred: 0, cancelled: 0, missed: 0 };
  for (const row of rows) counts[row.status.toLowerCase() as keyof typeof counts] += 1;
  res.json({
    centre: centreById(parsed.data.centre),
    day: dayString(day),
    today: dayString(today),
    open: slotsOn(day).length > 0,
    counts,
    // Cancelled visits stay out of the working list. Their number is in the counts.
    items: rows.filter((row) => row.status !== 'CANCELLED').map((row) => visitView(row, req.user!)),
  });
}));

// ------------------------------------------------------------- One visit

/** Loads the visit a step is about, or refuses. A donor only ever reaches their own. */
async function findVisible(req: Request) {
  const row = await prisma.appointment.findFirst({ where: { id: req.params.id, ...visibleTo(req) }, include: { donor: true } });
  if (!row) throw new Refusal(404, NOT_FOUND);
  return row;
}

/** Sends back the visit as it now stands. */
async function answer(req: Request, id: string) {
  const row = await prisma.appointment.findUniqueOrThrow({ where: { id }, include: visitInclude });
  return visitView(row, req.user!);
}

appointmentsRouter.get('/:id', canLook, handle(async (req, res) => {
  await settleVisits();
  const row = await findVisible(req);
  res.json(await answer(req, row.id));
}));

const moveSchema = z.object({ centreId: centreField, day: dayField('a day'), slot: slotField });

// Changing the centre, day or time keeps the appointment and its number.
// The old chair is given up and the new one taken in a single step, so the
// donor is never left with two places or with none.
appointmentsRouter.post('/:id/move', canBook, bookLimiter, handle(async (req, res) => {
  const parsed = moveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose a centre, a day and a time') });
    return;
  }
  const { centreId, slot } = parsed.data;
  const day = parseDay(parsed.data.day);
  await settleVisits();
  const visit = await findVisible(req);
  if (visit.status !== 'BOOKED') throw new Refusal(409, MOVED_ON);
  if (visit.centreId === centreId && visit.day.getTime() === day.getTime() && visit.slot === slot) {
    throw new Refusal(400, 'That is the time you already have');
  }
  checkSlot(req, day, slot);
  checkMayGive(visit.donor, day);
  await withFreePlace(centreId, day, slot, async (place) => {
    const changed = await prisma.appointment.updateMany({ where: { id: visit.id, status: 'BOOKED' }, data: { centreId, day, slot, place } });
    if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
  });
  await audit(req, 'MOVE', 'Appointment', visit.id, `to ${centreId} ${parsed.data.day} ${slot}`);
  res.json(await answer(req, visit.id));
}));

const cancelSchema = z.object({ reason: z.string().trim().max(200, 'Keep the reason under 200 characters').nullish() });

appointmentsRouter.post('/:id/cancel', canBook, handle(async (req, res) => {
  const parsed = cancelSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid reason') });
    return;
  }
  const visit = await findVisible(req);
  // Emptying `place` is what gives the chair back to other donors.
  const changed = await prisma.appointment.updateMany({
    where: { id: visit.id, status: 'BOOKED' },
    data: { status: 'CANCELLED', place: null, openFor: null, closedAt: new Date(), closedNote: parsed.data.reason || null },
  });
  if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
  await audit(req, 'CANCEL', 'Appointment', visit.id, isDesk(req) ? 'by staff' : 'by the donor');
  res.json(await answer(req, visit.id));
}));

// ------------------------------------------------------------- At the desk

const arriveSchema = z.object({
  // The donor card that was scanned, when one was. See lib/donorCard.ts.
  code: z.string().trim().max(200).nullish(),
});

appointmentsRouter.post('/:id/arrive', deskOnly, handle(async (req, res) => {
  const parsed = arriveSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid card code' });
    return;
  }
  const visit = await findVisible(req);
  if (visit.day.getTime() !== bankToday().getTime()) {
    throw new Refusal(409, visit.day > bankToday() ? 'This visit is not today. It can be checked in on its own day' : MOVED_ON);
  }

  // "Checked in by card" is only recorded when the scanned card is real,
  // current, and belongs to the donor of this very appointment.
  let via = 'MANUAL';
  if (parsed.data.code) {
    const cardId = readCardCode(parsed.data.code);
    const card = cardId ? await prisma.donorCard.findUnique({ where: { id: cardId } }) : null;
    if (!card || card.replacedAt) throw new Refusal(422, 'That is not a current PCBB donor card');
    if (card.donorId !== visit.donorId) throw new Refusal(422, 'That card belongs to a different donor');
    via = 'CARD';
  }

  const changed = await prisma.appointment.updateMany({
    where: { id: visit.id, status: 'BOOKED' },
    data: { status: 'ARRIVED', arrivedAt: new Date(), checkedInById: req.user!.id, checkedInWith: via },
  });
  if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
  await audit(req, 'CHECK_IN', 'Appointment', visit.id, via === 'CARD' ? 'donor card scanned' : 'looked up by staff');
  res.json(await answer(req, visit.id));
}));

// A check-in on the wrong line of the list can be taken back.
appointmentsRouter.post('/:id/undo-arrive', deskOnly, handle(async (req, res) => {
  const visit = await findVisible(req);
  const changed = await prisma.appointment.updateMany({
    where: { id: visit.id, status: 'ARRIVED', day: bankToday() },
    data: { status: 'BOOKED', arrivedAt: null, checkedInById: null, checkedInWith: null },
  });
  if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
  await audit(req, 'CHECK_IN_UNDONE', 'Appointment', visit.id);
  res.json(await answer(req, visit.id));
}));

// The donor came, but did not give blood today. Why is not written down:
// the reason is often about the person's health, and the appointment list
// is no place for that. The donor can book again straight away.
appointmentsRouter.post('/:id/defer', deskOnly, handle(async (req, res) => {
  const visit = await findVisible(req);
  const changed = await prisma.appointment.updateMany({
    where: { id: visit.id, status: 'ARRIVED' },
    data: { status: 'DEFERRED', openFor: null, closedAt: new Date() },
  });
  if (changed.count !== 1) throw new Refusal(409, MOVED_ON);
  await audit(req, 'DEFER', 'Appointment', visit.id);
  res.json(await answer(req, visit.id));
}));
