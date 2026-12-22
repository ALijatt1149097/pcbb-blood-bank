// Blood stock: the bags in the blood bank's fridge.
//
// Every donation fills one bag. The bag starts in quarantine, the lab tests
// it, and only then does it count as stock. This file holds what the routes
// share: how a bag is created, how it is described to the web app, and how
// bags are counted.
import type { BloodUnit, Prisma, UnitStatus } from '@prisma/client';
import { BLOOD_GROUPS } from './bloodGroups.js';
import { centreById } from './centres.js';
import { addDays, bankToday, dayString, daysBetween } from './dates.js';
import { centreIdForLocation, MAIN_CENTRE_ID } from './geo.js';
import { decrypt, encrypt } from './pii.js';
import { prisma } from './prisma.js';
import { EXPIRY_WARNING_DAYS, LOW_STOCK_UNITS, SCREENING_TESTS, SHELF_LIFE_DAYS, type ScreeningTest } from './rules.js';

/** The number printed on the blood bag, for example PCBB-2026-000042. */
export const bagNumberOf = (donation: { serial: number; donatedAt: Date }): string =>
  `PCBB-${donation.donatedAt.getUTCFullYear()}-${String(donation.serial).padStart(6, '0')}`;

/** The last day blood given on `collectedOn` may be used. */
export const expiryOf = (collectedOn: Date): Date => addDays(collectedOn, SHELF_LIFE_DAYS);

/** True when blood given that day is already too old to keep, so no bag is put into stock for it. */
export const isPastShelfLife = (collectedOn: Date, today: Date = bankToday()): boolean => expiryOf(collectedOn) < today;

/**
 * The new bag for a donation that was just saved. It waits in quarantine for
 * the lab. The bag is kept at the centre the donation's "where the blood was
 * given" points to, and at the main bank when that names no centre.
 */
export function newUnitData(donation: { id: string; serial: number; donatedAt: Date; location?: string | null }, bloodGroup: string) {
  return {
    donationId: donation.id,
    bagNumber: bagNumberOf(donation),
    bloodGroup,
    collectedOn: donation.donatedAt,
    expiresOn: expiryOf(donation.donatedAt),
    centreId: centreIdForLocation(donation.location),
  };
}

/** The centre whose fridge a bag is in. Bags from before centres were tracked are at the main bank. */
export function centreOf(row: { centreId: string | null }) {
  const centre = centreById(row.centreId ?? MAIN_CENTRE_ID) ?? centreById(MAIN_CENTRE_ID)!;
  return { id: centre.id, name: centre.name, city: centre.city };
}

// ---------------------------------------------------------------- Screening

const SCREENING_LABEL = 'unit.screening';

/** Stores which tests reacted (none, when the list is empty), encrypted. */
export const sealScreening = (reactive: ScreeningTest[]): string => encrypt(JSON.stringify(reactive), SCREENING_LABEL);

function openScreening(stored: string): ScreeningTest[] {
  const list: unknown = JSON.parse(decrypt(stored, SCREENING_LABEL));
  return Array.isArray(list) ? SCREENING_TESTS.filter((test) => list.includes(test)) : [];
}

// ------------------------------------------------------------ What goes out

/** How many days the bag may still be used. 0 means today is its last day; below 0 it has expired. */
const daysLeft = (row: { expiresOn: Date }, today: Date): number => daysBetween(today, row.expiresOn);

type UnitWithRequest = BloodUnit & { request?: { id: string; serial: number; createdAt: Date; hospital?: { name: string } } | null };

export const requestNumberOf = (request: { serial: number; createdAt: Date }): string =>
  `REQ-${request.createdAt.getUTCFullYear()}-${String(request.serial).padStart(6, '0')}`;

/** One line of a stock list. */
export function unitSummary(row: UnitWithRequest, today: Date = bankToday()) {
  const left = daysLeft(row, today);
  return {
    id: row.id,
    bagNumber: row.bagNumber,
    bloodGroup: row.bloodGroup,
    collectedOn: dayString(row.collectedOn),
    expiresOn: dayString(row.expiresOn),
    daysLeft: left,
    expired: left < 0,
    status: row.status,
    centre: centreOf(row),
    discardReason: row.discardReason,
    request: row.request
      ? { id: row.request.id, number: requestNumberOf(row.request), hospital: row.request.hospital?.name ?? null }
      : null,
  };
}

type UnitForDetail = UnitWithRequest & {
  testedBy?: { fullName: string } | null;
  discardedBy?: { fullName: string } | null;
  donation?: { donor: { id: string; fullName: string } } | null;
};

/**
 * One bag in full. `seesResults` decides whether the answer names the tests
 * that reacted. That is health information about the donor, so only the lab
 * and the administrator get it. Everyone else learns "clear" or "not clear",
 * which is all they need to handle the bag.
 */
