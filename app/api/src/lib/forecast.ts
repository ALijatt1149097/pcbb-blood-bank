// The shortage forecast: for each blood group, how the stock is expected to
// move over the next two weeks, and the first day it is expected to run low.
//
// The method is deliberately simple, so that anyone can check it by hand:
//
//   start with   the usable bags on the shelf today, each with its expiry date
//   every day    take away the bags whose last day has passed
//                add the bags expected to arrive
//                take away the bags expected to be sent to hospitals,
//                oldest first, as the blood bank does
//
// "Expected to be sent" is the average of the last four weeks, plus the
// requests hospitals have already made and the blood bank has not decided
// on. "Expected to arrive" is the bags now with the lab (tomorrow), then the
// four-week average of donations, plus the people signed up for approved
// blood drives.
//
// It is an estimate. A bus accident or a quiet week will prove it wrong. Its
// job is to give a few days' warning while there is still time to call donors.
import type { Prisma } from '@prisma/client';
import { BLOOD_GROUPS } from './bloodGroups.js';
import { addDays, bankToday, dayString, daysBetween } from './dates.js';
import { driveNumberOf } from './drives.js';
import { prisma } from './prisma.js';
import { LOW_STOCK_UNITS, MIN_DAYS_BETWEEN_DONATIONS, SHELF_LIFE_DAYS } from './rules.js';
import { levelOf, usable, viewFilter } from './stock.js';

// ------------------------------------------------------------------- Rules

/** How many days ahead the forecast looks. */
export const FORECAST_HORIZON_DAYS = 14;
/** How many days back it looks to learn how much blood comes in and goes out in a day. */
export const FORECAST_LOOKBACK_DAYS = 28;
/** A group expected to run low within this many days gets a warning. Further out, it is only watched. */
export const FORECAST_WARNING_DAYS = 7;
/** The share of tested bags expected to pass the lab's screening. */
export const EXPECTED_PASS_RATE = 0.95;
/** The share of people signed up for a drive who are expected to come and give. */
export const DRIVE_SHOW_RATE = 0.8;

export const forecastRules = {
  horizonDays: FORECAST_HORIZON_DAYS,
  lookbackDays: FORECAST_LOOKBACK_DAYS,
  warningDays: FORECAST_WARNING_DAYS,
  lowStockUnits: LOW_STOCK_UNITS,
  passRate: EXPECTED_PASS_RATE,
  driveShowRate: DRIVE_SHOW_RATE,
  shelfLifeDays: SHELF_LIFE_DAYS,
};

// ---------------------------------------------------------- The arithmetic

/** A number of bags that all have the same number of days left. 0 days left means today is the last day. */
export interface Batch {
  daysLeft: number;
  bags: number;
}
/** A number of bags tied to a day, counted from today: 1 is tomorrow. */
export interface Dated {
  inDays: number;
  bags: number;
}

export interface GroupInput {
  /** Usable bags on the shelf now. */
  shelf: Batch[];
  /** Bags with the lab now. Those that pass join the stock tomorrow. */
  awaitingTests: Batch[];
  /** Bags sent to hospitals per day, on average. */
  dailyUse: number;
  /** Bags joining the stock per day, on average. */
  dailyIncoming: number;
  /** Bags hospitals asked for that the blood bank has not decided on yet, by the day they are needed. */
  pending: Dated[];
  /** Bags expected from approved blood drives, by the day of the drive. */
  drives: Dated[];
}

export interface Projection {
  /** Expected usable bags at the end of each day. The first entry (inDays 0) is the stock now. */
  points: { inDays: number; stock: number }[];
  /** Days until the stock is first below the low mark. 0 when it is below it now, null when it is not expected to be. */
  lowIn: number | null;
  /** Days until the stock is first expected to be gone. */
  outIn: number | null;
  /** For a group that is low now: days until it is expected back at the low mark or above. */
  recoversIn: number | null;
  /** Bags expected to pass their expiry date unused. */
  expiring: number;
  /** Bags expected to be asked for when none are left. */
  shortfall: number;
}

/**
 * Walks one blood group's stock forward day by day. It has no database in
 * it: give it the numbers, and it gives back what to expect. Bags are counted
 * in fractions, because "2.4 bags a day" is an average, not a prediction of
 * any one day.
 */
