// Tests for blood stock: a donation becomes a bag, the lab decides whether
// it is safe, bags are counted by group and expiry date, and each role sees
// only what it should. They need a throwaway PostgreSQL database in
// DATABASE_URL, and the ID service is a stand-in.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('./lib/nadra.js', async (original) => {
  const { withFakeNadra } = await import('./test-support/fakeNadra.js');
  return withFakeNadra(await original<typeof import('./lib/nadra.js')>());
});

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { addDays, bankToday, dayString } = await import('./lib/dates.js');
const { canGiveTo, supplyOrder } = await import('./lib/compatibility.js');
const { EXPIRY_WARNING_DAYS, LOW_STOCK_UNITS, SHELF_LIFE_DAYS } = await import('./lib/rules.js');
const { emptyDatabase, emptySupply } = await import('./test-support/db.js');
const { people } = await import('./test-support/fakeNadra.js');
const { makeBag, makeStaff, results, sessions } = await import('./test-support/supply.js');
const app = createApp();
const signIn = sessions(app);

const today = () => dayString(bankToday())!;
const daysAgo = (days: number) => dayString(addDays(bankToday(), -days))!;
const groupIn = (summary: { groups: { bloodGroup: string }[] }, group: string) =>
  summary.groups.find((g) => g.bloodGroup === group) as { bloodGroup: string; available: number; expiringSoon?: number; level: string };

beforeAll(async () => {
  await emptyDatabase();
  await makeStaff();
});

beforeEach(async () => {
  await emptySupply();
  await prisma.donor.deleteMany();
});

afterAll(async () => {
  await emptyDatabase();
  await prisma.$disconnect();
});

describe('the blood bank calendar', () => {
  it('follows the date in Pakistan, five hours ahead of the server clock', () => {
    expect(dayString(bankToday(new Date('2026-12-22T18:59:00Z')))).toBe('2026-12-22');
    // 19:00 UTC is midnight in Pakistan: the next day has begun there.
    expect(dayString(bankToday(new Date('2026-12-22T19:00:00Z')))).toBe('2026-12-23');
  });
});

describe('which blood is safe for whom', () => {
  it('follows the one rule: the donor carries no marker the patient lacks', () => {
    expect(canGiveTo('O-', 'AB+')).toBe(true);
    expect(canGiveTo('A+', 'A-')).toBe(false);
    expect(canGiveTo('B+', 'A+')).toBe(false);
    expect(canGiveTo('AB+', 'O+')).toBe(false);
  });

  it("uses the patient's own group first and keeps O negative for last", () => {
    expect(supplyOrder('O-')).toEqual(['O-']);
    const forAbPositive = supplyOrder('AB+');
    expect(forAbPositive[0]).toBe('AB+');
    expect(forAbPositive.at(-1)).toBe('O-');
    expect(forAbPositive).toHaveLength(8);
    expect(supplyOrder('A+')).toEqual(['A+', 'A-', 'O+', 'O-']);
  });
});

