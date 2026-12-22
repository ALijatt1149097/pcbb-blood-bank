// Tests for the shortage forecast: first the arithmetic on its own, with
// numbers small enough to check by hand, then the forecast read from a
// database. They need a throwaway PostgreSQL database in DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { addDays, bankToday, dayString } = await import('./lib/dates.js');
const {
  DRIVE_SHOW_RATE, EXPECTED_PASS_RATE, FORECAST_HORIZON_DAYS, FORECAST_LOOKBACK_DAYS, FORECAST_WARNING_DAYS, mostNeeded, project, statusOf,
} = await import('./lib/forecast.js');
const { LOW_STOCK_UNITS, SHELF_LIFE_DAYS } = await import('./lib/rules.js');
const { emptyDatabase, emptySupply } = await import('./test-support/db.js');
const { makeDonorAccount, makeDrive, removeDonorAccounts } = await import('./test-support/outreach.js');
const { makeBag, makeStaff, sessions } = await import('./test-support/supply.js');
const app = createApp();
const signIn = sessions(app);

const quiet = { shelf: [], awaitingTests: [], dailyUse: 0, dailyIncoming: 0, pending: [], drives: [] };
const stockOn = (projection: ReturnType<typeof project>, inDays: number) => projection.points[inDays]!.stock;
type Group = { bloodGroup: string; status: string; available: number; dailyUse: number; dailyIncoming: number; lowIn: number | null; lowOn: string | null; points: { day: string; stock: number }[] } & Record<string, unknown>;
const groupIn = (body: { groups: Group[] }, bloodGroup: string) => body.groups.find((g) => g.bloodGroup === bloodGroup)!;

beforeAll(async () => {
  await emptyDatabase();
  await makeStaff();
});

beforeEach(async () => {
  await emptySupply();
  await removeDonorAccounts();
});

afterAll(async () => {
  await emptyDatabase();
  await prisma.$disconnect();
});

describe('the arithmetic', () => {
  it('leaves a shelf alone when nothing comes in and nothing goes out', () => {
    const result = project({ ...quiet, shelf: [{ daysLeft: 30, bags: 12 }] });
    expect(result.points).toHaveLength(FORECAST_HORIZON_DAYS + 1);
    expect(result.points.every((point) => point.stock === 12)).toBe(true);
    expect(result).toMatchObject({ lowIn: null, outIn: null, recoversIn: null, expiring: 0, shortfall: 0 });
  });

  it('counts down by the average use and names the day the stock runs low, then out', () => {
    // 12 bags, 2 leave each day: 10, 8, 6, 4 (low on day 4), 2, 0 (out on day 6).
    const result = project({ ...quiet, shelf: [{ daysLeft: 30, bags: 12 }], dailyUse: 2 });
    expect([1, 2, 3, 4, 5, 6].map((d) => stockOn(result, d))).toEqual([10, 8, 6, 4, 2, 0]);
    expect(result.lowIn).toBe(4);
    expect(result.outIn).toBe(6);
    // From day 7 to day 14 two bags a day are asked for and none are there.
    expect(result.shortfall).toBe(16);
  });

  it('removes bags the day after their last day, and sends the oldest out first', () => {
    // 3 bags can be used today and tomorrow (1 day left), 10 are fresh. One leaves each day.
    const result = project({ ...quiet, shelf: [{ daysLeft: 1, bags: 3 }, { daysLeft: 30, bags: 10 }], dailyUse: 1 });
    // Day 1: an old bag leaves. Day 2: the other two old bags have expired, and a fresh one leaves.
    expect(stockOn(result, 1)).toBe(12);
    expect(stockOn(result, 2)).toBe(9);
    expect(result.expiring).toBe(2);
  });

  it('adds the bags now with the lab tomorrow, less the share expected to fail', () => {
    const result = project({ ...quiet, shelf: [{ daysLeft: 20, bags: 4 }], awaitingTests: [{ daysLeft: 34, bags: 10 }] });
    expect(stockOn(result, 0)).toBe(4);
    expect(stockOn(result, 1)).toBeCloseTo(4 + 10 * EXPECTED_PASS_RATE);
    expect(stockOn(result, 14)).toBeCloseTo(4 + 10 * EXPECTED_PASS_RATE);
  });

  it('adds the average donations from the day after tomorrow, so the lab bags are not counted twice', () => {
    const result = project({ ...quiet, shelf: [{ daysLeft: 20, bags: 6 }], dailyIncoming: 1.5 });
    expect(stockOn(result, 1)).toBe(6);
    expect(stockOn(result, 2)).toBe(7.5);
    expect(stockOn(result, 14)).toBe(6 + 13 * 1.5);
  });

  it('holds steady when as much comes in as goes out', () => {
    const result = project({ ...quiet, shelf: [{ daysLeft: 25, bags: 9 }], dailyUse: 1, dailyIncoming: 1 });
    expect(stockOn(result, 14)).toBe(9 - 1);
    expect(result.lowIn).toBeNull();
  });

  it('takes a waiting request on the day the blood is needed, and tomorrow if that day has come', () => {
    const result = project({ ...quiet, shelf: [{ daysLeft: 30, bags: 10 }], pending: [{ inDays: 0, bags: 3 }, { inDays: 5, bags: 4 }] });
    expect(stockOn(result, 1)).toBe(7);
    expect(stockOn(result, 4)).toBe(7);
    expect(stockOn(result, 5)).toBe(3);
    expect(result.lowIn).toBe(5);
  });

  it('adds the bags from a blood drive the day after the drive', () => {
    const result = project({ ...quiet, shelf: [{ daysLeft: 30, bags: 2 }], drives: [{ inDays: 3, bags: 8 }] });
    expect(stockOn(result, 3)).toBe(2);
    expect(stockOn(result, 4)).toBe(10);
    // Low today, and back above the low mark on day 4.
    expect(result.lowIn).toBe(0);
    expect(result.recoversIn).toBe(4);
    // A drive's blood keeps for the full shelf life from the day it was given.
    expect(SHELF_LIFE_DAYS).toBeGreaterThan(FORECAST_HORIZON_DAYS);
  });

  it('turns the numbers into one of five words', () => {
    expect(statusOf(0, 0)).toBe('OUT');
    expect(statusOf(LOW_STOCK_UNITS - 1, 0)).toBe('LOW');
    expect(statusOf(20, FORECAST_WARNING_DAYS)).toBe('WARNING');
    expect(statusOf(20, FORECAST_WARNING_DAYS + 1)).toBe('WATCH');
    expect(statusOf(20, null)).toBe('OK');
  });
});

