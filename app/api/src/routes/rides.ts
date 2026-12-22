// Free rides for donors, to a donation centre and back home.
//
// A donor books for themselves. Blood bank staff can book for a donor who is
// standing at the counter (many donors have no online account). The ride
// companies are simulated: see lib/ridePartner.ts.
//
// Who may do what:
//   DONOR                     their own rides: see, book, cancel
//   BANK_STAFF, SUPER_ADMIN   every ride: see, book for a donor, cancel
//   AUDITOR                   every ride: see, without the donor's address
//   everyone else             nothing
import { Router, type Request } from 'express';
import type { Donor, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { audit } from '../lib/audit.js';
import { centreById } from '../lib/centres.js';
import { firstProblem, handle, limiter, Refusal } from '../lib/http.js';
import { book, partnerById, quote } from '../lib/ridePartner.js';
import {
  dateOfBirthOf, OPEN_RIDE_STATUSES, partnersView, registeredAddressOf, RIDE_MAX_DAYS_AHEAD, rideDetail, rideInclude, rideNumberOf,
  rideOptions, rideSummary, sealAddress, syncOpenRides, syncRide,
} from '../lib/rides.js';
import { bankToday } from '../lib/dates.js';
import { eligibility } from '../lib/rules.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const ridesRouter = Router();
ridesRouter.use(requireAuth);

const canSee = requireRole('DONOR', 'BANK_STAFF', 'SUPER_ADMIN', 'AUDITOR');
const canBook = requireRole('DONOR', 'BANK_STAFF', 'SUPER_ADMIN');
const staffOnly = requireRole('BANK_STAFF', 'SUPER_ADMIN', 'AUDITOR');

// Booking is cheap to ask for and costs the blood bank money each time.
const bookingLimiter = limiter(20, 15, 'Too many ride bookings from here. Try again in a few minutes');

const DAY_MS = 24 * 3600 * 1000;

/**
 * Finds the donor a request is about. A donor always means themselves,
 * whatever the request says: the id they send is ignored. Staff name the
 * donor they are booking for.
 */
async function donorFor(req: Request, donorId: string | undefined): Promise<Donor> {
  if (req.user!.role === 'DONOR') {
    const own = await prisma.donor.findUnique({ where: { userId: req.user!.id } });
    if (!own) throw new Refusal(404, 'This account has no donor record yet');
    return own;
  }
  if (!donorId) throw new Refusal(400, 'Say which donor the ride is for');
  const donor = await prisma.donor.findUnique({ where: { id: donorId } });
  if (!donor) throw new Refusal(404, 'Donor not found');
  return donor;
}

/** Limits a query to the rides this person may see: a donor's own, or all of them. */
async function visibleTo(req: Request): Promise<Prisma.RideWhereInput> {
  if (req.user!.role !== 'DONOR') return {};
  const own = await prisma.donor.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
  // No donor record means no rides. An id that matches nothing says so.
  return { donorId: own?.id ?? 'none' };
}

// --------------------------------------------------------- Before booking

const idField = z.string().trim().min(1).max(40);

// What the booking screen needs to draw itself: which rides this donor may
// book right now, between which places, and with which partners.
ridesRouter.get('/options', canBook, handle(async (req, res) => {
  const donorId = idField.optional().safeParse(req.query.donorId);
  const donor = await donorFor(req, donorId.success ? donorId.data : undefined);
  const options = await rideOptions(donor);
  if (req.user!.role !== 'DONOR') await audit(req, 'RIDE_OPTIONS', 'Donor', donor.id);
  res.json({
    donor: { id: donor.id, fullName: donor.fullName, city: donor.city, registeredAddress: registeredAddressOf(donor) },
    ...options,
    partners: partnersView(),
    rules: { maxDaysAhead: RIDE_MAX_DAYS_AHEAD },
  });
}));

const addressField = z
  .string({ message: 'Enter the address' })
  .trim()
  .min(8, 'Enter the full address: house, street and area')
  .max(200, 'Keep the address under 200 characters');

const tripFields = {
  donorId: idField.optional(),
  centreId: z.string({ message: 'Choose a donation centre' }).trim().min(1, 'Choose a donation centre').max(10),
  // Left out means "my registered address".
  address: addressField.nullish(),
};

const quoteSchema = z.object(tripFields);

/** The centre and the donor's end of a trip, checked. Shared by "what would it cost" and "book it". */
function tripFor(donor: Donor, input: { centreId: string; address?: string | null }) {
  const centre = centreById(input.centreId);
  // Rides stay inside one city.
  if (!centre || centre.city !== donor.city) throw new Refusal(422, `Choose a donation centre in ${donor.city}`);
  return { centre, address: input.address || registeredAddressOf(donor) };
}

// "What would this trip cost, and how long would it take?" Asks every partner.
ridesRouter.post('/quote', canBook, handle(async (req, res) => {
  const parsed = quoteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid trip details') });
    return;
  }
  const donor = await donorFor(req, parsed.data.donorId);
  const { centre, address } = tripFor(donor, parsed.data);
  res.json({ options: quote(address, centre.id) });
}));