describe('a donation becomes a bag', () => {
  async function registerDonor() {
    const bank = await signIn('bank@test.local');
    const res = await bank.post('/api/donors').send({ cnic: people.adult.cnic, bloodGroup: 'B+', phone: '0300-1234567' });
    expect(res.status).toBe(201);
    return { bank, donorId: res.body.id as string };
  }

  it('puts the bag in quarantine, numbered like the donation and dated 35 days ahead', async () => {
    const { bank, donorId } = await registerDonor();
    const donation = await bank.post(`/api/donors/${donorId}/donations`).send({ donatedAt: today(), volumeMl: 450, hemoglobin: 14, location: 'Test bank' });
    expect(donation.status).toBe(201);
    expect(donation.body.inStock).toBe(true);

    const unit = await prisma.bloodUnit.findUniqueOrThrow({ where: { bagNumber: donation.body.bagNumber } });
    expect(unit.status).toBe('QUARANTINE');
    expect(unit.bloodGroup).toBe('B+');
    expect(dayString(unit.expiresOn)).toBe(dayString(addDays(bankToday(), SHELF_LIFE_DAYS)));

    // Staff can follow the bag from the donor's record.
    const donor = await bank.get(`/api/donors/${donorId}`);
    expect(donor.body.donations[0].unit).toEqual({ id: unit.id, status: 'QUARANTINE' });
  });

  it('does not count an untested bag as stock', async () => {
    const { bank, donorId } = await registerDonor();
    await bank.post(`/api/donors/${donorId}/donations`).send({ donatedAt: today(), volumeMl: 450, location: 'Test bank' });
    const summary = await bank.get('/api/stock/summary');
    expect(groupIn(summary.body, 'B+').available).toBe(0);
    expect(summary.body.totals).toMatchObject({ available: 0, awaitingTests: 1 });
  });

  it('makes no bag for an old paper record that is already past its shelf life', async () => {
    const { bank, donorId } = await registerDonor();
    const donation = await bank.post(`/api/donors/${donorId}/donations`).send({ donatedAt: daysAgo(SHELF_LIFE_DAYS + 1), volumeMl: 450, location: 'Old camp' });
    expect(donation.status).toBe(201);
    expect(donation.body.inStock).toBe(false);
    expect(await prisma.bloodUnit.count()).toBe(0);
  });

  it("keeps a donor's own view free of where the bag went", async () => {
    // The donor's account screen must not become a way to learn a test result.
    const { donationView } = await import('./lib/donorRecord.js');
    const bag = await makeBag({ status: 'DISCARDED' });
    const donation = await prisma.donation.findUniqueOrThrow({ where: { id: bag.donationId }, include: { unit: true } });
    expect(donationView(donation)).not.toHaveProperty('unit');
  });
});

