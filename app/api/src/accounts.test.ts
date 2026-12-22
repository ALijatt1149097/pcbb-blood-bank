// Tests for creating an account, getting back into one, donation records and
// the protection of personal data. Like api.test.ts they need a throwaway
// PostgreSQL database in DATABASE_URL, and the ID service is a stand-in.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import type { Citizen } from './lib/nadra.js';

vi.mock('./lib/nadra.js', async (original) => {
  const { withFakeNadra } = await import('./test-support/fakeNadra.js');
  return withFakeNadra(await original<typeof import('./lib/nadra.js')>());
});

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { cnicFingerprint, decrypt, encrypt, fingerprint } = await import('./lib/pii.js');
const { passwordProblem } = await import('./lib/credentials.js');
const { card, people } = await import('./test-support/fakeNadra.js');
const app = createApp();

const STAFF_PASSWORD = 'Correct-Horse-42';
const GOOD_PASSWORD = 'river-Stone-2026';
const NOT_VERIFIED = /could not verify these details with NADRA/;
const NO_MATCH = /do not match our records/;

// The API limits attempts per internet address. Each call here arrives from
// its own made-up address (as our proxy would report it), so the tests check
// one rule at a time. The per-address limit has its own test in api.test.ts.
let addressCounter = 0;
const freshAddress = () => `10.${(addressCounter >> 8) & 255}.${addressCounter++ & 255}.7`;
const post = (path: string, body: object, client: { post: (path: string) => request.Test } = request(app)) =>
  client.post(path).set('X-Forwarded-For', freshAddress()).send(body);

const emailOf = (c: Citizen) => `${c.fullName.split(' ')[0]!.toLowerCase()}@example.test`;
const registration = (c: Citizen, extra: object = {}) => ({
  ...card(c),
  email: emailOf(c),
  password: GOOD_PASSWORD,
  phone: '0300-1234567',
  ...extra,
});

/** Signs in and returns a client that keeps the session cookie. */
async function signIn(email: string, password: string) {
  const agent = request.agent(app);
  const res = await post('/api/auth/login', { email, password }, agent);
  expect(res.status).toBe(200);
  return agent;
}

const recoveryCodes = new Map<string, string>();
/** Creates an account for a citizen and remembers the recovery code it was given. */
async function register(c: Citizen, extra: object = {}) {
  const res = await post('/api/auth/register', registration(c, extra));
  if (res.status === 201) recoveryCodes.set(c.cnic, res.body.recoveryCode);
  return res;
}

