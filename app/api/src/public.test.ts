// Tests for the one part of the API that needs no login: the totals shown on
// the home page. Like the other test files, they need a throwaway PostgreSQL
// database in DATABASE_URL.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { publicSummary, SUMMARY_SECONDS } = await import('./routes/public.js');
const rules = await import('./lib/rules.js');
const app = createApp();

// A donor row with just enough in it to be counted. The values that would be
// encrypted in real use are placeholders: nothing here reads them back.
const donor = (n: number) => ({
  cnicHash: `public-test-${n}`,
  cnicEnc: 'x',
  fullName: `Private Person ${n}`,
  fatherNameEnc: 'x',
  dateOfBirthEnc: 'x',
  gender: 'F',
  bloodGroup: 'AB-',
  phoneEnc: 'x',
  city: 'Secretville',
  addressEnc: 'x',
});

beforeAll(async () => {
  await prisma.auditLog.deleteMany();
  await prisma.failedIdentityCheck.deleteMany();
  await prisma.donation.deleteMany();
  await prisma.donor.deleteMany();
  await prisma.user.deleteMany();
  await prisma.hospital.deleteMany();
  await prisma.hospital.create({ data: { name: 'Test General Hospital', city: 'Lahore' } });
  const first = await prisma.donor.create({ data: donor(1) });
  await prisma.donor.create({ data: donor(2) });
  await prisma.donation.create({
    data: { donorId: first.id, donatedAt: new Date('2026-06-01'), volumeMl: 450, hemoglobin: 13.9, location: 'Test camp' },
  });
  publicSummary.forget();
});

afterAll(async () => {
  await prisma.donation.deleteMany();
  await prisma.donor.deleteMany();
  await prisma.hospital.deleteMany();
  await prisma.$disconnect();
});

describe('public summary for the home page', () => {
  it('answers without a login and counts donors, donations and hospitals', async () => {
    const res = await request(app).get('/api/public/summary');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ donors: 2, donations: 1, hospitals: 1 });
    expect(Number.isNaN(Date.parse(res.body.countedAt))).toBe(false);
  });

  it('sends the same donation rules the server enforces', async () => {
    const res = await request(app).get('/api/public/summary');
    expect(res.body.rules).toEqual({
      minAge: rules.DONOR_MIN_AGE,
      maxAge: rules.DONOR_MAX_AGE,
      daysBetweenDonations: rules.MIN_DAYS_BETWEEN_DONATIONS,
      minHemoglobin: rules.MIN_HEMOGLOBIN,
      usualVolumeMl: rules.DONATION_VOLUME_ML.usual,
    });
  });

  it('gives away nothing about any one person', async () => {
    const res = await request(app).get('/api/public/summary');
    // Exactly these fields, so a later change cannot add one unnoticed.
    expect(Object.keys(res.body).sort()).toEqual(['countedAt', 'donations', 'donors', 'hospitals', 'rules']);
    const text = JSON.stringify(res.body);
    for (const secret of ['Private Person', 'Secretville', 'AB-', 'public-test', 'Test camp', 'Test General']) {
      expect(text).not.toContain(secret);
    }
  });

  it('lets browsers reuse the answer for a minute', async () => {
    const res = await request(app).get('/api/public/summary');
    expect(res.headers['cache-control']).toBe(`public, max-age=${SUMMARY_SECONDS}`);
  });

  it('reuses its own answer too, so many visitors cost one count', async () => {
    const before = await request(app).get('/api/public/summary');
    await prisma.donor.create({ data: donor(3) });

    const stillKept = await request(app).get('/api/public/summary');
    expect(stillKept.body.donors).toBe(before.body.donors);
    expect(stillKept.body.countedAt).toBe(before.body.countedAt);

    publicSummary.forget(); // what happens by itself after a minute
    const fresh = await request(app).get('/api/public/summary');
    expect(fresh.body.donors).toBe(before.body.donors + 1);
  });

  it('stays read-only: other methods are refused', async () => {
    const res = await request(app).post('/api/public/summary').send({ donors: 0 });
    expect(res.status).toBe(404);
  });
});