describe('the lab tests a bag', () => {
  it('lets only the lab and the administrator record results', async () => {
    const bag = await makeBag({ status: 'QUARANTINE' });
    const body = { bloodGroup: 'O+', results: results() };
    for (const email of ['bank@test.local', 'auditor@test.local', 'ward-a@test.local', 'donor@test.local']) {
      const res = await (await signIn(email)).post(`/api/stock/units/${bag.id}/test`).send(body);
      expect(res.status, email).toBe(403);
    }
    expect((await request(app).post(`/api/stock/units/${bag.id}/test`).send(body)).status).toBe(401);
    expect((await prisma.bloodUnit.findUniqueOrThrow({ where: { id: bag.id } })).status).toBe('QUARANTINE');
  });

  it('needs a result for every one of the five tests', async () => {
    const bag = await makeBag({ status: 'QUARANTINE' });
    const lab = await signIn('lab@test.local');
    const { MALARIA: _left_out, ...four } = results();
    const res = await lab.post(`/api/stock/units/${bag.id}/test`).send({ bloodGroup: 'O+', results: four });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Choose a result for every test');
  });

  it('releases a bag to stock when every test is clear', async () => {
    const bag = await makeBag({ status: 'QUARANTINE', group: 'A+' });
    const lab = await signIn('lab@test.local');
    const res = await lab.post(`/api/stock/units/${bag.id}/test`).send({ bloodGroup: 'A+', results: results() });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('AVAILABLE');
    expect(res.body.screening).toMatchObject({ outcome: 'CLEAR', testedBy: 'lab' });
    const summary = await lab.get('/api/stock/summary');
    expect(groupIn(summary.body, 'A+').available).toBe(1);
  });

  it('removes a bag when a test reacts, and it never reaches stock', async () => {
    const bag = await makeBag({ status: 'QUARANTINE', group: 'A+' });
    const lab = await signIn('lab@test.local');
    const res = await lab.post(`/api/stock/units/${bag.id}/test`).send({ bloodGroup: 'A+', results: results('HCV') });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'DISCARDED', discardReason: 'FAILED_SCREENING' });
    expect(res.body.screening.results).toMatchObject({ HCV: 'REACTIVE', HIV: 'NON_REACTIVE' });
    expect(groupIn((await lab.get('/api/stock/summary')).body, 'A+').available).toBe(0);
  });

  it('tells which test reacted only to the lab and the administrator', async () => {
    const bag = await makeBag({ status: 'QUARANTINE' });
    await (await signIn('lab@test.local')).post(`/api/stock/units/${bag.id}/test`).send({ bloodGroup: 'O+', results: results('HIV') });

    for (const email of ['bank@test.local', 'auditor@test.local']) {
      const res = await (await signIn(email)).get(`/api/stock/units/${bag.id}`);
      expect(res.status).toBe(200);
      expect(res.body.screening).toMatchObject({ outcome: 'REACTIVE', results: null });
      expect(JSON.stringify(res.body)).not.toContain('HIV');
    }
    const admin = await (await signIn('admin@test.local')).get(`/api/stock/units/${bag.id}`);
    expect(admin.body.screening.results.HIV).toBe('REACTIVE');
  });

  it('keeps the result encrypted in the database and out of the audit log', async () => {
    const bag = await makeBag({ status: 'QUARANTINE' });
    await (await signIn('lab@test.local')).post(`/api/stock/units/${bag.id}/test`).send({ bloodGroup: 'O+', results: results('SYPHILIS') });
    const stored = await prisma.bloodUnit.findUniqueOrThrow({ where: { id: bag.id } });
    expect(stored.screeningEnc).toMatch(/^v1\./);
    expect(stored.screeningEnc).not.toContain('SYPHILIS');
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'TEST_RECORDED', entityId: bag.id } });
    expect(log.detail).toBe('not clear, removed');
  });

  it('logs each time somebody reads test results', async () => {
    const bag = await makeBag();
    const before = await prisma.auditLog.count({ where: { action: 'VIEW', entity: 'BloodUnit', entityId: bag.id } });
    await (await signIn('lab@test.local')).get(`/api/stock/units/${bag.id}`);
    await (await signIn('bank@test.local')).get(`/api/stock/units/${bag.id}`); // sees no results, so nothing to log
    expect(await prisma.auditLog.count({ where: { action: 'VIEW', entity: 'BloodUnit', entityId: bag.id } })).toBe(before + 1);
  });

  it('refuses to test the same bag twice', async () => {
    const bag = await makeBag({ status: 'QUARANTINE' });
    const lab = await signIn('lab@test.local');
    const body = { bloodGroup: 'O+', results: results() };
    expect((await lab.post(`/api/stock/units/${bag.id}/test`).send(body)).status).toBe(200);
    const again = await lab.post(`/api/stock/units/${bag.id}/test`).send({ bloodGroup: 'O+', results: results('HIV') });
    expect(again.status).toBe(409);
    expect((await prisma.bloodUnit.findUniqueOrThrow({ where: { id: bag.id } })).status).toBe('AVAILABLE');
  });

  it('lets one of two people saving at the same moment win, not both', async () => {
    const bag = await makeBag({ status: 'QUARANTINE' });
    const [lab, admin] = [await signIn('lab@test.local'), await signIn('admin@test.local')];
    const body = { bloodGroup: 'O+', results: results() };
    const answers = await Promise.all([
      lab.post(`/api/stock/units/${bag.id}/test`).send(body),
      admin.post(`/api/stock/units/${bag.id}/test`).send(body),
    ]);
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
  });

  it('asks for confirmation before changing the blood group on record, then corrects the donor too', async () => {
    const bag = await makeBag({ status: 'QUARANTINE', group: 'B+' });
    const lab = await signIn('lab@test.local');
    const first = await lab.post(`/api/stock/units/${bag.id}/test`).send({ bloodGroup: 'O+', results: results() });
    expect(first.status).toBe(409);
    expect(first.body.needsConfirmation).toBe(true);
    expect((await prisma.bloodUnit.findUniqueOrThrow({ where: { id: bag.id } })).status).toBe('QUARANTINE');

    const second = await lab.post(`/api/stock/units/${bag.id}/test`).send({ bloodGroup: 'O+', results: results(), confirmGroupChange: true });
    expect(second.status).toBe(200);
    expect(second.body.bloodGroup).toBe('O+');
    const donation = await prisma.donation.findUniqueOrThrow({ where: { id: bag.donationId }, include: { donor: true } });
    expect(donation.donor.bloodGroup).toBe('O+');
    expect(await prisma.auditLog.count({ where: { action: 'BLOOD_GROUP_CORRECTED', entityId: donation.donorId } })).toBe(1);
  });

  it('will not release a bag that ran out of date while waiting for its tests', async () => {
    const bag = await makeBag({ status: 'QUARANTINE', daysOld: SHELF_LIFE_DAYS + 1 });
    const res = await (await signIn('lab@test.local')).post(`/api/stock/units/${bag.id}/test`).send({ bloodGroup: 'O+', results: results() });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/past its expiry date/);
  });
});