beforeAll(async () => {
  await prisma.auditLog.deleteMany();
  await prisma.failedIdentityCheck.deleteMany();
  await prisma.donation.deleteMany();
  await prisma.donor.deleteMany();
  await prisma.user.deleteMany();
  const passwordHash = await bcrypt.hash(STAFF_PASSWORD, 4);
  await prisma.user.createMany({
    data: [
      { email: 'bank@test.local', fullName: 'Bank', role: 'BANK_STAFF', passwordHash },
      { email: 'auditor@test.local', fullName: 'Auditor', role: 'AUDITOR', passwordHash },
    ],
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('creating an account', () => {
  it('refuses a person the ID service does not know', async () => {
    const res = await post('/api/auth/register', {
      cnic: '35202-0000000-0', dateOfBirth: '1990-01-01', cnicIssueDate: '2020-01-01',
      email: 'ghost@example.test', password: GOOD_PASSWORD, phone: '0300-1234567',
    });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(NOT_VERIFIED);
    expect(await prisma.user.count({ where: { email: 'ghost@example.test' } })).toBe(0);
  });

  it('refuses a real CNIC when the card details are wrong, with the same message', async () => {
    const wrongIssue = await post('/api/auth/register', registration(people.adult, { cnicIssueDate: '2020-01-16' }));
    const wrongBirth = await post('/api/auth/register', registration(people.adult, { dateOfBirth: '1990-05-06' }));
    for (const res of [wrongIssue, wrongBirth]) {
      expect(res.status).toBe(422);
      expect(res.body.error).toMatch(NOT_VERIFIED);
      // Nothing about the real person comes back.
      expect(JSON.stringify(res.body)).not.toContain('Test Adult');
    }
  });

  it('refuses a person whose record is blocked', async () => {
    const res = await register(people.blocked);
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(NOT_VERIFIED);
  });

  it('refuses weak passwords', async () => {
    const tooShort = await register(people.adult, { password: 'abc123' });
    const tooCommon = await register(people.adult, { password: 'password123' });
    const noNumber = await register(people.adult, { password: 'onlyletterspassword' });
    const hasName = await register(people.adult, { password: 'adult-Secret-77' });
    for (const res of [tooShort, tooCommon, noNumber, hasName]) expect(res.status).toBe(400);
    expect(tooShort.body.error).toMatch(/at least 10 characters/);
    expect(tooCommon.body.error).toMatch(/too common/);
    expect(hasName.body.error).toMatch(/name, email or CNIC/);
  });

  it('rejects badly formed details before asking the ID service', async () => {
    const badCnic = await register(people.adult, { cnic: '12345' });
    const badDate = await register(people.adult, { dateOfBirth: '1990-02-31' });
    const badEmail = await register(people.adult, { email: 'not-an-email' });
    const badPhone = await register(people.adult, { phone: '12345' });
    for (const res of [badCnic, badDate, badEmail, badPhone]) expect(res.status).toBe(400);
    expect(await prisma.failedIdentityCheck.count({ where: { cnicHash: cnicFingerprint(people.adult.cnic) } })).toBe(2);
  });

  it('creates the account when the ID service confirms the person', async () => {
    const res = await register(people.adult, { fullName: 'Made Up Name', role: 'SUPER_ADMIN', bloodGroup: 'A+' });
    expect(res.status).toBe(201);
    // Name and role come from the server, never from what the form sent.
    expect(res.body.user).toMatchObject({ fullName: 'Test Adult', role: 'DONOR', nadraVerified: true });
    expect(res.body.recoveryCode).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
    expect(String(res.headers['set-cookie'])).toMatch(/pcbb_session=.*HttpOnly/);
    // The answer holds no password hash and none of the person's ID details.
    const text = JSON.stringify(res.body);
    for (const secret of ['passwordHash', 'Model Town', 'Test Father', people.adult.cnic]) expect(text).not.toContain(secret);

    const user = await prisma.user.findUniqueOrThrow({ where: { email: emailOf(people.adult) }, include: { donor: true } });
    expect(user.cnicHash).toBe(cnicFingerprint(people.adult.cnic));
    expect(user.passwordHash).not.toContain(GOOD_PASSWORD);
    expect(user.recoveryCodeHash).not.toBe(res.body.recoveryCode);
    // A blood record for the same CNIC now belongs to the account.
    expect(user.donor).toMatchObject({ cnicHash: user.cnicHash, fullName: 'Test Adult', bloodGroup: 'A+', nadraVerified: true });
    // A successful check wipes the earlier failed attempts for this CNIC.
    expect(await prisma.failedIdentityCheck.count({ where: { cnicHash: user.cnicHash! } })).toBe(0);
  });

  it('allows only one account per CNIC', async () => {
    const res = await register(people.adult, { email: 'second-try@example.test' });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/already exists for this CNIC/);
    expect(await prisma.user.count({ where: { cnicHash: cnicFingerprint(people.adult.cnic) } })).toBe(1);
  });

  it('does not say that a CNIC has an account unless the card details were proven', async () => {
    const res = await register(people.adult, { email: 'snoop@example.test', cnicIssueDate: '2001-01-01' });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(NOT_VERIFIED);
  });

  it('gives one account when two requests for the same CNIC arrive together', async () => {
    const [a, b] = await Promise.all([
      register(people.racer, { email: 'racer-a@example.test' }),
      register(people.racer, { email: 'racer-b@example.test' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await prisma.user.count({ where: { cnicHash: cnicFingerprint(people.racer.cnic) } })).toBe(1);
    expect(await prisma.donor.count({ where: { cnicHash: cnicFingerprint(people.racer.cnic) } })).toBe(1);
  });

  it('refuses an email that another account already uses', async () => {
    const res = await register(people.sana, { email: emailOf(people.adult) });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/email is already used/);
  });

  it('attaches the account to a blood record that staff made earlier', async () => {
    const bank = await signIn('bank@test.local', STAFF_PASSWORD);
    const made = await bank.post('/api/donors').send({ cnic: people.sana.cnic, bloodGroup: 'O-', phone: '0301-7654321' });
    expect(made.status).toBe(201);

    const res = await register(people.sana, { bloodGroup: 'B+' });
    expect(res.status).toBe(201);
    const donors = await prisma.donor.findMany({ where: { cnicHash: cnicFingerprint(people.sana.cnic) } });
    expect(donors).toHaveLength(1);
    expect(donors[0]!.userId).toBe(res.body.user.id);
    expect(donors[0]!.bloodGroup).toBe('O-'); // the group staff recorded wins over the one the person typed
  });

  it('lets the new account sign in and see only its own record', async () => {
    const adult = await signIn(emailOf(people.adult), GOOD_PASSWORD);
    const mine = await adult.get('/api/account');
    expect(mine.status).toBe(200);
    expect(mine.body.user).toMatchObject({ role: 'DONOR', cnic: '35202-*******-1', nadraVerified: true });
    expect(mine.body.donor).toMatchObject({ fullName: 'Test Adult', cnic: '35202-*******-1', phone: '0300-1234567' });
    // A donor account is not staff: the registry of other people stays closed.
    expect((await adult.get('/api/donors')).status).toBe(403);
    const other = await prisma.donor.findFirstOrThrow({ where: { cnicHash: cnicFingerprint(people.sana.cnic) } });
    expect((await adult.get(`/api/donors/${other.id}`)).status).toBe(403);
  });
});

describe('guess limit per CNIC', () => {
  it('stops answering for a CNIC after 5 failed checks, even from different addresses', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await register(people.target, { cnicIssueDate: `2020-10-${11 + i}` });
      expect(res.status).toBe(422);
    }
    // The sixth try has the right details, and is still refused for now.
    const res = await register(people.target);
    expect(res.status).toBe(429);
    expect(await prisma.user.count({ where: { cnicHash: cnicFingerprint(people.target.cnic) } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: 'IDENTITY_CHECK_BLOCKED' } })).toBe(1);
  });
});

describe('getting back into an account', () => {
  beforeAll(async () => {
    expect((await register(people.bilal)).status).toBe(201);
  });

  it('refuses a password reset with a wrong recovery code or wrong card details, with one message', async () => {
    const code = recoveryCodes.get(people.bilal.cnic)!;
    const wrongCode = await post('/api/auth/recover/password', { ...card(people.bilal), code: 'AAAAA-BBBBB-CCCCC-DDDDD', newPassword: 'fresh-Start-9000' });
    const wrongCard = await post('/api/auth/recover/password', { ...card(people.bilal), cnicIssueDate: '2021-02-04', code, newPassword: 'fresh-Start-9000' });
    const noAccount = await post('/api/auth/recover/password', { ...card(people.hira), code, newPassword: 'fresh-Start-9000' });
    for (const res of [wrongCode, wrongCard, noAccount]) {
      expect(res.status).toBe(422);
      expect(res.body.error).toMatch(NO_MATCH);
    }
    expect(wrongCode.body).toEqual(wrongCard.body);
    expect(wrongCode.body).toEqual(noAccount.body);
  });

  it('resets the password with the recovery code and signs out old sessions', async () => {
    const before = await signIn(emailOf(people.bilal), GOOD_PASSWORD);
    const code = recoveryCodes.get(people.bilal.cnic)!;

    // Typed in lower case and without dashes, as people do.
    const res = await post('/api/auth/recover/password', {
      ...card(people.bilal), code: code.toLowerCase().replaceAll('-', ' '), newPassword: 'fresh-Start-9000',
    });
    expect(res.status).toBe(200);
    expect(res.body.recoveryCode).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
    expect(res.body.recoveryCode).not.toBe(code);

    // The session from before the reset is dead, the old password too.
    expect((await before.get('/api/auth/me')).status).toBe(401);
    expect((await post('/api/auth/login', { email: emailOf(people.bilal), password: GOOD_PASSWORD })).status).toBe(401);
    await signIn(emailOf(people.bilal), 'fresh-Start-9000');

    // A recovery code works once.
    const again = await post('/api/auth/recover/password', { ...card(people.bilal), code, newPassword: 'another-One-777' });
    expect(again.status).toBe(422);
    recoveryCodes.set(people.bilal.cnic, res.body.recoveryCode);
  });

  it('tells the login ID only to someone with the card details and the password', async () => {
    const ok = await post('/api/auth/recover/login-id', { ...card(people.bilal), password: 'fresh-Start-9000' });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ email: emailOf(people.bilal) });

    const wrongPassword = await post('/api/auth/recover/login-id', { ...card(people.bilal), password: 'not-the-One-123' });
    const noAccount = await post('/api/auth/recover/login-id', { ...card(people.hira), password: 'fresh-Start-9000' });
    for (const res of [wrongPassword, noAccount]) {
      expect(res.status).toBe(422);
      expect(res.body.error).toMatch(NO_MATCH);
      expect(JSON.stringify(res.body)).not.toContain('@');
    }
  });

  it('lets staff issue a one-time code for a donor who lost the recovery code', async () => {
    const bank = await signIn('bank@test.local', STAFF_PASSWORD);
    const auditor = await signIn('auditor@test.local', STAFF_PASSWORD);
    const donor = await prisma.donor.findUniqueOrThrow({ where: { cnicHash: cnicFingerprint(people.bilal.cnic) } });

    expect((await auditor.post(`/api/donors/${donor.id}/reset-code`)).status).toBe(403);
    const issued = await bank.post(`/api/donors/${donor.id}/reset-code`);
    expect(issued.status).toBe(201);
    expect(issued.body.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    const reset = await post('/api/auth/recover/password', { ...card(people.bilal), code: issued.body.code, newPassword: 'counter-Help-4321' });
    expect(reset.status).toBe(200);
    await signIn(emailOf(people.bilal), 'counter-Help-4321');

    // The staff code is gone after one use.
    const reused = await post('/api/auth/recover/password', { ...card(people.bilal), code: issued.body.code, newPassword: 'again-And-Again-1' });
    expect(reused.status).toBe(422);
    expect(await prisma.auditLog.count({ where: { action: 'RESET_CODE_ISSUED' } })).toBe(1);
  });

  it('refuses a staff code after it has expired', async () => {
    const bank = await signIn('bank@test.local', STAFF_PASSWORD);
    const donor = await prisma.donor.findUniqueOrThrow({ where: { cnicHash: cnicFingerprint(people.bilal.cnic) } });
    const issued = await bank.post(`/api/donors/${donor.id}/reset-code`);
    await prisma.user.update({ where: { id: donor.userId! }, data: { resetCodeExpiresAt: new Date(Date.now() - 1000) } });
    const res = await post('/api/auth/recover/password', { ...card(people.bilal), code: issued.body.code, newPassword: 'too-Late-Now-55' });
    expect(res.status).toBe(422);
  });

  it('has no code to issue for a donor without an account', async () => {
    const bank = await signIn('bank@test.local', STAFF_PASSWORD);
    const made = await bank.post('/api/donors').send({ cnic: people.usman.cnic, bloodGroup: 'AB+', phone: '0302-1112223' });
    expect(made.status).toBe(201);
    expect((await bank.post(`/api/donors/${made.body.id}/reset-code`)).status).toBe(409);
  });
});

describe('changing your own account', () => {
  let hira: Awaited<ReturnType<typeof signIn>>;
  beforeAll(async () => {
    expect((await register(people.hira)).status).toBe(201);
    hira = await signIn(emailOf(people.hira), GOOD_PASSWORD);
  });

  it('needs the current password to set a new one, and signs out other devices', async () => {
    const otherDevice = await signIn(emailOf(people.hira), GOOD_PASSWORD);
    const wrong = await post('/api/account/password', { currentPassword: 'not-My-Password-1', newPassword: 'brand-New-Pass-88' }, hira);
    expect(wrong.status).toBe(403);
    const weak = await post('/api/account/password', { currentPassword: GOOD_PASSWORD, newPassword: 'hira-tester-99' }, hira);
    expect(weak.status).toBe(400);

    const ok = await post('/api/account/password', { currentPassword: GOOD_PASSWORD, newPassword: 'brand-New-Pass-88' }, hira);
    expect(ok.status).toBe(204);
    expect((await hira.get('/api/auth/me')).status).toBe(200); // this device stays signed in
    expect((await otherDevice.get('/api/auth/me')).status).toBe(401);
    await signIn(emailOf(people.hira), 'brand-New-Pass-88');
  });

  it('changes the login email', async () => {
    const taken = await post('/api/account/email', { currentPassword: 'brand-New-Pass-88', newEmail: emailOf(people.adult) }, hira);
    expect(taken.status).toBe(409);
    const wrong = await post('/api/account/email', { currentPassword: 'nope-Nope-1234', newEmail: 'hira.new@example.test' }, hira);
    expect(wrong.status).toBe(403);

    const ok = await post('/api/account/email', { currentPassword: 'brand-New-Pass-88', newEmail: 'Hira.New@Example.test' }, hira);
    expect(ok.status).toBe(200);
    expect(ok.body.email).toBe('hira.new@example.test');
    await signIn('hira.new@example.test', 'brand-New-Pass-88');
    expect((await post('/api/auth/login', { email: emailOf(people.hira), password: 'brand-New-Pass-88' })).status).toBe(401);
  });

  it('replaces the recovery code, so the old one stops working', async () => {
    const oldCode = recoveryCodes.get(people.hira.cnic)!;
    const res = await post('/api/account/recovery-code', { currentPassword: 'brand-New-Pass-88' }, hira);
    expect(res.status).toBe(200);
    expect(res.body.recoveryCode).not.toBe(oldCode);
    const withOld = await post('/api/auth/recover/password', { ...card(people.hira), code: oldCode, newPassword: 'should-Not-Work-1' });
    expect(withOld.status).toBe(422);
  });

  it('updates the phone number on the donor record', async () => {
    expect((await post('/api/account/phone', { phone: '03219998887' }, hira)).status).toBe(204);
    expect((await hira.get('/api/account')).body.donor.phone).toBe('0321-9998887');
  });

  it('keeps all of it behind a sign-in', async () => {
    expect((await request(app).get('/api/account')).status).toBe(401);
    expect((await post('/api/account/password', { currentPassword: 'a', newPassword: 'b' })).status).toBe(401);
  });
});

describe('donation records', () => {
  let bank: Awaited<ReturnType<typeof signIn>>;
  let donorId: string;
  const today = new Date().toISOString().slice(0, 10);
  const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 3600 * 1000).toISOString().slice(0, 10);

  beforeAll(async () => {
    bank = await signIn('bank@test.local', STAFF_PASSWORD);
    donorId = (await prisma.donor.findUniqueOrThrow({ where: { cnicHash: cnicFingerprint(people.adult.cnic) } })).id;
  });

  it('records a donation against the donor and gives it a bag number', async () => {
    const res = await bank.post(`/api/donors/${donorId}/donations`).send({
      donatedAt: daysAgo(100), volumeMl: 450, hemoglobin: 14.2, location: 'PCBB Central Blood Bank',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ donatedAt: daysAgo(100), volumeMl: 450, hemoglobin: 14.2, recordedBy: 'Bank' });
    expect(res.body.bagNumber).toMatch(/^PCBB-\d{4}-\d{6}$/);
    const donor = await prisma.donor.findUniqueOrThrow({ where: { id: donorId } });
    expect(donor.lastDonationAt?.toISOString().slice(0, 10)).toBe(daysAgo(100));
  });

  it('refuses a donation too soon after the last one', async () => {
    const res = await bank.post(`/api/donors/${donorId}/donations`).send({ donatedAt: daysAgo(40), volumeMl: 450, location: 'PCBB Central Blood Bank' });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/Too soon/);
  });

  it('refuses low haemoglobin, a future date and an impossible volume', async () => {
    const low = await bank.post(`/api/donors/${donorId}/donations`).send({ donatedAt: today, volumeMl: 450, hemoglobin: 11.9, location: 'Camp' });
    expect(low.status).toBe(422);
    const future = await bank.post(`/api/donors/${donorId}/donations`).send({ donatedAt: '2999-01-01', volumeMl: 450, location: 'Camp' });
    expect(future.status).toBe(400);
    const huge = await bank.post(`/api/donors/${donorId}/donations`).send({ donatedAt: today, volumeMl: 5000, location: 'Camp' });
    expect(huge.status).toBe(400);
  });

  it('accepts the next donation once enough time has passed', async () => {
    const res = await bank.post(`/api/donors/${donorId}/donations`).send({ donatedAt: today, volumeMl: 500, hemoglobin: 13, location: 'University blood camp' });
    expect(res.status).toBe(201);
  });

  it('refuses a donor who is too old to donate, though they may hold an account', async () => {
    expect((await register(people.elder)).status).toBe(201);
    const elder = await prisma.donor.findUniqueOrThrow({ where: { cnicHash: cnicFingerprint(people.elder.cnic) } });
    const res = await bank.post(`/api/donors/${elder.id}/donations`).send({ donatedAt: today, volumeMl: 450, bloodGroup: 'O+', location: 'Camp' });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/65 or younger/);
  });

  it('asks for the tested blood group when none is on record', async () => {
    expect((await register(people.racer, { email: 'unused@example.test' })).status).toBe(409); // already has an account, no group given
    const racer = await prisma.donor.findUniqueOrThrow({ where: { cnicHash: cnicFingerprint(people.racer.cnic) } });
    expect(racer.bloodGroup).toBeNull();
    const without = await bank.post(`/api/donors/${racer.id}/donations`).send({ donatedAt: today, volumeMl: 450, location: 'Camp' });
    expect(without.status).toBe(400);
    const withGroup = await bank.post(`/api/donors/${racer.id}/donations`).send({ donatedAt: today, volumeMl: 450, bloodGroup: 'AB-', location: 'Camp' });
    expect(withGroup.status).toBe(201);
    expect((await prisma.donor.findUniqueOrThrow({ where: { id: racer.id } })).bloodGroup).toBe('AB-');
  });

  it('lets only bank staff and admins record donations', async () => {
    const auditor = await signIn('auditor@test.local', STAFF_PASSWORD);
    const donor = await signIn(emailOf(people.adult), GOOD_PASSWORD);
    const body = { donatedAt: today, volumeMl: 450, location: 'Camp' };
    expect((await auditor.post(`/api/donors/${donorId}/donations`).send(body)).status).toBe(403);
    expect((await donor.post(`/api/donors/${donorId}/donations`).send(body)).status).toBe(403);
  });

  it('shows the donor their own history and when they may donate again', async () => {
    const donor = await signIn(emailOf(people.adult), GOOD_PASSWORD);
    const mine = await donor.get('/api/account');
    expect(mine.body.donations).toHaveLength(2);
    expect(mine.body.donations[0]).toMatchObject({ donatedAt: today, volumeMl: 500 });
    expect(mine.body.donor.eligibility.eligible).toBe(false);
    expect(mine.body.donor.nextEligibleOn > today).toBe(true);
  });
});