describe('the forecast from the database', () => {
  /** A bag that went to a hospital `daysAgo` days ago. */
  const issued = async (group: string, daysAgo: number) => {
    const bag = await makeBag({ group, daysOld: daysAgo + 3, status: 'ISSUED' });
    await prisma.bloodUnit.update({ where: { id: bag.id }, data: { issuedAt: new Date(Date.now() - daysAgo * 24 * 3600 * 1000) } });
  };

  it('is for the people who keep the stock', async () => {
    expect((await request(app).get('/api/forecast')).status).toBe(401);
    for (const email of ['donor@test.local', 'ward-a@test.local']) expect((await (await signIn(email)).get('/api/forecast')).status, email).toBe(403);
    for (const email of ['bank@test.local', 'lab@test.local', 'auditor@test.local', 'admin@test.local']) {
      expect((await (await signIn(email)).get('/api/forecast')).status, email).toBe(200);
    }
  });

  it('reads the shelf, the use and the arrivals of the last four weeks', async () => {
    // 10 bags of A+ on the shelf, given 5 days ago. 14 more went to hospitals in the last 4 weeks.
    for (let n = 0; n < 10; n++) await makeBag({ group: 'A+', daysOld: 5 });
    for (let n = 0; n < 14; n++) await issued('A+', 1 + n);
    await makeBag({ group: 'A+', daysOld: 0, status: 'QUARANTINE' });
    // A bag the lab failed never reached the shelf, so it is not an arrival.
    const failed = await makeBag({ group: 'A+', daysOld: 6, status: 'DISCARDED' });
    await prisma.bloodUnit.update({ where: { id: failed.id }, data: { discardReason: 'FAILED_SCREENING' } });
    // Sent out before the four weeks began: not counted.
    await issued('A+', FORECAST_LOOKBACK_DAYS + 3);

    const res = await (await signIn('bank@test.local')).get('/api/forecast');
    expect(res.body.today).toBe(dayString(bankToday()));
    expect(res.body.rules).toMatchObject({ horizonDays: 14, lookbackDays: 28, warningDays: 7, lowStockUnits: LOW_STOCK_UNITS });
    const a = groupIn(res.body, 'A+');
    expect(a).toMatchObject({ available: 10, awaitingTests: 1, dailyUse: 0.5 });
    // Every tested bag given in the last four weeks counts as an arrival, wherever
    // it is now: the 10 on the shelf and the 14 that have since gone to hospitals.
    // The failed bag and the one sent out five weeks ago do not.
    expect(a.dailyIncoming).toBeCloseTo((10 + 14) / FORECAST_LOOKBACK_DAYS, 2);
    expect(a.points).toHaveLength(FORECAST_HORIZON_DAYS + 1);
    expect(a.points[0]).toEqual({ day: dayString(bankToday()), stock: 10 });
    expect(a.points[14]!.day).toBe(dayString(addDays(bankToday(), 14)));
    // Tomorrow: 10, less half a bag used, plus the lab's bag at 95%.
    expect(Math.abs(a.points[1]!.stock - (10 - 0.5 + EXPECTED_PASS_RATE))).toBeLessThan(0.06);
    expect(a.status).toBe('OK');
  });

  it('warns about a group that will run low within the week', async () => {
    // 9 bags of B+, and 2 a day have been going out: low (under 5) on the third day.
    for (let n = 0; n < 9; n++) await makeBag({ group: 'B+', daysOld: 40 - SHELF_LIFE_DAYS + 20 });
    for (let n = 0; n < 56; n++) await issued('B+', 1 + (n % 27));
    // The issued bags were all given more than four weeks ago, so nothing counts as arriving.
    await prisma.bloodUnit.updateMany({ where: { status: 'ISSUED' }, data: { collectedOn: addDays(bankToday(), -34) } });
    await prisma.bloodUnit.updateMany({ where: { status: 'AVAILABLE' }, data: { collectedOn: addDays(bankToday(), -30), expiresOn: addDays(bankToday(), 5 + 14) } });

    const res = await (await signIn('lab@test.local')).get('/api/forecast');
    const b = groupIn(res.body, 'B+');
    expect(b).toMatchObject({ available: 9, dailyUse: 2, dailyIncoming: 0, status: 'WARNING', lowIn: 3, outIn: 5 });
    expect(b.lowOn).toBe(dayString(addDays(bankToday(), 3)));
    expect(mostNeeded(res.body)).toContain('B+');
    // Groups with nothing in stock come first.
    expect(groupIn(res.body, 'O-').status).toBe('OUT');
    expect(mostNeeded(res.body).indexOf('O-')).toBeLessThan(mostNeeded(res.body).indexOf('B+'));
  });

  it('counts requests that are waiting, people signed up for drives, and donors who could be called', async () => {
    for (let n = 0; n < 6; n++) await makeBag({ group: 'O-', daysOld: 4 });
    // The people who gave those six bags gave four days ago, so they cannot be called again yet.
    await prisma.donor.updateMany({ data: { lastDonationAt: addDays(bankToday(), -4) } });
    const ward = await prisma.user.findUniqueOrThrow({ where: { email: 'ward-a@test.local' } });
    await prisma.bloodRequest.create({
      data: {
        hospitalId: ward.hospitalId!, requestedById: ward.id, patientRef: 'MR-1', bloodGroup: 'O-', unitsRequested: 4, urgency: 'URGENT',
        reason: 'SURGERY', neededBy: addDays(bankToday(), 2),
      },
    });
    const drive = await makeDrive({ inDays: 4 });
    const givers = [await makeDonorAccount({ group: 'O-' }), await makeDonorAccount({ group: 'O-' }), await makeDonorAccount({ group: 'A+' })];
    await prisma.driveSignup.createMany({ data: givers.map((g) => ({ driveId: drive.id, donorId: g.donor.id })) });
    // One more O- donor who gave last month and cannot be called yet.
    await makeDonorAccount({ group: 'O-', lastGaveDaysAgo: 30 });

    const res = await (await signIn('auditor@test.local')).get('/api/forecast');
    const o = groupIn(res.body, 'O-');
    expect(o).toMatchObject({ available: 6, pendingBags: 4, status: 'WARNING', lowIn: 2, donorsReady: 2 });
    const expected = 2 * DRIVE_SHOW_RATE * EXPECTED_PASS_RATE;
    expect(o.fromDrives).toBeCloseTo(expected, 1);
    // The six bags on the shelf were given in the last four weeks, so the average
    // day brings 6/28 of a bag, from the day after tomorrow.
    const perDay = 6 / FORECAST_LOOKBACK_DAYS;
    // The request takes 4 bags on day 2, and the drive's blood arrives on day 5.
    expect(Math.abs(o.points[2]!.stock - (6 - 4 + perDay))).toBeLessThan(0.06);
    expect(Math.abs(o.points[5]!.stock - (6 - 4 + 4 * perDay + expected))).toBeLessThan(0.06);
    expect(res.body.drives).toHaveLength(1);
    expect(res.body.drives[0]).toMatchObject({ organisation: 'Test College', signedUp: 3 });
    expect(res.body.drives[0].expectedBags).toBeCloseTo(3 * DRIVE_SHOW_RATE * EXPECTED_PASS_RATE, 1);
    // No donor is named in the forecast.
    expect(JSON.stringify(res.body)).not.toContain('Giver Number');
  });
});
