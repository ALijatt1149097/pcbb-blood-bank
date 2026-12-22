// The live map of a public appeal: who is where right now, so that the
// donor and the person who asked for blood can find each other, and so that
// a ride can be sent to where the donor is standing.
//
// A position says where a person is. That is among the most private things
// PCBB holds, so the rules here are strict (see docs/software-engineering/LIVE-MAP.md):
//
//   - nothing is kept unless the person agreed on their own device;
//   - only the LATEST position is kept, never a trail;
//   - it is encrypted in the database;
//   - only the people in the same appeal can see it, and only while the
//     appeal is open and the donor's offer stands;
//   - it is deleted when the person stops sharing, when they are no longer
//     part of the appeal, or after half an hour of silence.
import { createHash } from 'node:crypto';
import type { Appeal, AppealOffer, LivePosition, Ride } from '@prisma/client';
import { stateOf } from './appeals.js';
import { centresIn } from './centres.js';
import { cityPoint, distanceKm, type Point } from './geo.js';
import { decrypt, encrypt } from './pii.js';
import { prisma } from './prisma.js';
import { progress } from './ridePartner.js';

// ---------------------------------------------------------------- The rules

/** A position older than this is drawn faded, as "last seen". */
export const LIVE_STALE_SECONDS = 120;
/** A position older than this is deleted. */
export const LIVE_FORGET_MINUTES = 30;
/** A ride is only sent to a position at most this old. */
export const RIDE_POSITION_MAX_MINUTES = 5;
/** Rides are for trips inside a city. */
export const RIDE_MAX_KM = 40;
/** How many rides can be sent for one offer to donate (a second one covers a cancelled first). */
export const RIDES_PER_OFFER = 2;
/** Roads are longer than a straight line. A real ride company measures the road. */
const ROAD_FACTOR = 1.3;

const POINT_LABEL = 'live.point';
const RIDE_POINT_LABEL = 'ride.point';

// ------------------------------------------------------------- Positions

export interface Fix extends Point {
  /** How sure the device is, as a radius in metres. Null when it did not say. */
  accuracy: number | null;
}

/** About one metre. More digits would only pretend to be more exact. */
const tidy = (degrees: number): number => Math.round(degrees * 1e5) / 1e5;

export const sealFix = (fix: Fix): string =>
  encrypt(JSON.stringify({ lat: tidy(fix.latitude), lng: tidy(fix.longitude), acc: fix.accuracy === null ? null : Math.round(fix.accuracy) }), POINT_LABEL);

export function openFix(stored: string): Fix {
  const value = JSON.parse(decrypt(stored, POINT_LABEL)) as { lat: number; lng: number; acc: number | null };
  return { latitude: value.lat, longitude: value.lng, accuracy: value.acc };
}

export const sealRidePoint = (point: Point): string => encrypt(`${tidy(point.latitude)},${tidy(point.longitude)}`, RIDE_POINT_LABEL);

export function openRidePoint(stored: string | null): Point | null {
  if (!stored) return null;
  const [latitude, longitude] = decrypt(stored, RIDE_POINT_LABEL).split(',').map(Number);
  return latitude === undefined || longitude === undefined || Number.isNaN(latitude) || Number.isNaN(longitude) ? null : { latitude, longitude };
}

// ----------------------------------------------------------------- Places
//
// The hospitals and centres in the demo are made up, so they have no real
// building to point at. Each gets a fixed spot a few kilometres from the
// middle of its city, always the same one for the same name, and the map
// says that the spot is approximate.

/** A number from 0 up to (not including) 1 that is always the same for the same text. */
function fraction(text: string): number {
  return createHash('sha256').update(text).digest().readUInt32BE(0) / 2 ** 32;
}

/** A point `km` kilometres from `from`, in the direction `turn` (0 to 1 is once round the compass). */
export function pointNear(from: Point, km: number, turn: number): Point {
  const angle = turn * 2 * Math.PI;
  const kmPerDegreeLatitude = 111.32;
  const kmPerDegreeLongitude = kmPerDegreeLatitude * Math.cos((from.latitude * Math.PI) / 180);
  return {
    latitude: tidy(from.latitude + (km * Math.cos(angle)) / kmPerDegreeLatitude),
    longitude: tidy(from.longitude + (km * Math.sin(angle)) / kmPerDegreeLongitude),
  };
}

const placeIn = (city: Point, key: string, maxKm: number): Point => pointNear(city, 1 + fraction(`${key}|far`) * (maxKm - 1), fraction(`${key}|turn`));

export interface Place {
  kind: 'HOSPITAL' | 'CENTRE';
  name: string;
  address: string;
  point: Point;
}

/** Where the hospital of an appeal is drawn. Null when its city is not on PCBB's list. */
export function hospitalPoint(appeal: Pick<Appeal, 'hospitalName' | 'city'>): Point | null {
  const city = cityPoint(appeal.city);
  return city ? placeIn(city, `hospital|${appeal.hospitalName.trim().toLowerCase()}|${appeal.city.trim().toLowerCase()}`, 6) : null;
}