describe('counting stock by group and expiry date', () => {
  it('stops counting a bag the day after its last day, with no clean-up job', async () => {
    await makeBag({ group: 'AB+', daysOld: SHELF_LIFE_DAYS }); // today is its last day
    const expired = await makeBag({ group: 'AB+', daysOld: SHELF_LIFE_DAYS + 1 });
    const bank = await signIn('bank@test.local');

    const summary = await bank.get('/api/stock/summary');
    expect(groupIn(summary.body, 'AB+')).toMatchObject({ available: 1, expiringSoon: 1 });
    expect(summary.body.totals.expired).toBe(1);

    const list = await bank.get('/api/stock/units').query({ view: 'expired' });
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ id: expired.id, expired: true, daysLeft: -1 });
    const available = await bank.get('/api/stock/units').query({ view: 'available' });
    expect(available.body.items.map((u: { daysLeft: number }) => u.daysLeft)).toEqual([0]);
  });

  it('flags the bags to use first', async () => {
    await makeBag({ daysOld: SHELF_LIFE_DAYS - EXPIRY_WARNING_DAYS }); // exactly a week left
    await makeBag({ daysOld: SHELF_LIFE_DAYS - EXPIRY_WARNING_DAYS - 1 }); // a day more than that
    const bank = await signIn('bank@test.local');
    expect(groupIn((await bank.get('/api/stock/summary')).body, 'O+')).toMatchObject({ available: 2, expiringSoon: 1 });
    expect((await bank.get('/api/stock/units').query({ view: 'expiring' })).body.total).toBe(1);
  });

  it('lists the bag closest to its expiry date first', async () => {
    const fresh = await makeBag({ daysOld: 2 });
    const old = await makeBag({ daysOld: 30 });
    const middle = await makeBag({ daysOld: 10 });
    const list = await (await signIn('auditor@test.local')).get('/api/stock/units');
    expect(list.body.items.map((u: { id: string }) => u.id)).toEqual([old.id, middle.id, fresh.id]);
  });

  it('says when a group is running low or has run out', async () => {
    for (let i = 0; i < LOW_STOCK_UNITS; i++) await makeBag({ group: 'O+' });
    await makeBag({ group: 'A-' });
    const summary = (await (await signIn('bank@test.local')).get('/api/stock/summary')).body;
    expect(groupIn(summary, 'O+').level).toBe('OK');
    expect(groupIn(summary, 'A-').level).toBe('LOW');
    expect(groupIn(summary, 'AB-').level).toBe('OUT');
    expect(summary.rules).toEqual({ shelfLifeDays: SHELF_LIFE_DAYS, expiryWarningDays: EXPIRY_WARNING_DAYS, lowStockUnits: LOW_STOCK_UNITS });
  });

  it('does not count reserved, issued or removed bags as stock', async () => {
    await makeBag({ status: 'RESERVED' });
    await makeBag({ status: 'ISSUED' });
    await makeBag({ status: 'DISCARDED' });
    await makeBag({ status: 'QUARANTINE' });
    const summary = (await (await signIn('bank@test.local')).get('/api/stock/summary')).body;
    expect(groupIn(summary, 'O+').available).toBe(0);
    expect(summary.totals).toMatchObject({ available: 0, reserved: 1, awaitingTests: 1 });
  });

  it('filters by blood group and finds a bag by part of its number', async () => {
    const wanted = await makeBag({ group: 'B-' });
    await makeBag({ group: 'O+' });
    const bank = await signIn('bank@test.local');
    const byGroup = await bank.get('/api/stock/units').query({ bloodGroup: 'B-' });
    expect(byGroup.body.items.map((u: { id: string }) => u.id)).toEqual([wanted.id]);
    const byNumber = await bank.get('/api/stock/units').query({ view: 'all', search: wanted.bagNumber.slice(-6).toLowerCase() });
    expect(byNumber.body.items.map((u: { id: string }) => u.id)).toEqual([wanted.id]);
  });

  it('treats SQL typed into the search box as plain text', async () => {
    await makeBag();
    const res = await (await signIn('bank@test.local')).get('/api/stock/units').query({ view: 'all', search: "' OR '1'='1" });
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
  });

  it('refuses a list option it does not know', async () => {
    const res = await (await signIn('bank@test.local')).get('/api/stock/units').query({ view: 'everything' });
    expect(res.status).toBe(400);
  });
});

