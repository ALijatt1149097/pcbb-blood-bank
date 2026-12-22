// Tests for open sign-up: the site setting (SIGNUP_ID_CHECK=open) with which
// a new person is not checked with the ID service. Their account is made
// from what they typed. Needs a throwaway PostgreSQL database in
// DATABASE_URL, like the other API tests.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('./lib/nadra.js', async (original) => {
  const { withFakeNadra } = await import('./test-support/fakeNadra.js');
  return withFakeNadra(await original<typeof import('./lib/nadra.js')>());
});

const { createApp } = await import('./app.js');
const { config } = await import('./config.js');
const { prisma } = await import('./lib/prisma.js');
const { cnicFingerprint } = await import('./lib/pii.js');
const { newDonorData } = await import('./lib/donorRecord.js');
const { siteSettings } = await import('./lib/settings.js');
const { card, people } = await import('./test-support/fakeNadra.js');
const { emptyDatabase } = await import('./test-support/db.js');
const app = createApp();

const GOOD_PASSWORD = 'river-Stone-2026';
let addressCounter = 0;
const freshAddress = () => `10.9.${addressCounter++ & 255}.7`;
const post = (path: string, body: object, client: { post: (path: string) => request.Test } = request(app)) =>
  client.post(path).set('X-Forwarded-For', freshAddress()).send(body);

// Nobody at the stand-in ID service holds this CNIC.
const STRANGER = { cnic: '31104-4203625-1', dateOfBirth: '1999-08-14', cnicIssueDate: '2018-09-11' };
const typed = { fullName: 'Ayesha Tariq', gender: 'F', city: 'Multan' };
const signUp = (extra: object = {}) =>
  post('/api/auth/register', { ...STRANGER, ...typed, email: 'ayesha@example.test', password: GOOD_PASSWORD, phone: '0307-1148121', ...extra });

beforeAll(async () => {
  await emptyDatabase();
  siteSettings.forget();
});
afterAll(async () => {
  config.idCheck = 'nadra';
  await prisma.$disconnect();
});

describe('with the ID service check (the default)', () => {
  it('still refuses a person the ID service does not know, whatever they type', async () => {
    config.idCheck = 'nadra';
    const res = await signUp();
    expect(res.status).toBe(422);
    expect(await prisma.user.count()).toBe(0);
  });

  it('tells the web app which way the site runs', async () => {
    const res = await request(app).get('/api/public/site');
    expect(res.body.idCheck).toBe('nadra');
  });
});

describe('open sign-up', () => {
  beforeAll(() => {
    config.idCheck = 'open';
  });

  it('tells the web app to ask for name, gender and city', async () => {
    const res = await request(app).get('/api/public/site');
    expect(res.body.idCheck).toBe('open');
  });

  it('needs the name, gender and city', async () => {
    for (const missing of ['fullName', 'gender', 'city'] as const) {
      const res = await signUp({ [missing]: undefined });
      expect(res.status).toBe(400);
    }
    expect((await signUp({ fullName: '<script>' })).status).toBe(400);
    expect((await signUp({ cnicIssueDate: '1990-01-01' })).status).toBe(400);
    expect(await prisma.user.count()).toBe(0);
  });

  it('creates the account from what the person typed, marked as not verified', async () => {
    const res = await signUp();
    expect(res.status).toBe(201);
    expect(res.body.user.fullName).toBe('Ayesha Tariq');
    expect(res.body.user.nadraVerified).toBe(false);
    expect(res.body.recoveryCode).toBeTruthy();
    const donor = await prisma.donor.findUniqueOrThrow({ where: { cnicHash: cnicFingerprint(STRANGER.cnic) } });
    expect(donor).toMatchObject({ fullName: 'Ayesha Tariq', gender: 'F', city: 'Multan', nadraVerified: false });
    // The personal details are stored encrypted, like everybody's.
    expect(donor.cnicEnc).not.toContain(STRANGER.cnic);
    expect(donor.cnicIssueDateEnc).toBeTruthy();
    expect(donor.cnicIssueDateEnc).not.toContain(STRANGER.cnicIssueDate);
    const log = await prisma.auditLog.findFirst({ where: { action: 'REGISTER' }, orderBy: { createdAt: 'desc' } });
    expect(log?.detail).toMatch(/Open sign-up/);
  });

  it('still allows one account per CNIC', async () => {
    const res = await signUp({ email: 'second@example.test', fullName: 'Somebody Else' });
    expect(res.status).toBe(409);
    expect(await prisma.user.count()).toBe(1);
  });

  it('lets that person set a new password with the same card details and the recovery code', async () => {
    const first = await prisma.user.findFirstOrThrow();
    // A fresh person, so the recovery code is known to this test.
    const other = { cnic: '31104-1111111-3', dateOfBirth: '1995-01-02', cnicIssueDate: '2015-03-04' };
    const made = await signUp({ ...other, email: 'omar@example.test', fullName: 'Omar Khan', gender: 'M' });
    expect(made.status).toBe(201);
    const wrongDate = await post('/api/auth/recover/password', {
      ...other, cnicIssueDate: '2015-03-05', code: made.body.recoveryCode, newPassword: 'meadow-Lantern-77',
    });
    expect(wrongDate.status).toBe(422);
    const reset = await post('/api/auth/recover/password', { ...other, code: made.body.recoveryCode, newPassword: 'meadow-Lantern-77' });
    expect(reset.status).toBe(200);
    const login = await post('/api/auth/login', { email: 'omar@example.test', password: 'meadow-Lantern-77' });
    expect(login.status).toBe(200);
    expect(first.email).toBe('ayesha@example.test');
  });

  it('does not hand a blood record made by staff to whoever types its CNIC', async () => {
    // Staff registered this person in the bank, from the ID service record.
    const sana = people.sana;
    await prisma.donor.create({ data: newDonorData(sana, '0300-1111111', 'A+') });
    const guess = await signUp({ cnic: sana.cnic, email: 'thief@example.test', fullName: 'Not Sana' });
    expect(guess.status).toBe(422);
    // The real holder, with the real card, gets in, under the name on record.
    const real = await post('/api/auth/register', {
      ...card(sana), ...typed, email: 'sana@example.test', password: GOOD_PASSWORD, phone: '0300-1111111',
    });
    expect(real.status).toBe(201);
    expect(real.body.user.fullName).toBe(sana.fullName);
    expect(real.body.user.nadraVerified).toBe(true);
  });

  it('lets a person who signed up this way post an appeal', async () => {
    const agent = request.agent(app);
    const login = await post('/api/auth/login', { email: 'ayesha@example.test', password: GOOD_PASSWORD }, agent);
    expect(login.status).toBe(200);
    const options = await agent.get('/api/appeals/options');
    expect(options.status).toBe(200);
    expect(JSON.stringify(options.body)).not.toMatch(/Only accounts whose identity was checked/);
  });
});