export function unitDetail(row: UnitForDetail, seesResults: boolean, today: Date = bankToday()) {
  let screening = null;
  if (row.testedAt && row.screeningEnc) {
    const reactive = openScreening(row.screeningEnc);
    screening = {
      outcome: reactive.length === 0 ? ('CLEAR' as const) : ('REACTIVE' as const),
      testedAt: row.testedAt,
      testedBy: row.testedBy?.fullName ?? null,
      results: seesResults
        ? Object.fromEntries(SCREENING_TESTS.map((test) => [test, reactive.includes(test) ? 'REACTIVE' : 'NON_REACTIVE']))
        : null,
    };
  }
  return {
    ...unitSummary(row, today),
    donor: row.donation ? { id: row.donation.donor.id, fullName: row.donation.donor.fullName } : null,
    screening,
    discardNote: row.discardNote,
    discardedAt: row.discardedAt,
    discardedBy: row.discardedBy?.fullName ?? null,
    issuedAt: row.issuedAt,
  };
}

// ------------------------------------------------------------------ Filters

export const STOCK_VIEWS = ['available', 'expiring', 'awaiting-tests', 'expired', 'reserved', 'issued', 'discarded', 'all'] as const;
export type StockView = (typeof STOCK_VIEWS)[number];

/** A bag that is in date: today is on or before its last day. */
const inDate = (today: Date): Prisma.BloodUnitWhereInput => ({ expiresOn: { gte: today } });

/**
 * Usable stock: tested, not promised to anyone, and in date. A bag whose
 * date has passed stops counting the moment the day changes, with no nightly
 * job needed, because the date is part of the question.
 */
export const usable = (today: Date = bankToday()): Prisma.BloodUnitWhereInput => ({ status: 'AVAILABLE', ...inDate(today) });

/** The database condition behind each tab of the stock screen. */
export function viewFilter(view: StockView, today: Date = bankToday()): Prisma.BloodUnitWhereInput {
  switch (view) {
    case 'available':
      return usable(today);
    case 'expiring':
      return { status: 'AVAILABLE', expiresOn: { gte: today, lte: addDays(today, EXPIRY_WARNING_DAYS) } };
    case 'awaiting-tests':
      return { status: 'QUARANTINE', ...inDate(today) };
    case 'expired':
      // Past their date and still on the shelf: someone has to take them out.
      return { status: { in: ['QUARANTINE', 'AVAILABLE'] }, expiresOn: { lt: today } };
    case 'reserved':
      return { status: 'RESERVED' };
    case 'issued':
      return { status: 'ISSUED' };
    case 'discarded':
      return { status: 'DISCARDED' };
    case 'all':
      return {};
  }
}

/** The order that suits each tab: what needs attention soonest comes first. */
export function viewOrder(view: StockView): Prisma.BloodUnitOrderByWithRelationInput[] {
  switch (view) {
    case 'issued':
      return [{ issuedAt: 'desc' }, { bagNumber: 'asc' }];
    case 'discarded':
      return [{ discardedAt: 'desc' }, { bagNumber: 'asc' }];
    case 'all':
      return [{ collectedOn: 'desc' }, { bagNumber: 'desc' }];
    default:
      return [{ expiresOn: 'asc' }, { bagNumber: 'asc' }];
  }
}

// ------------------------------------------------------------------- Counts

export type StockLevel = 'OK' | 'LOW' | 'OUT';
export const levelOf = (available: number): StockLevel => (available === 0 ? 'OUT' : available < LOW_STOCK_UNITS ? 'LOW' : 'OK');

const countByGroup = async (where: Prisma.BloodUnitWhereInput): Promise<Map<string, number>> => {
  const rows = await prisma.bloodUnit.groupBy({ by: ['bloodGroup'], where, _count: { _all: true } });
  return new Map(rows.map((row) => [row.bloodGroup, row._count._all]));
};

/** Usable bags per blood group, with the ones to use first, and whether the group is running low. */
export async function stockByGroup(today: Date = bankToday()) {
  const [available, expiring] = await Promise.all([countByGroup(usable(today)), countByGroup(viewFilter('expiring', today))]);
  return BLOOD_GROUPS.map((bloodGroup) => {
    const count = available.get(bloodGroup) ?? 0;
    return { bloodGroup, available: count, expiringSoon: expiring.get(bloodGroup) ?? 0, level: levelOf(count) };
  });
}

/** How many bags are in each stage, for the work queues on the dashboard and the stock screen. */
export async function stockTotals(today: Date = bankToday()) {
  const count = (view: StockView) => prisma.bloodUnit.count({ where: viewFilter(view, today) });
  const [available, expiringSoon, awaitingTests, expired, reserved] = await Promise.all([
    count('available'), count('expiring'), count('awaiting-tests'), count('expired'), count('reserved'),
  ]);
  return { available, expiringSoon, awaitingTests, expired, reserved };
}

export const stockRules = {
  shelfLifeDays: SHELF_LIFE_DAYS,
  expiryWarningDays: EXPIRY_WARNING_DAYS,
  lowStockUnits: LOW_STOCK_UNITS,
};

/** Statuses a bag can be removed from. A reserved bag must be released from its request first. */
export const DISCARDABLE: UnitStatus[] = ['QUARANTINE', 'AVAILABLE'];