// ------------------------------------------------------------------ Booking

const bookSchema = z.object({
  ...tripFields,
  direction: z.enum(['TO_CENTRE', 'HOME'], { message: 'Choose where the ride goes' }),
  partner: z.string({ message: 'Choose a ride' }).trim().min(1, 'Choose a ride').max(20),
  // Left out means "as soon as possible".
  pickupAt: z.string().datetime({ offset: true, message: 'Enter the pickup date and time' }).nullish(),
  // Must be ticked. Without it nothing about the donor may go to the partner.
  shareConsent: z.literal(true, {
    errorMap: () => ({ message: 'Tick the box to share the trip details with the ride partner. A ride cannot be booked without them' }),
  }),
});

ridesRouter.post('/', canBook, bookingLimiter, handle(async (req, res) => {
  const parsed = bookSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Invalid ride details') });
    return;
  }
  const { direction, pickupAt: wanted } = parsed.data;
  const donor = await donorFor(req, parsed.data.donorId);
  const { centre, address } = tripFor(donor, parsed.data);
  const partner = partnerById(parsed.data.partner);
  if (!partner) throw new Refusal(400, 'Choose a ride from the list');

  const now = new Date();
  const pickupAt = wanted ? new Date(wanted) : now;
  // A minute of slack, for a clock that runs a little ahead.
  if (pickupAt.getTime() < now.getTime() - 60 * 1000) throw new Refusal(422, 'The pickup time has already passed');
  if (pickupAt.getTime() > now.getTime() + RIDE_MAX_DAYS_AHEAD * DAY_MS) {
    throw new Refusal(422, `A ride can be booked up to ${RIDE_MAX_DAYS_AHEAD} days ahead`);
  }

  const options = await rideOptions(donor, now);
  const allowance = direction === 'TO_CENTRE' ? options.toCentre : options.home;
  if (!allowance.allowed) throw new Refusal(409, allowance.reason!);
  if (direction === 'TO_CENTRE') {
    // The ride is for giving blood, so the donor must be allowed to give on that day.
    const check = eligibility(dateOfBirthOf(donor), donor.lastDonationAt, bankToday(pickupAt));
    if (!check.eligible) throw new Refusal(422, `No donation is possible on that day. ${check.reason}`);
  } else if (wanted && pickupAt.getTime() > now.getTime() + DAY_MS) {
    throw new Refusal(422, 'A ride home is for today. Choose a time within the next day');
  }

  const offer = quote(address, centre.id).find((option) => option.partner === partner.id)!;
  const ride = await prisma.$transaction(async (tx) => {
    // Checked again inside the transaction, with the donor's row locked, so
    // that two bookings sent at the same moment cannot both get through.
    await tx.$queryRaw`SELECT id FROM "Donor" WHERE id = ${donor.id} FOR UPDATE`;
    const open = await tx.ride.count({ where: { donorId: donor.id, status: { in: OPEN_RIDE_STATUSES } } });
    if (open > 0) throw new Refusal(409, 'A ride for this donor is already under way. One ride at a time');
    const created = await tx.ride.create({
      data: {
        donorId: donor.id,
        bookedById: req.user!.id,
        direction,
        centreId: centre.id,
        addressEnc: sealAddress(address),
        partner: partner.id,
        // "Book it": the partner's own number for this booking.
        partnerRef: book(partner),
        pickupAt,
        distanceKm: offer.distanceKm,
        fareRupees: offer.fareRupees,
        consentAt: now,
        createdAt: now,
      },
    });
    await tx.rideEvent.create({ data: { rideId: created.id, status: 'BOOKED', at: now } });
    return created;
  });
  // The log says that a ride was booked and with whom. It never holds the address.
  await audit(req, 'RIDE_BOOKED', 'Ride', ride.id, `${rideNumberOf(ride)} ${direction} ${partner.id} for donor ${donor.id}`);
  const full = await prisma.ride.findUniqueOrThrow({ where: { id: ride.id }, include: rideInclude });
  res.status(201).json(rideDetail(full, req.user!));
}));