/** The hospital of the appeal and the PCBB centres in the same city. */
export function placesOf(appeal: Pick<Appeal, 'hospitalName' | 'city'>): Place[] {
  const city = cityPoint(appeal.city);
  if (!city) return [];
  return [
    { kind: 'HOSPITAL', name: appeal.hospitalName, address: appeal.city, point: hospitalPoint(appeal)! },
    ...centresIn(appeal.city).map((centre): Place => ({ kind: 'CENTRE', name: centre.name, address: centre.address, point: placeIn(city, `centre|${centre.id}`, 5) })),
  ];
}

/** The length of the drive between two points, in kilometres, to one decimal. */
export const driveKm = (from: Point, to: Point): number => Math.max(1, Math.round(distanceKm(from, to) * ROAD_FACTOR * 10) / 10);

// ------------------------------------------------------ Who is in an appeal

export type LiveRole = 'OWNER' | 'DONOR' | 'STAFF';

export interface Viewer {
  id: string;
  role: string;
  hospitalId?: string | null;
}

/** The person who posted it, or any member of staff of the hospital it was posted for. */
export const ownsAppeal = (appeal: Pick<Appeal, 'postedById' | 'hospitalId'>, user: Viewer): boolean =>
  appeal.postedById === user.id || (user.role === 'HOSPITAL_STAFF' && appeal.hospitalId !== null && appeal.hospitalId === user.hospitalId);

/**
 * What this person is in this appeal's live map, or null when they have no
 * place in it.
 *
 *   OWNER   asked for the blood: sees every donor who is sharing
 *   DONOR   offered to give, and the offer stands: sees the requester, the
 *           places and their own ride. Never another donor.
 *   STAFF   blood bank staff: look only, to help when someone phones
 */
export function liveRoleOf(appeal: Appeal & { offers: AppealOffer[] }, user: Viewer): { role: LiveRole; offer: AppealOffer | null } | null {
  if (ownsAppeal(appeal, user)) return { role: 'OWNER', offer: null };
  const offer = appeal.offers.find((one) => one.userId === user.id && one.status === 'OFFERED');
  if (offer) return { role: 'DONOR', offer };
  if (user.role === 'SUPER_ADMIN' || user.role === 'BANK_STAFF') return { role: 'STAFF', offer: null };
  return null;
}

export const isLive = (appeal: Pick<Appeal, 'status' | 'neededBy'>): boolean => stateOf(appeal) === 'OPEN';

// ------------------------------------------------------------ Forgetting

/**
 * Deletes every position that should no longer be kept for this appeal:
 * all of them once the appeal is over, those of people who are no longer
 * part of it, and those that have gone silent.
 *
 * It runs every time someone looks at the map or sends a position, so
 * nothing needs a timer. Until it runs, a leftover position is not shown
 * to anyone either: the map only ever shows people who are part of the
 * appeal at that moment.
 */
export async function forgetStale(appeal: Appeal & { offers: AppealOffer[] }, now: Date = new Date()): Promise<void> {
  if (!isLive(appeal)) {
    await prisma.livePosition.deleteMany({ where: { appealId: appeal.id } });
    return;
  }
  const hospitalStaff = appeal.hospitalId
    ? (await prisma.user.findMany({ where: { role: 'HOSPITAL_STAFF', hospitalId: appeal.hospitalId }, select: { id: true } })).map((user) => user.id)
    : [];
  const stillIn = [appeal.postedById, ...hospitalStaff, ...appeal.offers.filter((offer) => offer.status === 'OFFERED').map((offer) => offer.userId)];
  await prisma.livePosition.deleteMany({
    where: {
      appealId: appeal.id,
      OR: [{ userId: { notIn: stillIn } }, { updatedAt: { lt: new Date(now.getTime() - LIVE_FORGET_MINUTES * 60 * 1000) } }],
    },
  });
}

/** Deletes a person's positions in every appeal. Used when an account is closed or signs out everywhere. */
export const forgetPerson = (userId: string) => prisma.livePosition.deleteMany({ where: { userId } });

export const isFresh = (position: Pick<LivePosition, 'updatedAt'>, minutes: number, now: Date = new Date()): boolean =>
  now.getTime() - position.updatedAt.getTime() <= minutes * 60 * 1000;

// -------------------------------------------------------------- The driver

/**
 * Where the driver of a ride is drawn. The ride companies are simulated, so
 * this is worked out from the clock: the driver starts a little way off,
 * drives to the donor, waits, then drives to the hospital.
 */
export function driverPoint(ride: Ride, now: Date = new Date()): Point | null {
  const pickup = openRidePoint(ride.pickupPointEnc);
  const drop = openRidePoint(ride.dropPointEnc);
  if (!pickup || !drop || ride.status === 'CANCELLED') return null;
  const where = progress({ partner: ride.partner, partnerRef: ride.partnerRef, bookedAt: ride.createdAt, pickupAt: ride.pickupAt, distanceKm: ride.distanceKm }, now);
  if (!where.leg) return null;
  const start = pointNear(pickup, 1.5, fraction(`driver-start|${ride.partnerRef}`));
  const [from, to] = where.leg === 'TO_PICKUP' ? [start, pickup] : [pickup, drop];
  return {
    latitude: tidy(from.latitude + (to.latitude - from.latitude) * where.fraction),
    longitude: tidy(from.longitude + (to.longitude - from.longitude) * where.fraction),
  };
}
