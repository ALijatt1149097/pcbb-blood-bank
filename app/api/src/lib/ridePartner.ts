// The ride companies, SIMULATED.
//
// PCBB does not drive anyone. A real blood bank would ask a ride-hailing
// company for a ride through that company's programming interface (API):
// "what would this trip cost?", "book it", "where is the driver now?",
// "cancel it". This file answers those four questions the way such a company
// would, without any company behind it. No ride is booked, no driver exists
// and no money moves. PCBB has no agreement with the companies named below.
//
// Everything a partner "knows" about a booking is worked out from the
// booking number and the clock, so nothing has to be stored here and the
// same question always gets the same answer:
//
//   - the distance comes from the address and the centre,
//   - the driver, vehicle and number plate come from the booking number,
//   - the stage the ride has reached comes from how much time has passed.
//
// Time is sped up so that a whole trip can be watched in about two minutes
// (see the seconds below). The route code never looks inside this file: it
// calls quote, book, track and nothing else. Swapping in a real company
// means writing those functions again with real calls. Nothing else changes.
import { createHash, randomBytes } from 'node:crypto';
import type { RideStatus } from '@prisma/client';

export interface RidePartner {
  id: string;
  /** The company this simulation stands in for. */
  name: string;
  vehicle: 'BIKE' | 'CAR';
  vehicleLabel: string;
  /** How many people fit besides the driver. */
  seats: number;
  baseRupees: number;
  perKmRupees: number;
  /** Rough minutes per kilometre in city traffic, for the time shown to the donor. */
  minutesPerKm: number;
}

// The names live here and nowhere else. Change them here to show other names.
export const RIDE_PARTNERS: readonly RidePartner[] = [
  { id: 'BYKEA', name: 'Bykea', vehicle: 'BIKE', vehicleLabel: 'Motorbike', seats: 1, baseRupees: 70, perKmRupees: 22, minutesPerKm: 2.5 },
  { id: 'INDRIVE', name: 'inDrive', vehicle: 'CAR', vehicleLabel: 'Car', seats: 3, baseRupees: 160, perKmRupees: 48, minutesPerKm: 3.2 },
];

export const partnerById = (id: string): RidePartner | undefined => RIDE_PARTNERS.find((partner) => partner.id === id);

/** What PCBB hands to the partner for one trip, and nothing more. */
export const SHARED_WITH_PARTNER = ['First name', 'Mobile number', 'Pickup or drop-off address'] as const;

// ------------------------------------------------------------- Made-up facts

/** A steady stream of numbers that depends only on the text given. */
function numbersFrom(text: string): (max: number) => number {
  const bytes = createHash('sha256').update(text).digest();
  let at = 0;
  return (max) => {
    const value = bytes.readUInt16BE(at % 30);
    at += 2;
    return value % max;
  };
}

/**
 * The length of the trip in kilometres, from 2.0 to 16.0. A real partner
 * would measure the road between two points on a map. Here the same address
 * and centre always give the same made-up distance.
 */
export function distanceKm(address: string, centreId: string): number {
  const tidy = address.toLowerCase().replace(/[^a-z0-9]/g, '');
  return 2 + numbersFrom(`${tidy}|${centreId}`)(141) / 10;
}

export interface Quote {
  partner: string;
  distanceKm: number;
  fareRupees: number;
  /** Rough length of the trip in minutes. */
  minutes: number;
}

/** "What would this trip cost?" One answer per partner, cheapest first. */
export function quote(address: string, centreId: string): Quote[] {
  return quoteForKm(distanceKm(address, centreId));
}

/** Prices for a trip of a known length: used when both ends are points on a map. */
export function quoteForKm(km: number): Quote[] {
  return RIDE_PARTNERS.map((partner) => ({
    partner: partner.id,
    distanceKm: km,
    // Rounded to the nearest 10 rupees, as fares are.
    fareRupees: Math.round((partner.baseRupees + partner.perKmRupees * km) / 10) * 10,
    minutes: Math.max(5, Math.round(km * partner.minutesPerKm)),
  })).sort((a, b) => a.fareRupees - b.fareRupees);
}

/** "Book it." Returns the partner's own number for the booking. */
export function book(partner: RidePartner): string {
  return `${partner.id.slice(0, 3)}-${randomBytes(5).toString('hex').toUpperCase()}`;
}

const FIRST_NAMES = ['Imran', 'Kashif', 'Naveed', 'Shahid', 'Waqas', 'Rizwan', 'Asif', 'Tariq', 'Junaid', 'Saleem', 'Farhan', 'Yasir'];
const LAST_NAMES = ['Ahmed', 'Hussain', 'Iqbal', 'Raza', 'Mehmood', 'Aslam', 'Javed', 'Latif', 'Shah', 'Akram'];
const BIKES = ['Honda CD 70', 'Honda CG 125', 'Yamaha YBR 125', 'Suzuki GD 110'];
const CARS = ['Suzuki Alto', 'Suzuki Cultus', 'Toyota Vitz', 'Honda City', 'Suzuki WagonR'];
const COLOURS = ['red', 'black', 'white', 'silver', 'blue', 'grey'];
const PLATE_LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ';

export interface Driver {
  name: string;
  vehicle: string;
  plate: string;
}