describe('who may see the stock', () => {
  it('shows a hospital how much of each group there is, and nothing about any one bag', async () => {
    const bag = await makeBag({ group: 'O-' });
    const ward = await signIn('ward-a@test.local');
    const summary = await ward.get('/api/stock/summary');
    expect(summary.status).toBe(200);
    expect(groupIn(summary.body, 'O-')).toEqual({ bloodGroup: 'O-', available: 1, level: 'LOW' });
    expect(summary.body.totals).toBeUndefined();
    expect((await ward.get('/api/stock/units')).status).toBe(403);
    expect((await ward.get(`/api/stock/units/${bag.id}`)).status).toBe(403);
  });

  it('keeps donors and visitors out altogether', async () => {
    const bag = await makeBag();
    const donor = await signIn('donor@test.local');
    for (const path of ['/api/stock/summary', '/api/stock/units', `/api/stock/units/${bag.id}`]) {
      expect((await donor.get(path)).status, path).toBe(403);
      expect((await request(app).get(path)).status, path).toBe(401);
    }
  });

  it('shows staff the donor behind a bag, so a bag can always be traced', async () => {
    const bag = await makeBag();
    const res = await (await signIn('auditor@test.local')).get(`/api/stock/units/${bag.id}`);
    expect(res.body.donor.fullName).toMatch(/^Donor Number/);
    expect((await (await signIn('bank@test.local')).get('/api/stock/units/no-such-bag')).status).toBe(404);
  });
});

describe('removing a bag', () => {
  it('lets blood bank staff remove an expired bag, and records who did', async () => {
    const bag = await makeBag({ daysOld: SHELF_LIFE_DAYS + 3 });
    const res = await (await signIn('bank@test.local')).post(`/api/stock/units/${bag.id}/discard`).send({ reason: 'EXPIRED' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'DISCARDED', discardReason: 'EXPIRED', discardedBy: 'bank' });
    expect(await prisma.auditLog.count({ where: { action: 'DISCARD', entityId: bag.id } })).toBe(1);
  });

  it('will not call a bag expired while it is still in date', async () => {
    const bag = await makeBag({ daysOld: 3 });
    const res = await (await signIn('bank@test.local')).post(`/api/stock/units/${bag.id}/discard`).send({ reason: 'EXPIRED' });
    expect(res.status).toBe(422);
  });

  it('asks for a few words when the reason is "other"', async () => {
    const bag = await makeBag();
    const bank = await signIn('bank@test.local');
    expect((await bank.post(`/api/stock/units/${bag.id}/discard`).send({ reason: 'OTHER' })).status).toBe(400);
    expect((await bank.post(`/api/stock/units/${bag.id}/discard`).send({ reason: 'DUSTY' })).status).toBe(400);
    const res = await bank.post(`/api/stock/units/${bag.id}/discard`).send({ reason: 'OTHER', note: 'Fridge 2 was left open overnight' });
    expect(res.status).toBe(200);
    expect(res.body.discardNote).toBe('Fridge 2 was left open overnight');
  });

  it('is not open to the lab, auditors or hospitals', async () => {
    const bag = await makeBag();
    for (const email of ['lab@test.local', 'auditor@test.local', 'ward-a@test.local']) {
      const res = await (await signIn(email)).post(`/api/stock/units/${bag.id}/discard`).send({ reason: 'DAMAGED' });
      expect(res.status, email).toBe(403);
    }
  });

  it('protects a bag that is reserved, already sent, or already removed', async () => {
    const bank = await signIn('bank@test.local');
    for (const [status, message] of [['RESERVED', /reserved for a hospital request/], ['ISSUED', /already been sent/], ['DISCARDED', /already been removed/]] as const) {
      const bag = await makeBag({ status });
      const res = await bank.post(`/api/stock/units/${bag.id}/discard`).send({ reason: 'DAMAGED' });
      expect(res.status, status).toBe(409);
      expect(res.body.error).toMatch(message);
    }
  });
});
