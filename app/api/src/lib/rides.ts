// Free rides for donors: the rules, how a ride is described to the web app,
// and how PCBB keeps up with the ride company.
//
// The ride companies are simulated (see ridePartner.ts).
import type { Donor, Prisma, Ride, RideEvent, RideStatus, Role } from '@prisma/client';
import { centreById, centresIn, type Centre } from './centres.js';
import { bankToday } from './dates.js';
import { decrypt, encrypt } from './pii.js';
import { prisma } from './prisma.js';
import { partnerById, RIDE_PARTNERS, SHARED_WITH_PARTNER, simulatedSeconds, track } from './ridePartner.js';
import { eligibility, MIN_DAYS_BETWEEN_DONATIONS, nextEligibleDate } from './rules.js';

// ---------------------------------------------------------------- The rules

/** How far ahead a ride can be booked. */
export const RIDE_MAX_DAYS_AHEAD = 14;
/**
 * The rides are for giving blood. Someone who has taken this many rides to a
 * centre without a donation being recorded afterwards is asked to speak to
 * the blood bank before another one is booked.
 */
export const RIDES_WITHOUT_DONATING = 2;
/** A ride home can be booked for this long after arriving at the centre. */
export const RIDE_HOME_HOURS = 12;

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;
const ADDRESS_LABEL = 'ride.address';

/** Rides that are still on their way. The rest are over, one way or another. */
export const OPEN_RIDE_STATUSES: RideStatus[] = ['BOOKED', 'DRIVER_ASSIGNED', 'ARRIVED', 'ON_TRIP'];
/** A ride can be called off until the donor is on the way. */
const CANCELLABLE: RideStatus[] = ['BOOKED', 'DRIVER_ASSIGNED', 'ARRIVED'];

export const sealAddress = (address: string): string => encrypt(address, ADDRESS_LABEL);
const openAddress = (stored: string): string => decrypt(stored, ADDRESS_LABEL);

/** The ride number shown to people, for example RIDE-2026-000012. */
export const rideNumberOf = (ride: { serial: number; createdAt: Date }): string =>
  `RIDE-${ride.createdAt.getUTCFullYear()}-${String(ride.serial).padStart(6, '0')}`;

export const registeredAddressOf = (donor: Donor): string => decrypt(donor.addressEnc, 'donor.address');
export const dateOfBirthOf = (donor: Donor): string => decrypt(donor.dateOfBirthEnc, 'donor.dateOfBirth');
export const phoneOf = (donor: Donor): string => decrypt(donor.phoneEnc, 'donor.phone');

// ------------------------------------------------ May this donor book a ride?

export interface Allowance {
  allowed: boolean;
  /** Why not, in words for the donor. Null when allowed. */
  reason: string | null;
}
const yes: Allowance = { allowed: true, reason: null };
const no = (reason: string): Allowance => ({ allowed: false, reason });

export interface RideOptions {
  centres: Centre[];
  toCentre: Allowance;
  home: Allowance;
  /** The centre a ride home would leave from, when one is allowed. */
  homeCentreId: string | null;
  /** The first day a ride to a centre can be for. Later than today when the donor must still wait. */
  earliestDay: string;
  openRide: { id: string; number: string } | null;
}