function driverFor(partner: RidePartner, partnerRef: string): Driver {
  const next = numbersFrom(`driver|${partnerRef}`);
  const pick = <T>(list: readonly T[]): T => list[next(list.length)]!;
  const letters = Array.from({ length: 3 }, () => PLATE_LETTERS[next(PLATE_LETTERS.length)]).join('');
  return {
    name: `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`,
    vehicle: `${pick(partner.vehicle === 'BIKE' ? BIKES : CARS)}, ${pick(COLOURS)}`,
    plate: `${letters}-${String(1000 + next(9000))}`,
  };
}

// ------------------------------------------------------------------ Tracking
//
// How long each stage lasts, in seconds. These are far shorter than on a
// real road, on purpose: the demo plays a whole ride in about two minutes.
const FIND_DRIVER_SECONDS = 10;
const BOARDING_SECONDS = 8;
/** 15 to 30 seconds, depending on the booking. */
const toPickupSeconds = (partnerRef: string): number => 15 + numbersFrom(`approach|${partnerRef}`)(16);
/** 33 to 89 seconds, longer for longer trips. */
const tripSeconds = (km: number): number => 25 + Math.round(km * 4);

export interface Booking {
  partner: string;
  partnerRef: string;
  /** When PCBB made the booking. */
  bookedAt: Date;
  /** When the donor wants to be picked up. Equal to bookedAt for "as soon as possible". */
  pickupAt: Date;
  distanceKm: number;
}

export interface Tracking {
  status: Exclude<RideStatus, 'CANCELLED'>;
  /** Every stage reached so far, oldest first, with the time it was reached. */
  steps: { status: Exclude<RideStatus, 'CANCELLED'>; at: Date }[];
  /** Null until a driver has been found. */
  driver: Driver | null;
}

/**
 * "Where is the ride now?" For a ride booked ahead, the partner starts
 * looking for a driver shortly before the pickup time, so that the driver
 * reaches the pickup point at that time. For a ride wanted now, it starts
 * looking at once.
 */
export function track(booking: Booking, now: Date = new Date()): Tracking {
  const partner = partnerById(booking.partner);
  if (!partner) throw new Error(`Unknown ride partner ${booking.partner}`);
  const approach = toPickupSeconds(booking.partnerRef);
  const searchFrom = Math.max(booking.bookedAt.getTime(), booking.pickupAt.getTime() - (FIND_DRIVER_SECONDS + approach) * 1000);
  const after = (seconds: number): Date => new Date(searchFrom + seconds * 1000);

  const plan: Tracking['steps'] = [
    { status: 'BOOKED', at: booking.bookedAt },
    { status: 'DRIVER_ASSIGNED', at: after(FIND_DRIVER_SECONDS) },
    { status: 'ARRIVED', at: after(FIND_DRIVER_SECONDS + approach) },
    { status: 'ON_TRIP', at: after(FIND_DRIVER_SECONDS + approach + BOARDING_SECONDS) },
    { status: 'COMPLETED', at: after(FIND_DRIVER_SECONDS + approach + BOARDING_SECONDS + tripSeconds(booking.distanceKm)) },
  ];
  const steps = plan.filter((step) => step.at.getTime() <= now.getTime());
  // A booking always exists from the moment it was made, whatever the clock says.
  if (steps.length === 0) steps.push(plan[0]!);
  const status = steps[steps.length - 1]!.status;
  return { status, steps, driver: status === 'BOOKED' ? null : driverFor(partner, booking.partnerRef) };
}

/** How long a whole simulated ride takes from the search for a driver to the drop-off, in seconds. */
export function simulatedSeconds(booking: Pick<Booking, 'partnerRef' | 'distanceKm'>): number {
  return FIND_DRIVER_SECONDS + toPickupSeconds(booking.partnerRef) + BOARDING_SECONDS + tripSeconds(booking.distanceKm);
}

/**
 * How far along the ride is, for drawing the driver on a map.
 *   leg       'TO_PICKUP' while the driver comes to the donor, 'TRIP' while
 *             the donor is on board, null before a driver is found.
 *   fraction  0 at the start of that leg, 1 at its end.
 */
export function progress(booking: Booking, now: Date = new Date()): { status: Tracking['status']; leg: 'TO_PICKUP' | 'TRIP' | null; fraction: number } {
  const approach = toPickupSeconds(booking.partnerRef);
  const searchFrom = Math.max(booking.bookedAt.getTime(), booking.pickupAt.getTime() - (FIND_DRIVER_SECONDS + approach) * 1000);
  const seconds = (now.getTime() - searchFrom) / 1000;
  const { status } = track(booking, now);
  const within = (from: number, length: number): number => Math.min(1, Math.max(0, (seconds - from) / length));
  switch (status) {
    case 'BOOKED':
      return { status, leg: null, fraction: 0 };
    case 'DRIVER_ASSIGNED':
      return { status, leg: 'TO_PICKUP', fraction: within(FIND_DRIVER_SECONDS, approach) };
    case 'ARRIVED':
      return { status, leg: 'TO_PICKUP', fraction: 1 };
    case 'ON_TRIP':
      return { status, leg: 'TRIP', fraction: within(FIND_DRIVER_SECONDS + approach + BOARDING_SECONDS, tripSeconds(booking.distanceKm)) };
    case 'COMPLETED':
      return { status, leg: 'TRIP', fraction: 1 };
  }
}