describe('protection of personal data', () => {
  it('stores no CNIC, phone, address, father name or birth date in readable form', async () => {
    const rows = await prisma.$queryRaw<{ row: string }[]>`
      select row_to_json(d)::text as row from "Donor" d
      union all select row_to_json(u)::text from "User" u`;
    const everything = rows.map((r) => r.row).join('\n');
    expect(everything).toContain('Test Adult'); // names stay readable for search
    for (const person of [people.adult, people.sana, people.bilal, people.hira]) {
      expect(everything).not.toContain(person.cnic);
      expect(everything).not.toContain(person.cnic.replaceAll('-', ''));
      expect(everything).not.toContain(person.dateOfBirth);
    }
    for (const secret of ['Model Town', 'Test Father', '0300-1234567', '0321-9998887', GOOD_PASSWORD]) {
      expect(everything).not.toContain(secret);
    }
  });

  it('keeps full CNICs, passwords and codes out of the audit log', async () => {
    const log = await prisma.auditLog.findMany();
    expect(log.length).toBeGreaterThan(20);
    const text = JSON.stringify(log);
    expect(text).not.toMatch(/\d{5}-\d{7}-\d/);
    expect(text).not.toMatch(/\d{13}/);
    for (const secret of [GOOD_PASSWORD, ...recoveryCodes.values()]) expect(text).not.toContain(secret);
    // The important events are all there.
    const actions = new Set(log.map((l) => l.action));
    for (const action of ['REGISTER', 'REGISTER_REFUSED', 'IDENTITY_CHECK_FAILED', 'PASSWORD_RESET', 'LOGIN_ID_RECOVERED', 'PASSWORD_CHANGED', 'LOGIN_ID_CHANGED']) {
      expect(actions).toContain(action);
    }
  });

  it('masks the CNIC in lists and shows full details only to the roles that need them', async () => {
    const bank = await signIn('bank@test.local', STAFF_PASSWORD);
    const auditor = await signIn('auditor@test.local', STAFF_PASSWORD);

    const list = await bank.get('/api/donors').query({ search: 'Test Adult' });
    expect(list.body.items).toHaveLength(1);
    const item = list.body.items[0];
    expect(item).toMatchObject({ fullName: 'Test Adult', cnic: '35202-*******-1', hasAccount: true });
    for (const field of ['phone', 'address', 'fatherName', 'dateOfBirth', 'cnicEnc', 'cnicHash']) expect(item).not.toHaveProperty(field);

    const full = await bank.get(`/api/donors/${item.id}`);
    expect(full.body).toMatchObject({
      cnic: people.adult.cnic, phone: '0300-1234567', fatherName: 'Test Father', dateOfBirth: '1990-05-05',
      address: people.adult.address, accountEmail: 't***@example.test',
    });
    expect(full.body.donations).toHaveLength(2);

    const masked = await auditor.get(`/api/donors/${item.id}`);
    expect(masked.body).toMatchObject({ cnic: '35202-*******-1', phone: '0300-*****67', address: null, fatherName: null, dateOfBirth: null });
    expect(await prisma.auditLog.count({ where: { action: 'VIEW', entityId: item.id } })).toBe(2);
  });

  it('finds a donor by the whole CNIC only, never by a piece of it', async () => {
    const bank = await signIn('bank@test.local', STAFF_PASSWORD);
    const whole = await bank.get('/api/donors').query({ search: people.adult.cnic });
    expect(whole.body.total).toBe(1);
    const noDashes = await bank.get('/api/donors').query({ search: people.adult.cnic.replaceAll('-', '') });
    expect(noDashes.body.total).toBe(1);
    const piece = await bank.get('/api/donors').query({ search: '1111111' });
    expect(piece.body.total).toBe(0);
  });

  it('encrypts so that a changed or misplaced value is rejected', () => {
    const stored = encrypt('35202-1111111-1', 'donor.cnic');
    expect(stored).not.toContain('35202');
    expect(decrypt(stored, 'donor.cnic')).toBe('35202-1111111-1');
    // The same value never encrypts to the same text twice.
    expect(encrypt('35202-1111111-1', 'donor.cnic')).not.toBe(stored);
    // Moved to another column, or altered by one character: refused.
    expect(() => decrypt(stored, 'donor.phone')).toThrow();
    const last = stored.at(-1) === 'A' ? 'B' : 'A';
    expect(() => decrypt(stored.slice(0, -1) + last, 'donor.cnic')).toThrow();
    // Fingerprints are repeatable (so the database can match them) and differ by purpose.
    expect(cnicFingerprint('35202-1111111-1')).toBe(cnicFingerprint('35202-1111111-1'));
    expect(cnicFingerprint('35202-1111111-1')).not.toBe(fingerprint('35202-1111111-1', 'other'));
    expect(cnicFingerprint('35202-1111111-1')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('judges passwords by length, variety, common use and personal details', () => {
    expect(passwordProblem('short1')).toMatch(/at least 10/);
    expect(passwordProblem('a1' + 'x'.repeat(80))).toMatch(/too long/);
    expect(passwordProblem('Pakistan123')).toMatch(/too common/);
    expect(passwordProblem('sana.malik-2026', ['sana.malik'])).toMatch(/name, email or CNIC/);
    expect(passwordProblem('x9-3520211111111-zz', ['35202-1111111-1'])).toMatch(/name, email or CNIC/);
    expect(passwordProblem('river-Stone-2026', ['sana', 'malik'])).toBeNull();
  });
});