/** 16 Mar 2027: a day the way a person writes it, for the messages people read. */
function dayInWords(day: Date): string {
  return day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Works out which rides a donor may book right now. The same function
 * decides what the booking screen offers and what the API accepts, so the
 * two can never disagree.
 */
export async function rideOptions(donor: Donor, now: Date = new Date()): Promise<RideOptions> {
  // A ride that finished while nobody had its page open is brought up to
  // date first. Otherwise it would still count as "under way" here.
  await syncOpenRides({ donorId: donor.id }, now);
  const centres = centresIn(donor.city);
  const today = bankToday(now);
  const since = new Date(now.getTime() - RIDE_HOME_HOURS * HOUR_MS);
  // Rides up to and including the day of the last donation are settled by it.
  const settledUntil = donor.lastDonationAt ? donor.lastDonationAt.getTime() + DAY_MS : 0;
  const windowStart = new Date(Math.max(settledUntil, now.getTime() - MIN_DAYS_BETWEEN_DONATIONS * DAY_MS));

  const [open, arrived, homeTaken, withoutDonating] = await Promise.all([
    prisma.ride.findFirst({ where: { donorId: donor.id, status: { in: OPEN_RIDE_STATUSES } }, orderBy: { createdAt: 'desc' } }),
    prisma.ride.findFirst({
      where: { donorId: donor.id, offerId: null, direction: 'TO_CENTRE', status: 'COMPLETED', completedAt: { gte: since } },
      orderBy: { completedAt: 'desc' },
    }),
    prisma.ride.count({ where: { donorId: donor.id, offerId: null, direction: 'HOME', status: { not: 'CANCELLED' }, createdAt: { gte: since } } }),
    // Rides to a hospital for a public appeal (offerId set) follow their own rules in live.ts.
    prisma.ride.count({ where: { donorId: donor.id, offerId: null, direction: 'TO_CENTRE', status: 'COMPLETED', completedAt: { gt: windowStart } } }),
  ]);

  const openRide = open ? { id: open.id, number: rideNumberOf(open) } : null;
  const nextDay = nextEligibleDate(donor.lastDonationAt);
  const earliest = nextDay && nextDay > today ? nextDay : today;
  const lastBookable = new Date(today.getTime() + RIDE_MAX_DAYS_AHEAD * DAY_MS);
  const donatedToday = donor.lastDonationAt?.getTime() === today.getTime();

  let toCentre = yes;
  let home = yes;
  if (centres.length === 0) {
    toCentre = home = no(`There is no PCBB donation centre in ${donor.city} yet, so rides are not offered there`);
  } else if (openRide) {
    toCentre = home = no(`Ride ${openRide.number} is still under way. One ride at a time`);
  } else {
    const age = eligibility(dateOfBirthOf(donor), null, earliest);
    if (!age.eligible) toCentre = no(age.reason);
    else if (earliest > lastBookable) {
      toCentre = no(`You can donate again from ${dayInWords(earliest)}. A ride can be booked up to ${RIDE_MAX_DAYS_AHEAD} days ahead`);
    } else if (withoutDonating >= RIDES_WITHOUT_DONATING) {
      toCentre = no('You have taken rides to a centre without a donation being recorded. Please speak to the blood bank before booking another');
    }

    if (homeTaken > 0) home = no('Your ride home for this visit is already booked');
    else if (!arrived && !donatedToday) home = no('A ride home can be booked once you have reached the centre or donated today');
  }

  return {
    centres,
    toCentre,
    home,
    homeCentreId: home.allowed ? (arrived?.centreId ?? centres[0]?.id ?? null) : null,
    earliestDay: earliest.toISOString().slice(0, 10),
    openRide,
  };
}

// ------------------------------------------------------------ What goes out

const isBank = (role: Role): boolean => role === 'SUPER_ADMIN' || role === 'BANK_STAFF';

type RideRow = Ride & { donor: { id: string; fullName: string }; offer?: { appealId: string } | null };

const partnerView = (id: string) => {
  const partner = partnerById(id);
  return { id, name: partner?.name ?? id, vehicle: partner?.vehicle ?? 'CAR', vehicleLabel: partner?.vehicleLabel ?? 'Car' };
};

const centreView = (id: string) => {
  const centre = centreById(id);
  return { id, name: centre?.name ?? 'PCBB donation centre', address: centre?.address ?? '' };
};

/** One line of a list of rides. Staff also see whose ride it is. */
export function rideSummary(row: RideRow, viewer: { role: Role }) {
  return {
    id: row.id,
    number: rideNumberOf(row),
    direction: row.direction,
    // A ride for a public appeal runs to the hospital named in the appeal.
    centre: row.placeName ? { id: row.centreId, name: row.placeName, address: row.placeAddress ?? '' } : centreView(row.centreId),
    /** Set when the ride belongs to a public appeal: the appeal's page has the live map. */
    appealId: row.offer?.appealId ?? null,
    partner: partnerView(row.partner),
    pickupAt: row.pickupAt,
    status: row.status,
    fareRupees: row.fareRupees,
    distanceKm: row.distanceKm,
    completedAt: row.completedAt,
    donor: viewer.role === 'DONOR' ? null : row.donor,
    createdAt: row.createdAt,
  };
}

type RideForDetail = RideRow & { events: RideEvent[]; bookedBy: { fullName: string; role: Role } | null };

/**
 * One ride in full. The donor's address is shown to the donor and to the
 * blood bank staff who may see donor addresses anyway. An auditor sees that
 * a ride happened and what it cost, not where the donor lives.
 */
export function rideDetail(row: RideForDetail, viewer: { role: Role }) {
  const partner = partnerById(row.partner);
  const mayCancel = viewer.role === 'DONOR' || isBank(viewer.role);
  return {
    ...rideSummary(row, viewer),
    address: viewer.role === 'DONOR' || isBank(viewer.role) ? openAddress(row.addressEnc) : null,
    minutes: Math.max(5, Math.round(row.distanceKm * (partner?.minutesPerKm ?? 3))),
    driver: row.driverName ? { name: row.driverName, vehicle: row.vehicle, plate: row.plate } : null,
    events: row.events.map((event) => ({ status: event.status, at: event.at })),
    bookedByStaff: row.bookedBy ? row.bookedBy.role !== 'DONOR' : false,
    cancelledAt: row.cancelledAt,
    sharedWithPartner: SHARED_WITH_PARTNER,
    /** How long the simulated ride takes to play from start to finish. */
    simulatedSeconds: simulatedSeconds(row),
    can: { cancel: mayCancel && CANCELLABLE.includes(row.status) },
  };
}

export const rideInclude = {
  donor: { select: { id: true, fullName: true } },
  offer: { select: { appealId: true } },
  events: { orderBy: { at: 'asc' } },
  bookedBy: { select: { fullName: true, role: true } },
} satisfies Prisma.RideInclude;

export const partnersView = () => RIDE_PARTNERS.map(({ id, name, vehicle, vehicleLabel, seats }) => ({ id, name, vehicle, vehicleLabel, seats }));

// ------------------------------------------------ Keeping up with the partner

/**
 * Asks the ride company where a ride is, and writes down anything new: the
 * stages it has passed, the driver, and the time it finished.
 *
 * It is called whenever someone looks at a ride. A real ride company can
 * also push such news to PCBB as it happens (a "webhook"). Asking when
 * someone looks is the simpler half of that, and it needs no door into PCBB
 * from outside.
 *
 * Safe to run twice at once: the status only moves on from the status this
 * call saw, and each stage can be written once (see RideEvent).
 */
export async function syncRide(ride: Ride, now: Date = new Date()): Promise<void> {
  if (!OPEN_RIDE_STATUSES.includes(ride.status)) return;
  const news = track({ partner: ride.partner, partnerRef: ride.partnerRef, bookedAt: ride.createdAt, pickupAt: ride.pickupAt, distanceKm: ride.distanceKm }, now);
  if (news.status === ride.status) return;
  const finished = news.steps.find((step) => step.status === 'COMPLETED');
  await prisma.$transaction(async (tx) => {
    const moved = await tx.ride.updateMany({
      where: { id: ride.id, status: ride.status },
      data: {
        status: news.status,
        driverName: news.driver?.name ?? null,
        vehicle: news.driver?.vehicle ?? null,
        plate: news.driver?.plate ?? null,
        completedAt: finished?.at ?? null,
      },
    });
    // Someone else got here first (another screen asking, or a cancellation).
    if (moved.count === 0) return;
    await tx.rideEvent.createMany({
      data: news.steps.map((step) => ({ rideId: ride.id, status: step.status, at: step.at })),
      skipDuplicates: true,
    });
  });
}

/** Brings every ride that is under way up to date, before a list or a count is made. */
export async function syncOpenRides(where: Prisma.RideWhereInput = {}, now: Date = new Date()): Promise<void> {
  const open = await prisma.ride.findMany({ where: { ...where, status: { in: OPEN_RIDE_STATUSES }, pickupAt: { lte: new Date(now.getTime() + HOUR_MS) } } });
  for (const ride of open) await syncRide(ride, now);
}