export function project(input: GroupInput, horizon: number = FORECAST_HORIZON_DAYS, low: number = LOW_STOCK_UNITS): Projection {
  // The shelf, as "days left -> bags".
  const shelf = new Map<number, number>();
  const put = (daysLeft: number, bags: number) => {
    if (bags > 0 && daysLeft >= 0) shelf.set(daysLeft, (shelf.get(daysLeft) ?? 0) + bags);
  };
  const total = () => [...shelf.values()].reduce((sum, bags) => sum + bags, 0);
  for (const batch of input.shelf) put(batch.daysLeft, batch.bags);

  const points = [{ inDays: 0, stock: total() }];
  let expiring = 0;
  let shortfall = 0;

  for (let day = 1; day <= horizon; day++) {
    // 1. Bags whose last day was yesterday can no longer be used.
    for (const [daysLeft, bags] of shelf) {
      if (daysLeft < day) {
        expiring += bags;
        shelf.delete(daysLeft);
      }
    }

    // 2. What arrives. Tomorrow that is the bags now with the lab. After
    //    that it is the average: blood given yesterday, tested overnight.
    if (day === 1) for (const batch of input.awaitingTests) if (batch.daysLeft >= day) put(batch.daysLeft, batch.bags * EXPECTED_PASS_RATE);
    if (day > 1) put(day - 1 + SHELF_LIFE_DAYS, input.dailyIncoming);
    // Blood given at a drive is tested overnight too, and is in stock the next day.
    for (const drive of input.drives) if (drive.inDays + 1 === day) put(drive.inDays + SHELF_LIFE_DAYS, drive.bags);

    // 3. What leaves: the average day's use, and the requests already
    //    waiting, on the day they are needed (tomorrow at the earliest).
    let need = input.dailyUse;
    for (const request of input.pending) if (Math.max(1, request.inDays) === day) need += request.bags;
    // The oldest bags go first.
    for (const daysLeft of [...shelf.keys()].sort((a, b) => a - b)) {
      if (need <= 0) break;
      const taken = Math.min(need, shelf.get(daysLeft)!);
      need -= taken;
      if (taken === shelf.get(daysLeft)) shelf.delete(daysLeft);
      else shelf.set(daysLeft, shelf.get(daysLeft)! - taken);
    }
    shortfall += Math.max(0, need);

    points.push({ inDays: day, stock: total() });
  }

  // "Gone" is less than half a bag: the average has no whole bag left to give.
  const first = (test: (stock: number) => boolean, from = 0) => points.find((point) => point.inDays >= from && test(point.stock))?.inDays ?? null;
  const lowIn = first((stock) => stock < low);
  return {
    points,
    lowIn,
    outIn: first((stock) => stock < 0.5),
    recoversIn: lowIn === 0 ? first((stock) => stock >= low, 1) : null,
    expiring,
    shortfall,
  };
}

/**
 * What the forecast says about a group, worst first:
 *   OUT      none in stock now
 *   LOW      below the low mark now
 *   WARNING  expected to drop below it within FORECAST_WARNING_DAYS
 *   WATCH    expected to drop below it later, inside the forecast
 *   OK       not expected to run low
 */
export const FORECAST_STATUSES = ['OUT', 'LOW', 'WARNING', 'WATCH', 'OK'] as const;
export type ForecastStatus = (typeof FORECAST_STATUSES)[number];

export function statusOf(available: number, lowIn: number | null): ForecastStatus {
  const level = levelOf(available);
  if (level === 'OUT') return 'OUT';
  if (level === 'LOW') return 'LOW';
  if (lowIn === null) return 'OK';
  return lowIn <= FORECAST_WARNING_DAYS ? 'WARNING' : 'WATCH';
}

// ------------------------------------------------------- Reading the numbers

const round1 = (value: number): number => Math.round(value * 10) / 10;
const round2 = (value: number): number => Math.round(value * 100) / 100;

/** Bags per blood group and expiry date, as batches with their days left. */
async function batches(where: Prisma.BloodUnitWhereInput, today: Date): Promise<Map<string, Batch[]>> {
  const rows = await prisma.bloodUnit.groupBy({ by: ['bloodGroup', 'expiresOn'], where, _count: { _all: true } });
  const byGroup = new Map<string, Batch[]>();
  for (const row of rows) {
    const list = byGroup.get(row.bloodGroup) ?? [];
    list.push({ daysLeft: daysBetween(today, row.expiresOn), bags: row._count._all });
    byGroup.set(row.bloodGroup, list);
  }
  return byGroup;
}

const countByGroup = async (where: Prisma.BloodUnitWhereInput): Promise<Map<string, number>> => {
  const rows = await prisma.bloodUnit.groupBy({ by: ['bloodGroup'], where, _count: { _all: true } });
  return new Map(rows.map((row) => [row.bloodGroup, row._count._all]));
};