// -------------------------------------------------------------------- Lists

const listSchema = z.object({
  view: z.enum(['open', 'done', 'all']).default('all'),
  donorId: idField.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

ridesRouter.get('/', canSee, handle(async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid list options' });
    return;
  }
  const { view, donorId, page, pageSize } = parsed.data;
  const scope = await visibleTo(req);
  // Staff may narrow the list to one donor. For a donor the scope already does.
  const mine: Prisma.RideWhereInput = { ...(donorId ? { donorId } : {}), ...scope };
  await syncOpenRides(mine);
  const where: Prisma.RideWhereInput = {
    ...mine,
    ...(view === 'open' ? { status: { in: OPEN_RIDE_STATUSES } } : view === 'done' ? { status: { notIn: OPEN_RIDE_STATUSES } } : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.ride.count({ where }),
    prisma.ride.findMany({
      where,
      // Rides under way first (soonest pickup on top), then the newest of the rest.
      orderBy: view === 'open' ? [{ pickupAt: 'asc' }, { serial: 'asc' }] : [{ createdAt: 'desc' }, { serial: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { donor: { select: { id: true, fullName: true } }, offer: { select: { appealId: true } } },
    }),
  ]);
  res.json({ total, page, pageSize, items: rows.map((row) => rideSummary(row, req.user!)) });
}));

// The numbers on the staff screen: what is on the road, and what the rides cost.
ridesRouter.get('/summary', staffOnly, handle(async (_req, res) => {
  await syncOpenRides();
  const today = bankToday();
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const [open, completed, spent] = await Promise.all([
    prisma.ride.count({ where: { status: { in: OPEN_RIDE_STATUSES } } }),
    prisma.ride.count({ where: { status: 'COMPLETED', completedAt: { gte: monthStart } } }),
    prisma.ride.aggregate({ where: { status: 'COMPLETED', completedAt: { gte: monthStart } }, _sum: { fareRupees: true } }),
  ]);
  res.json({ open, completedThisMonth: completed, spentThisMonthRupees: spent._sum.fareRupees ?? 0 });
}));

// ----------------------------------------------------------------- One ride

/** Loads a ride this person may see, brought up to date. Anything else is "not found". */
async function loadRide(req: Request) {
  const scope = await visibleTo(req);
  const where = { id: req.params.id, ...scope };
  const found = await prisma.ride.findFirst({ where });
  // A donor asking for someone else's ride gets the same answer as for a
  // ride that does not exist, so ride ids cannot be probed.
  if (!found) throw new Refusal(404, 'Ride not found');
  await syncRide(found);
  return prisma.ride.findFirstOrThrow({ where, include: rideInclude });
}

ridesRouter.get('/:id', canSee, handle(async (req, res) => {
  const ride = await loadRide(req);
  // Staff see the donor's address here, so their look is logged.
  if (req.user!.role !== 'DONOR') await audit(req, 'VIEW', 'Ride', ride.id);
  res.set('Cache-Control', 'no-store'); // the answer changes as the ride moves
  res.json(rideDetail(ride, req.user!));
}));

ridesRouter.post('/:id/cancel', canBook, handle(async (req, res) => {
  const ride = await loadRide(req);
  const now = new Date();
  // Only a ride that has not set off can be called off. The check and the
  // change are one step, so a ride that starts at this very moment wins.
  const changed = await prisma.ride.updateMany({
    where: { id: ride.id, status: { in: ['BOOKED', 'DRIVER_ASSIGNED', 'ARRIVED'] } },
    data: { status: 'CANCELLED', cancelledAt: now },
  });
  if (changed.count === 0) {
    throw new Refusal(409, ride.status === 'CANCELLED' ? 'This ride was already cancelled' : 'This ride has set off and can no longer be cancelled');
  }
  await prisma.rideEvent.createMany({ data: [{ rideId: ride.id, status: 'CANCELLED', at: now }], skipDuplicates: true });
  await audit(req, 'RIDE_CANCELLED', 'Ride', ride.id, rideNumberOf(ride));
  const full = await prisma.ride.findUniqueOrThrow({ where: { id: ride.id }, include: rideInclude });
  res.json(rideDetail(full, req.user!));
}));