/** Reads everything the forecast needs from the database and works it out for all eight groups. */
export async function loadForecast(today: Date = bankToday()) {
  const since = addDays(today, -FORECAST_LOOKBACK_DAYS);
  const horizonEnd = addDays(today, FORECAST_HORIZON_DAYS);

  const [shelf, lab, sent, arrived, pending, drives, donors] = await Promise.all([
    batches(usable(today), today),
    batches(viewFilter('awaiting-tests', today), today),
    // Sent to a hospital in the last four weeks.
    countByGroup({ status: 'ISSUED', issuedAt: { gte: since } }),
    // Given in the last four weeks and passed by the lab, wherever the bag is now.
    // (An empty reason must be asked for by name: to a database, "not equal to X" is not true of an empty value.)
    countByGroup({
      collectedOn: { gte: since, lt: today },
      testedAt: { not: null },
      OR: [{ discardReason: null }, { discardReason: { not: 'FAILED_SCREENING' } }],
    }),
    prisma.bloodRequest.findMany({ where: { status: 'PENDING' }, select: { bloodGroup: true, unitsRequested: true, neededBy: true } }),
    prisma.bloodDrive.findMany({
      where: { status: 'APPROVED', day: { gte: today, lt: horizonEnd } },
      orderBy: { day: 'asc' },
      select: {
        id: true, serial: true, createdAt: true, organisation: true, city: true, day: true,
        signups: { where: { status: 'SIGNED_UP' }, select: { donor: { select: { bloodGroup: true } } } },
      },
    }),
    // Registered donors whose twelve weeks have passed, or who have never given.
    prisma.donor.groupBy({
      by: ['bloodGroup'],
      where: { bloodGroup: { not: null }, OR: [{ lastDonationAt: null }, { lastDonationAt: { lte: addDays(today, -MIN_DAYS_BETWEEN_DONATIONS) } }] },
      _count: { _all: true },
    }),
  ]);
  const donorsReady = new Map(donors.map((row) => [row.bloodGroup, row._count._all]));
  const perSignup = DRIVE_SHOW_RATE * EXPECTED_PASS_RATE;

  const groups = BLOOD_GROUPS.map((bloodGroup) => {
    const onShelf = shelf.get(bloodGroup) ?? [];
    const withLab = lab.get(bloodGroup) ?? [];
    const available = onShelf.reduce((sum, batch) => sum + batch.bags, 0);
    const waiting = pending.filter((request) => request.bloodGroup === bloodGroup);
    const input: GroupInput = {
      shelf: onShelf,
      awaitingTests: withLab,
      dailyUse: (sent.get(bloodGroup) ?? 0) / FORECAST_LOOKBACK_DAYS,
      dailyIncoming: (arrived.get(bloodGroup) ?? 0) / FORECAST_LOOKBACK_DAYS,
      pending: waiting.map((request) => ({ inDays: daysBetween(today, request.neededBy), bags: request.unitsRequested })),
      drives: drives.map((drive) => ({
        inDays: daysBetween(today, drive.day),
        bags: drive.signups.filter((signup) => signup.donor.bloodGroup === bloodGroup).length * perSignup,
      })),
    };
    const result = project(input);
    const dayIn = (days: number | null) => (days === null ? null : dayString(addDays(today, days)));
    return {
      bloodGroup,
      available,
      awaitingTests: withLab.reduce((sum, batch) => sum + batch.bags, 0),
      dailyUse: round2(input.dailyUse),
      dailyIncoming: round2(input.dailyIncoming),
      pendingBags: waiting.reduce((sum, request) => sum + request.unitsRequested, 0),
      fromDrives: round1(input.drives.reduce((sum, drive) => sum + drive.bags, 0)),
      expiring: round1(result.expiring),
      shortfall: round1(result.shortfall),
      status: statusOf(available, result.lowIn),
      lowIn: result.lowIn,
      lowOn: dayIn(result.lowIn),
      outIn: result.outIn,
      outOn: dayIn(result.outIn),
      recoversIn: result.recoversIn,
      recoversOn: dayIn(result.recoversIn),
      endStock: round1(result.points[result.points.length - 1]!.stock),
      donorsReady: donorsReady.get(bloodGroup) ?? 0,
      points: result.points.map((point) => ({ day: dayString(addDays(today, point.inDays))!, stock: round1(point.stock) })),
    };
  });

  return {
    today: dayString(today)!,
    rules: forecastRules,
    groups,
    drives: drives.map((drive) => ({
      id: drive.id,
      number: driveNumberOf(drive),
      organisation: drive.organisation,
      city: drive.city,
      day: dayString(drive.day)!,
      signedUp: drive.signups.length,
      expectedBags: round1(drive.signups.filter((signup) => signup.donor.bloodGroup).length * perSignup),
    })),
  };
}

export type Forecast = Awaited<ReturnType<typeof loadForecast>>;

const SEVERITY: Record<ForecastStatus, number> = { OUT: 0, LOW: 1, WARNING: 2, WATCH: 3, OK: 4 };

/**
 * The groups donors are most needed for: none in stock, low, or expected to
 * run low within the week, worst first. This much is safe to tell everyone.
 */
export function mostNeeded(forecast: Forecast): string[] {
  return forecast.groups
    .filter((group) => SEVERITY[group.status] <= SEVERITY.WARNING)
    .sort((a, b) => SEVERITY[a.status] - SEVERITY[b.status] || a.available - b.available || (a.lowIn ?? 99) - (b.lowIn ?? 99))
    .map((group) => group.bloodGroup);
}
