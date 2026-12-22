// Tests for the admin control panel: who may enter, staff accounts and their
// one-time codes, the rules that stop an admin locking everybody out,
// hospitals, site settings and the activity log. Like the other test files
// they need a throwaway PostgreSQL database in DATABASE_URL.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';

vi.mock('./lib/nadra.js', async (original) => {
  const { withFakeNadra } = await import('./test-support/fakeNadra.js');
  return withFakeNadra(await original<typeof import('./lib/nadra.js')>());
});

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { codeFingerprint, STAFF_CODE_MAX_TRIES } = await import('./lib/credentials.js');
const { siteSettings } = await import('./lib/settings.js');
const { card, people } = await import('./test-support/fakeNadra.js');
const { emptyDatabase } = await import('./test-support/db.js');
const app = createApp();

const PASSWORD = 'Correct-Horse-42';
const NEW_PASSWORD = 'river-Stone-2026';
const CODE_SHAPE = /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/;

// The API limits attempts per internet address. Each call here arrives from
// its own made-up address, so the tests check one rule at a time.
let addressCounter = 0;
const freshAddress = () => `10.${(addressCounter >> 8) & 255}.${addressCounter++ & 255}.9`;
type Client = ReturnType<typeof request.agent>;
const call = (client: Client | ReturnType<typeof request>, method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, body?: object) => {
  const sent = client[method](path).set('X-Forwarded-For', freshAddress());
  return body ? sent.send(body) : sent;
};

async function signIn(email: string, password = PASSWORD): Promise<Client> {
  const agent = request.agent(app);
  const res = await call(agent, 'post', '/api/auth/login', { email, password });
  expect(res.status, `sign-in as ${email}`).toBe(200);
  return agent;
}

let admin: Client;
let adminId: string;
let cityId: string;
let rehmanId: string;

/** Creates a staff account through the panel and returns it with its one-time code. */
async function invite(over: { fullName?: string; email: string; role?: string; hospitalId?: string; adminPassword?: string }) {
  const res = await call(admin, 'post', '/api/admin/users', { fullName: 'New Person', role: 'LAB_TECH', ...over });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { user: { id: string; status: string; role: string; hospital: { id: string; name: string } | null }; code: string; expiresAt: string };
}

/** A staff account that has already chosen its password, signed in. */
async function staffMember(email: string, role = 'BANK_STAFF', hospitalId?: string) {
  const { user, code } = await invite({ email, role, hospitalId, fullName: `Person ${role.toLowerCase().replace('_', ' ')}` });
  const set = await call(request(app), 'post', '/api/auth/set-password', { email, code, newPassword: NEW_PASSWORD });
  expect(set.status, JSON.stringify(set.body)).toBe(204);
  return { id: user.id, email, agent: await signIn(email, NEW_PASSWORD) };
}

const auditLines = (action: string) => prisma.auditLog.findMany({ where: { action }, orderBy: { createdAt: 'desc' } });

beforeAll(async () => {
  await emptyDatabase();
  siteSettings.forget();
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const city = await prisma.hospital.create({ data: { name: 'City General Hospital', city: 'Lahore' } });
  const rehman = await prisma.hospital.create({ data: { name: 'Rehman Medical Centre', city: 'Islamabad' } });
  cityId = city.id;
  rehmanId = rehman.id;
  await prisma.user.createMany({
    data: [
      { email: 'admin@test.local', fullName: 'Asma Admin', role: 'SUPER_ADMIN', passwordHash },
      { email: 'bank@test.local', fullName: 'Bilal Bank', role: 'BANK_STAFF', passwordHash },
      { email: 'lab@test.local', fullName: 'Lubna Lab', role: 'LAB_TECH', passwordHash },
      { email: 'auditor@test.local', fullName: 'Asad Auditor', role: 'AUDITOR', passwordHash },
      { email: 'ward@test.local', fullName: 'Hina Ward', role: 'HOSPITAL_STAFF', passwordHash, hospitalId: city.id },
      { email: 'donor@test.local', fullName: 'Dua Donor', role: 'DONOR', passwordHash, cnicHash: 'admin-test-donor', cnicEnc: 'x', nadraVerifiedAt: new Date() },
    ],
  });
  admin = await signIn('admin@test.local');
  adminId = (await prisma.user.findUniqueOrThrow({ where: { email: 'admin@test.local' } })).id;
});

afterAll(async () => {
  await prisma.setting.deleteMany();
  siteSettings.forget();
  await prisma.$disconnect();
});

describe('who may open the admin control panel', () => {
  const doors: ['get' | 'post' | 'put', string][] = [
    ['get', '/api/admin/overview'],
    ['get', '/api/admin/users'],
    ['post', '/api/admin/users'],
    ['get', '/api/admin/hospitals'],
    ['post', '/api/admin/hospitals'],
    ['get', '/api/admin/settings'],
    ['put', '/api/admin/settings/announcement'],
    ['put', '/api/admin/settings/registration'],
  ];

  it('asks a visitor to sign in', async () => {
    for (const [method, path] of doors) {
      const res = await call(request(app), method, path, method === 'get' ? undefined : {});
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });

  it('refuses every role except the super admin', async () => {
    for (const email of ['bank@test.local', 'lab@test.local', 'auditor@test.local', 'ward@test.local', 'donor@test.local']) {
      const agent = await signIn(email);
      for (const [method, path] of doors) {
        const res = await call(agent, method, path, method === 'get' ? undefined : {});
        expect(res.status, `${email} ${method} ${path}`).toBe(403);
      }
    }
  });

  it('lets the super admin in', async () => {
    for (const [method, path] of doors.filter(([m]) => m === 'get')) {
      expect((await call(admin, method, path)).status, path).toBe(200);
    }
  });
});

describe('the overview', () => {
  it('says how each part of the system is doing', async () => {
    const res = await call(admin, 'get', '/api/admin/overview');
    expect(res.status).toBe(200);
    const { health } = res.body;
    expect(health.api.ok).toBe(true);
    expect(health.api.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(health.database.ok).toBe(true);
    expect(health.database.ms).toBeGreaterThanOrEqual(0);
    expect(health.database.sizeBytes).toBeGreaterThan(0);
    // No ID service runs during the tests. The panel must say so, not fail.
    expect(health.idService.ok).toBe(false);
    expect(health.idService.problem).toMatch(/ID service did not answer/);
  });

  it('counts accounts by role and what happened in the last day', async () => {
    const { body } = await call(admin, 'get', '/api/admin/overview');
    expect(body.accounts.byRole).toMatchObject({ SUPER_ADMIN: 1, BANK_STAFF: 1, LAB_TECH: 1, AUDITOR: 1, HOSPITAL_STAFF: 1, DONOR: 1 });
    expect(body.accounts.total).toBe(6);
    expect(body.accounts.staff).toBe(5);
    expect(body.records.hospitals).toBe(2);
    expect(body.lastDay.signIns).toBeGreaterThanOrEqual(1);
    expect(body.site).toEqual({ announcementOn: false, registrationOpen: true });
  });

  it('gives seven days of sign-ins, oldest first, ending today', async () => {
    await call(request(app), 'post', '/api/auth/login', { email: 'admin@test.local', password: 'wrong-password-1' });
    const { body } = await call(admin, 'get', '/api/admin/overview');
    expect(body.signInsByDay).toHaveLength(7);
    const days = body.signInsByDay.map((d: { day: string }) => d.day);
    expect([...days].sort()).toEqual(days);
    const today = body.signInsByDay[6];
    expect(today.ok).toBeGreaterThanOrEqual(1);
    expect(today.failed).toBeGreaterThanOrEqual(1);
  });

  it('holds nothing secret', async () => {
    const text = JSON.stringify((await call(admin, 'get', '/api/admin/overview')).body);
    expect(text).not.toMatch(/passwordHash|resetCodeHash|cnicEnc|cnicHash|JWT|postgres(ql)?:/i);
  });
});

describe('the list of accounts', () => {
  it('shows staff first of all, and donors when asked', async () => {
    const staff = await call(admin, 'get', '/api/admin/users');
    expect(staff.body.total).toBe(5);
    expect(staff.body.items.map((u: { role: string }) => u.role)).not.toContain('DONOR');

    const donors = await call(admin, 'get', '/api/admin/users?role=DONOR');
    expect(donors.body.items).toHaveLength(1);
    expect(donors.body.items[0]).toMatchObject({ email: 'donor@test.local', identityVerified: true, status: 'ACTIVE' });

    expect((await call(admin, 'get', '/api/admin/users?role=ALL')).body.total).toBe(6);
  });

  it('finds an account by part of a name or an email', async () => {
    const byName = await call(admin, 'get', '/api/admin/users?search=lubna');
    expect(byName.body.items.map((u: { email: string }) => u.email)).toEqual(['lab@test.local']);
    const byEmail = await call(admin, 'get', '/api/admin/users?search=WARD@');
    expect(byEmail.body.items.map((u: { fullName: string }) => u.fullName)).toEqual(['Hina Ward']);
  });

  it('marks which account is your own', async () => {
    const { body } = await call(admin, 'get', '/api/admin/users?search=asma');
    expect(body.items[0]).toMatchObject({ id: adminId, isYou: true });
  });

  it('never sends a password hash, a code or a CNIC', async () => {
    const text = JSON.stringify((await call(admin, 'get', '/api/admin/users?role=ALL')).body);
    expect(text).not.toMatch(/passwordHash|\$2[aby]\$|resetCode|recoveryCode|cnicEnc|cnicHash|admin-test-donor|tokenVersion/);
  });

  it('opens one account with what it did lately', async () => {
    const { body } = await call(admin, 'get', `/api/admin/users/${adminId}`);
    expect(body.user.email).toBe('admin@test.local');
    expect(body.activity[0].action).toBe('LOGIN');
    expect((await call(admin, 'get', '/api/admin/users/no-such-id')).status).toBe(404);
  });
});

describe('creating a staff account', () => {
  it('makes the account, with no password, and shows a one-time code once', async () => {
    const { user, code, expiresAt } = await invite({ email: 'new.lab@test.local', fullName: 'Nida New' });
    expect(code).toMatch(CODE_SHAPE);
    expect(user).toMatchObject({ role: 'LAB_TECH', status: 'WAITING', hospital: null });
    const hours = (Date.parse(expiresAt) - Date.now()) / 3600000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);

    // The database holds a fingerprint of the code, never the code.
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.passwordHash).toBe('');
    expect(row.resetCodeHash).toBe(codeFingerprint(code, user.id));
    expect(JSON.stringify(row)).not.toContain(code);

    // The log says who made the account, and does not hold the code either.
    const [line] = await auditLines('ADMIN_USER_CREATED');
    expect(line).toMatchObject({ userId: adminId, entityId: user.id, detail: 'LAB_TECH' });
    const everything = JSON.stringify(await prisma.auditLog.findMany());
    expect(everything).not.toContain(code);
  });

  it('gives a hospital account its hospital, and no other role one', async () => {
    const ward = await invite({ email: 'new.ward@test.local', role: 'HOSPITAL_STAFF', hospitalId: rehmanId });
    expect(ward.user.hospital).toEqual({ id: rehmanId, name: 'Rehman Medical Centre' });
    const bank = await invite({ email: 'new.bank@test.local', role: 'BANK_STAFF', hospitalId: rehmanId });
    expect(bank.user.hospital).toBeNull();

    const none = await call(admin, 'post', '/api/admin/users', { fullName: 'No Hospital', email: 'nohosp@test.local', role: 'HOSPITAL_STAFF' });
    expect(none.status).toBe(400);
    expect(none.body.error).toMatch(/Choose the hospital/);
    const wrong = await call(admin, 'post', '/api/admin/users', { fullName: 'No Hospital', email: 'nohosp@test.local', role: 'HOSPITAL_STAFF', hospitalId: 'made-up' });
    expect(wrong.status).toBe(400);
  });

  it('cannot make a donor account: those belong to a verified CNIC', async () => {
    const res = await call(admin, 'post', '/api/admin/users', { fullName: 'Fake Donor', email: 'fake.donor@test.local', role: 'DONOR' });
    expect(res.status).toBe(400);
    expect(await prisma.user.findUnique({ where: { email: 'fake.donor@test.local' } })).toBeNull();
  });

  it('refuses an email that is already in use, and a name that is not a name', async () => {
    const taken = await call(admin, 'post', '/api/admin/users', { fullName: 'Second Bank', email: 'BANK@test.local', role: 'BANK_STAFF' });
    expect(taken.status).toBe(409);
    const script = await call(admin, 'post', '/api/admin/users', { fullName: '<script>alert(1)</script>', email: 'x@test.local', role: 'BANK_STAFF' });
    expect(script.status).toBe(400);
    const blank = await call(admin, 'post', '/api/admin/users', { fullName: ' ', email: 'x@test.local', role: 'BANK_STAFF' });
    expect(blank.status).toBe(400);
  });

  it('asks for the admin’s own password before it makes another super admin', async () => {
    const details = { fullName: 'Second Admin', email: 'admin2@test.local', role: 'SUPER_ADMIN' };
    const without = await call(admin, 'post', '/api/admin/users', details);
    expect(without.status).toBe(403);
    expect(without.body.code).toBe('CONFIRM_PASSWORD');

    const wrong = await call(admin, 'post', '/api/admin/users', { ...details, adminPassword: 'not-my-password-1' });
    expect(wrong.status).toBe(403);
    expect(wrong.body.error).toMatch(/password is not correct/);
    expect(await prisma.user.findUnique({ where: { email: 'admin2@test.local' } })).toBeNull();
    expect((await auditLines('ADMIN_CONFIRM_FAILED'))[0]).toMatchObject({ userId: adminId });

    const right = await call(admin, 'post', '/api/admin/users', { ...details, adminPassword: PASSWORD });
    expect(right.status).toBe(201);
    expect(right.body.user).toMatchObject({ role: 'SUPER_ADMIN', status: 'WAITING' });
  });
});

describe('choosing a password with a one-time code', () => {
  const REFUSED = /do not match, or the code is no longer valid/;
  const setPassword = (email: string, code: string, newPassword = NEW_PASSWORD) =>
    call(request(app), 'post', '/api/auth/set-password', { email, code, newPassword });

  it('keeps the account shut until its owner has chosen a password', async () => {
    await invite({ email: 'shut@test.local' });
    for (const password of ['', ' ', 'anything-at-all-1', NEW_PASSWORD]) {
      const res = await call(request(app), 'post', '/api/auth/login', { email: 'shut@test.local', password });
      expect([400, 401]).toContain(res.status);
    }
  });

  it('lets the owner choose a password, once', async () => {
    const { user, code } = await invite({ email: 'owner@test.local', fullName: 'Omar Owner' });
    // Typed in lower case and without the dashes: still the same code.
    const res = await setPassword('Owner@Test.local', code.toLowerCase().replace(/-/g, ' '));
    expect(res.status).toBe(204);

    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.resetCodeHash).toBeNull();
    expect(row.passwordChangedAt).not.toBeNull();
    expect(await bcrypt.compare(NEW_PASSWORD, row.passwordHash)).toBe(true);

    const agent = await signIn('owner@test.local', NEW_PASSWORD);
    expect((await call(agent, 'get', '/api/auth/me')).body.role).toBe('LAB_TECH');
    const listed = await call(admin, 'get', '/api/admin/users?search=omar');
    expect(listed.body.items[0]).toMatchObject({ status: 'ACTIVE', codePending: false });
    expect(listed.body.items[0].lastLoginAt).not.toBeNull();

    // The code is spent.
    const again = await setPassword('owner@test.local', code, 'another-Stone-2027');
    expect(again.status).toBe(422);
    expect(again.body.error).toMatch(REFUSED);
    expect((await auditLines('PASSWORD_SET'))[0]).toMatchObject({ entityId: user.id });
  });

  it('gives one and the same answer for a wrong code, an unknown email and an account without a code', async () => {
    await invite({ email: 'guess@test.local' });
    const answers = await Promise.all([
      setPassword('guess@test.local', 'AAAA-BBBB-CCCC'),
      setPassword('nobody@test.local', 'AAAA-BBBB-CCCC'),
      setPassword('bank@test.local', 'AAAA-BBBB-CCCC'),
    ]);
    for (const res of answers) {
      expect(res.status).toBe(422);
      expect(res.body.error).toBe(answers[0]!.body.error);
    }
  });

  it('applies the password rules before anything else', async () => {
    const { code } = await invite({ email: 'rules@test.local', fullName: 'Rania Rules' });
    expect((await setPassword('rules@test.local', code, 'short1')).status).toBe(400);
    expect((await setPassword('rules@test.local', code, 'password123')).status).toBe(400);
    const personal = await setPassword('rules@test.local', code, 'my-name-is-rania-9');
    expect(personal.status).toBe(400);
    expect(personal.body.error).toMatch(/name, email or CNIC/);
    // None of that used the code up.
    expect((await setPassword('rules@test.local', code)).status).toBe(204);
  });

  it(`cancels the code after ${STAFF_CODE_MAX_TRIES} wrong tries`, async () => {
    const { user, code } = await invite({ email: 'tries@test.local' });
    for (let i = 0; i < STAFF_CODE_MAX_TRIES; i++) {
      expect((await setPassword('tries@test.local', 'WRNG-WRNG-WRNG')).status).toBe(422);
    }
    // Even the right code is refused now.
    expect((await setPassword('tries@test.local', code)).status).toBe(422);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.resetCodeHash).toBeNull();
    expect(row.passwordHash).toBe('');
    expect((await auditLines('SET_PASSWORD_FAILED')).some((l) => l.detail?.includes('cancelled'))).toBe(true);
  });

  it('refuses a code that has run out', async () => {
    const { user, code } = await invite({ email: 'late@test.local' });
    await prisma.user.update({ where: { id: user.id }, data: { resetCodeExpiresAt: new Date(Date.now() - 1000) } });
    expect((await setPassword('late@test.local', code)).status).toBe(422);
    expect((await call(admin, 'get', `/api/admin/users/${user.id}`)).body.user).toMatchObject({ status: 'WAITING', codePending: false });
  });

  it('is closed to accounts made with a CNIC, which must prove the card details instead', async () => {
    const donor = await prisma.user.findUniqueOrThrow({ where: { email: 'donor@test.local' } });
    await prisma.user.update({
      where: { id: donor.id },
      data: { resetCodeHash: codeFingerprint('ABCD-EFGH-JKMN', donor.id), resetCodeExpiresAt: new Date(Date.now() + 60000) },
    });
    expect((await setPassword('donor@test.local', 'ABCD-EFGH-JKMN')).status).toBe(422);
    await prisma.user.update({ where: { id: donor.id }, data: { resetCodeHash: null, resetCodeExpiresAt: null } });
  });
});

describe('changing an account', () => {
  it('changes a role, and the change counts at once', async () => {
    const person = await staffMember('mover@test.local', 'BANK_STAFF');
    expect((await call(person.agent, 'get', '/api/requests')).status).toBe(200);

    const res = await call(admin, 'patch', `/api/admin/users/${person.id}`, { role: 'LAB_TECH' });
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('LAB_TECH');
    // Still signed in, but as a lab technician now: requests are closed to the lab.
    expect((await call(person.agent, 'get', '/api/requests')).status).toBe(403);
    expect((await auditLines('ADMIN_USER_ROLE_CHANGED'))[0]).toMatchObject({ entityId: person.id, detail: 'role BANK_STAFF to LAB_TECH' });
  });

  it('moves a ward account to another hospital, and keeps the hospital when only the name changes', async () => {
    const person = await staffMember('ward.mover@test.local', 'HOSPITAL_STAFF', cityId);
    const moved = await call(admin, 'patch', `/api/admin/users/${person.id}`, { hospitalId: rehmanId });
    expect(moved.body.user.hospital.name).toBe('Rehman Medical Centre');
    const renamed = await call(admin, 'patch', `/api/admin/users/${person.id}`, { fullName: 'Wardah Mover' });
    expect(renamed.body.user).toMatchObject({ fullName: 'Wardah Mover', hospital: { id: rehmanId } });
    // Becoming bank staff drops the hospital. Becoming ward staff again needs one named.
    const toBank = await call(admin, 'patch', `/api/admin/users/${person.id}`, { role: 'BANK_STAFF' });
    expect(toBank.body.user.hospital).toBeNull();
    expect((await call(admin, 'patch', `/api/admin/users/${person.id}`, { role: 'HOSPITAL_STAFF' })).status).toBe(400);
  });

  it('leaves a donor account’s name and role alone', async () => {
    const donor = await prisma.user.findUniqueOrThrow({ where: { email: 'donor@test.local' } });
    for (const body of [{ role: 'BANK_STAFF' }, { fullName: 'Someone Else' }]) {
      const res = await call(admin, 'patch', `/api/admin/users/${donor.id}`, body);
      expect(res.status).toBe(422);
    }
    expect(await prisma.user.findUniqueOrThrow({ where: { id: donor.id } })).toMatchObject({ role: 'DONOR', fullName: 'Dua Donor' });
  });

  it('cannot turn a member of staff into a donor', async () => {
    const lab = await prisma.user.findUniqueOrThrow({ where: { email: 'lab@test.local' } });
    expect((await call(admin, 'patch', `/api/admin/users/${lab.id}`, { role: 'DONOR' })).status).toBe(400);
  });

  it('does not let an admin change their own role, turn themselves off or reset themselves', async () => {
    expect((await call(admin, 'patch', `/api/admin/users/${adminId}`, { role: 'AUDITOR', adminPassword: PASSWORD })).status).toBe(422);
    expect((await call(admin, 'post', `/api/admin/users/${adminId}/disable`, { adminPassword: PASSWORD })).status).toBe(422);
    expect((await call(admin, 'post', `/api/admin/users/${adminId}/reset-password`, { adminPassword: PASSWORD })).status).toBe(422);
    expect((await call(admin, 'post', `/api/admin/users/${adminId}/sign-out`)).status).toBe(422);
    // Their own name is theirs to correct.
    expect((await call(admin, 'patch', `/api/admin/users/${adminId}`, { fullName: 'Asma Admin' })).status).toBe(200);
    expect((await call(admin, 'get', '/api/auth/me')).body.role).toBe('SUPER_ADMIN');
  });
});

describe('turning an account off and on', () => {
  it('ends the session at once, refuses sign-in, and brings neither back by itself', async () => {
    const person = await staffMember('leaver@test.local');
    expect((await call(person.agent, 'get', '/api/auth/me')).status).toBe(200);

    const off = await call(admin, 'post', `/api/admin/users/${person.id}/disable`, { reason: 'Left the blood bank' });
    expect(off.status).toBe(200);
    expect(off.body.user).toMatchObject({ status: 'OFF', disabledReason: 'Left the blood bank' });
    expect((await call(person.agent, 'get', '/api/auth/me')).status).toBe(401);
    expect((await call(person.agent, 'get', '/api/auth/session')).body).toEqual({ user: null });

    // The right password is told the account is off. A wrong one learns nothing.
    const right = await call(request(app), 'post', '/api/auth/login', { email: person.email, password: NEW_PASSWORD });
    expect(right.status).toBe(403);
    expect(right.body.error).toMatch(/turned off/);
    expect(right.headers['set-cookie']).toBeUndefined();
    const wrong = await call(request(app), 'post', '/api/auth/login', { email: person.email, password: 'wrong-password-1' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error).toBe('Wrong email or password');
    expect((await auditLines('LOGIN_REFUSED'))[0]).toMatchObject({ userId: person.id });

    expect((await call(admin, 'post', `/api/admin/users/${person.id}/disable`, {})).status).toBe(409);
    expect((await call(admin, 'get', '/api/admin/users?status=OFF')).body.items.map((u: { id: string }) => u.id)).toContain(person.id);

    const on = await call(admin, 'post', `/api/admin/users/${person.id}/enable`);
    expect(on.body.user).toMatchObject({ status: 'ACTIVE', disabledReason: null });
    // The old session stays dead. A fresh sign-in works.
    expect((await call(person.agent, 'get', '/api/auth/me')).status).toBe(401);
    await signIn(person.email, NEW_PASSWORD);
    expect((await call(admin, 'post', `/api/admin/users/${person.id}/enable`)).status).toBe(409);
  });

  it('lists and counts a partner shop account, and can turn it off, but never re-assigns it', async () => {
    const shop = await prisma.partnerShop.create({ data: { name: 'Test Fruit Shop', city: 'Lahore', area: 'Model Town', address: '1 Test Road' } });
    const keeper = await prisma.user.create({
      data: { email: 'shop@test.local', fullName: 'Sami Shop', role: 'PARTNER_SHOP', passwordHash: await bcrypt.hash(PASSWORD, 4), shopId: shop.id },
    });
    expect((await call(admin, 'get', '/api/admin/overview')).body.accounts.byRole.PARTNER_SHOP).toBe(1);
    const list = await call(admin, 'get', '/api/admin/users?role=PARTNER_SHOP');
    expect(list.body.items.map((u: { email: string }) => u.email)).toEqual(['shop@test.local']);

    for (const body of [{ role: 'BANK_STAFF' }, { fullName: 'Someone Else' }]) {
      const res = await call(admin, 'patch', `/api/admin/users/${keeper.id}`, body);
      expect(res.status).toBe(422);
      expect(res.body.error).toMatch(/partner shop/);
    }
    expect((await call(admin, 'post', '/api/admin/users', { fullName: 'New Shop', email: 'shop2@test.local', role: 'PARTNER_SHOP' })).status).toBe(400);
    expect(await prisma.user.findUniqueOrThrow({ where: { id: keeper.id } })).toMatchObject({ role: 'PARTNER_SHOP', shopId: shop.id });

    expect((await call(admin, 'post', `/api/admin/users/${keeper.id}/disable`, { reason: 'Shop closed' })).status).toBe(200);
    expect((await call(request(app), 'post', '/api/auth/login', { email: 'shop@test.local', password: PASSWORD })).status).toBe(403);
  });

  it('can turn a donor account off', async () => {
    const donor = await prisma.user.findUniqueOrThrow({ where: { email: 'donor@test.local' } });
    const agent = await signIn('donor@test.local');
    expect((await call(admin, 'post', `/api/admin/users/${donor.id}/disable`, {})).status).toBe(200);
    expect((await call(agent, 'get', '/api/account')).status).toBe(401);
    expect((await call(admin, 'post', `/api/admin/users/${donor.id}/enable`)).status).toBe(200);
  });
});

describe('signing an account out and resetting its password', () => {
  it('signs every device out and leaves the password alone', async () => {
    const person = await staffMember('phone.lost@test.local');
    const second = await signIn(person.email, NEW_PASSWORD);
    expect((await call(admin, 'post', `/api/admin/users/${person.id}/sign-out`)).status).toBe(204);
    expect((await call(person.agent, 'get', '/api/auth/me')).status).toBe(401);
    expect((await call(second, 'get', '/api/auth/me')).status).toBe(401);
    await signIn(person.email, NEW_PASSWORD);
  });

  it('resets a password: the old one stops working and the owner chooses a new one', async () => {
    const person = await staffMember('forgot@test.local');
    const res = await call(admin, 'post', `/api/admin/users/${person.id}/reset-password`);
    expect(res.status).toBe(201);
    expect(res.body.code).toMatch(CODE_SHAPE);
    expect(res.body.user).toMatchObject({ status: 'WAITING', codePending: true });

    expect((await call(person.agent, 'get', '/api/auth/me')).status).toBe(401);
    expect((await call(request(app), 'post', '/api/auth/login', { email: person.email, password: NEW_PASSWORD })).status).toBe(401);

    const set = await call(request(app), 'post', '/api/auth/set-password', { email: person.email, code: res.body.code, newPassword: 'fresh-Garden-2027' });
    expect(set.status).toBe(204);
    await signIn(person.email, 'fresh-Garden-2027');
    expect((await auditLines('ADMIN_PASSWORD_RESET_ISSUED'))[0]).toMatchObject({ userId: adminId, entityId: person.id });
  });

  it('a second code replaces the first', async () => {
    const first = await invite({ email: 'twice@test.local' });
    const second = await call(admin, 'post', `/api/admin/users/${first.user.id}/reset-password`);
    expect(second.body.code).not.toBe(first.code);
    const old = await call(request(app), 'post', '/api/auth/set-password', { email: 'twice@test.local', code: first.code, newPassword: NEW_PASSWORD });
    expect(old.status).toBe(422);
    const fresh = await call(request(app), 'post', '/api/auth/set-password', { email: 'twice@test.local', code: second.body.code, newPassword: NEW_PASSWORD });
    expect(fresh.status).toBe(204);
  });

  it('does not reset an account that was made with a CNIC', async () => {
    const donor = await prisma.user.findUniqueOrThrow({ where: { email: 'donor@test.local' } });
    const res = await call(admin, 'post', `/api/admin/users/${donor.id}/reset-password`);
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/created with a CNIC/);
    expect(await bcrypt.compare(PASSWORD, (await prisma.user.findUniqueOrThrow({ where: { id: donor.id } })).passwordHash)).toBe(true);
  });
});

describe('super admin power', () => {
  it('asks for the password again before it gives, takes away or unlocks it', async () => {
    const other = await staffMember('other.admin@test.local', 'BANK_STAFF');
    const promote = { role: 'SUPER_ADMIN' };
    expect((await call(admin, 'patch', `/api/admin/users/${other.id}`, promote)).body.code).toBe('CONFIRM_PASSWORD');
    expect((await call(admin, 'patch', `/api/admin/users/${other.id}`, { ...promote, adminPassword: PASSWORD })).status).toBe(200);

    for (const action of ['disable', 'reset-password']) {
      const res = await call(admin, 'post', `/api/admin/users/${other.id}/${action}`, {});
      expect(res.status, action).toBe(403);
      expect(res.body.code).toBe('CONFIRM_PASSWORD');
    }
    expect((await call(admin, 'post', `/api/admin/users/${other.id}/disable`, { adminPassword: PASSWORD })).status).toBe(200);
    expect((await call(admin, 'post', `/api/admin/users/${other.id}/enable`, {})).body.code).toBe('CONFIRM_PASSWORD');
    expect((await call(admin, 'post', `/api/admin/users/${other.id}/enable`, { adminPassword: PASSWORD })).status).toBe(200);
    expect((await call(admin, 'patch', `/api/admin/users/${other.id}`, { role: 'AUDITOR' })).body.code).toBe('CONFIRM_PASSWORD');
    expect((await call(admin, 'patch', `/api/admin/users/${other.id}`, { role: 'AUDITOR', adminPassword: PASSWORD })).status).toBe(200);
    // An ordinary change needs no password.
    expect((await call(admin, 'patch', `/api/admin/users/${other.id}`, { role: 'LAB_TECH' })).status).toBe(200);
  });

  it('never lets the last working super admin go, even when two admins act in the same instant', async () => {
    // Only these two are working super admins for this test. A third super
    // admin exists (admin2, invited earlier) but has never chosen a
    // password, so it cannot run anything and must not count.
    const waiting = await prisma.user.findUniqueOrThrow({ where: { email: 'admin2@test.local' } });
    expect(waiting).toMatchObject({ role: 'SUPER_ADMIN', passwordHash: '', disabledAt: null });
    const first = await staffMember('first.admin@test.local', 'BANK_STAFF');
    const second = await staffMember('second.admin@test.local', 'BANK_STAFF');
    await prisma.user.updateMany({ where: { id: { in: [first.id, second.id] } }, data: { role: 'SUPER_ADMIN' } });
    await prisma.user.update({ where: { id: adminId }, data: { role: 'AUDITOR' } });
    try {
      const [a, b] = await Promise.all([
        call(first.agent, 'patch', `/api/admin/users/${second.id}`, { role: 'AUDITOR', adminPassword: NEW_PASSWORD }),
        call(second.agent, 'post', `/api/admin/users/${first.id}/disable`, { adminPassword: NEW_PASSWORD }),
      ]);
      // One of them went through. The other was refused: by the rule, or
      // because the admin who asked had just lost the right to ask.
      const statuses = [a.status, b.status].sort();
      expect(statuses[0]).toBe(200);
      expect([401, 403, 422]).toContain(statuses[1]);
      const working = await prisma.user.count({ where: { role: 'SUPER_ADMIN', disabledAt: null, passwordHash: { not: '' } } });
      expect(working).toBeGreaterThanOrEqual(1);
    } finally {
      await prisma.user.update({ where: { id: adminId }, data: { role: 'SUPER_ADMIN' } });
      await prisma.user.updateMany({ where: { id: { in: [first.id, second.id] } }, data: { role: 'AUDITOR', disabledAt: null } });
    }
  });

  it('slows down guessing of the admin’s password on the confirm step', async () => {
    const lab = await prisma.user.findUniqueOrThrow({ where: { email: 'lab@test.local' } });
    const guess = (n: number) =>
      admin.patch(`/api/admin/users/${lab.id}`).set('X-Forwarded-For', '10.250.0.1').send({ role: 'SUPER_ADMIN', adminPassword: `guess-number-${n}` });
    for (let n = 0; n < 20; n++) expect((await guess(n)).status).toBe(403);
    const blocked = await guess(21);
    expect(blocked.status).toBe(429);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: lab.id } })).role).toBe('LAB_TECH');
  });
});

describe('hospitals', () => {
  it('lists them with how many accounts and requests each has', async () => {
    const { body } = await call(admin, 'get', '/api/admin/hospitals');
    const city = body.items.find((h: { name: string }) => h.name === 'City General Hospital');
    expect(city).toMatchObject({ city: 'Lahore', requests: 0 });
    expect(city.accounts).toBeGreaterThanOrEqual(1);
  });

  it('adds, renames and removes a hospital that was never used', async () => {
    const added = await call(admin, 'post', '/api/admin/hospitals', { name: '  Indus Childrens Hospital ', city: 'Karachi' });
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({ name: 'Indus Childrens Hospital', city: 'Karachi', accounts: 0, requests: 0 });

    const renamed = await call(admin, 'patch', `/api/admin/hospitals/${added.body.id}`, { name: 'Indus Children’s Hospital', city: 'Karachi' });
    expect(renamed.body.name).toBe('Indus Children’s Hospital');
    expect((await auditLines('ADMIN_HOSPITAL_CHANGED'))[0]!.detail).toContain('Indus Childrens Hospital, Karachi to Indus Children’s Hospital, Karachi');

    expect((await call(admin, 'delete', `/api/admin/hospitals/${added.body.id}`)).status).toBe(204);
    expect(await prisma.hospital.findUnique({ where: { id: added.body.id } })).toBeNull();
    expect((await call(admin, 'delete', `/api/admin/hospitals/${added.body.id}`)).status).toBe(404);
  });

  it('refuses a name that is taken, and details that are missing', async () => {
    expect((await call(admin, 'post', '/api/admin/hospitals', { name: 'City General Hospital', city: 'Multan' })).status).toBe(409);
    expect((await call(admin, 'patch', `/api/admin/hospitals/${rehmanId}`, { name: 'City General Hospital', city: 'Islamabad' })).status).toBe(409);
    expect((await call(admin, 'post', '/api/admin/hospitals', { name: 'X', city: 'Multan' })).status).toBe(400);
    expect((await call(admin, 'post', '/api/admin/hospitals', { name: 'Nishtar Hospital' })).status).toBe(400);
  });

  it('keeps a hospital that has accounts or requests', async () => {
    const res = await call(admin, 'delete', `/api/admin/hospitals/${cityId}`);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/stays on the list/);
    expect(await prisma.hospital.findUnique({ where: { id: cityId } })).not.toBeNull();
  });
});

describe('site settings', () => {
  const site = () => call(request(app), 'get', '/api/public/site');

  it('starts with no announcement and sign-up open', async () => {
    const res = await site();
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ announcement: null, registrationOpen: true, registrationMessage: null, idCheck: 'nadra' });
    expect(res.headers['cache-control']).toBe('no-cache');
  });

  it('puts an announcement on the site the moment it is saved, and takes it off again', async () => {
    const text = 'O negative is running low. If you are O negative, please donate this week.';
    const saved = await call(admin, 'put', '/api/admin/settings/announcement', { enabled: true, text, tone: 'URGENT' });
    expect(saved.status).toBe(200);
    expect((await site()).body.announcement).toEqual({ text, tone: 'URGENT' });
    expect((await auditLines('ADMIN_SETTING_CHANGED'))[0]).toMatchObject({ userId: adminId, entityId: 'announcement' });

    const settings = await call(admin, 'get', '/api/admin/settings');
    expect(settings.body.announcement).toEqual({ enabled: true, text, tone: 'URGENT' });
    expect(settings.body.history.announcement.updatedBy).toBe('Asma Admin');

    // Hidden, but the words are kept for next time.
    await call(admin, 'put', '/api/admin/settings/announcement', { enabled: false, text, tone: 'URGENT' });
    expect((await site()).body.announcement).toBeNull();
    expect((await call(admin, 'get', '/api/admin/settings')).body.announcement.text).toBe(text);
  });

  it('refuses an announcement that is empty, too long or of an unknown kind', async () => {
    const put = (body: object) => call(admin, 'put', '/api/admin/settings/announcement', body);
    expect((await put({ enabled: true, text: '   ', tone: 'INFO' })).status).toBe(400);
    expect((await put({ enabled: true, text: 'x'.repeat(241), tone: 'INFO' })).status).toBe(400);
    expect((await put({ enabled: true, text: 'Hello', tone: 'FLASHING' })).status).toBe(400);
    expect((await put({ text: 'Hello' })).status).toBe(400);
    expect((await site()).body.announcement).toBeNull();
  });

  it('pauses sign-up before the ID service is asked anything, and opens it again', async () => {
    const paused = await call(admin, 'put', '/api/admin/settings/registration', { open: false, message: 'Sign-up is closed until Monday.' });
    expect(paused.status).toBe(200);
    expect((await site()).body).toMatchObject({ registrationOpen: false, registrationMessage: 'Sign-up is closed until Monday.' });

    const details = { ...card(people.sana), email: 'sana@example.test', password: NEW_PASSWORD, phone: '0300-1234567' };
    const refused = await call(request(app), 'post', '/api/auth/register', details);
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual({ error: 'Sign-up is closed until Monday.', code: 'REGISTRATION_PAUSED' });
    expect(await prisma.user.findUnique({ where: { email: 'sana@example.test' } })).toBeNull();
    // People who already have an account are not affected.
    await signIn('bank@test.local');

    await call(admin, 'put', '/api/admin/settings/registration', { open: true, message: '' });
    expect((await site()).body).toMatchObject({ registrationOpen: true, registrationMessage: null, idCheck: 'nadra' });
    expect((await call(request(app), 'post', '/api/auth/register', details)).status).toBe(201);
  });

  it('falls back to the normal settings if a stored one cannot be read', async () => {
    await prisma.setting.upsert({ where: { key: 'registration' }, update: { value: '{not json' }, create: { key: 'registration', value: '{not json' } });
    await prisma.setting.upsert({ where: { key: 'announcement' }, update: { value: '{"enabled":"yes"}' }, create: { key: 'announcement', value: '{"enabled":"yes"}' } });
    siteSettings.forget();
    expect((await site()).body).toEqual({ announcement: null, registrationOpen: true, registrationMessage: null, idCheck: 'nadra' });
    await prisma.setting.deleteMany();
    siteSettings.forget();
  });
});

describe('the activity log', () => {
  let auditor: Client;
  beforeAll(async () => {
    auditor = await signIn('auditor@test.local');
  });

  it('is open to the super admin and the auditor, and to nobody else', async () => {
    expect((await call(admin, 'get', '/api/audit')).status).toBe(200);
    expect((await call(auditor, 'get', '/api/audit')).status).toBe(200);
    expect((await call(request(app), 'get', '/api/audit')).status).toBe(401);
    for (const email of ['bank@test.local', 'lab@test.local', 'ward@test.local']) {
      expect((await call(await signIn(email), 'get', '/api/audit')).status, email).toBe(403);
    }
  });

  it('lists the newest line first, a page at a time, with who did it', async () => {
    const res = await call(auditor, 'get', '/api/audit?pageSize=5');
    expect(res.body.items).toHaveLength(5);
    expect(res.body.total).toBeGreaterThan(50);
    const times = res.body.items.map((line: { at: string }) => Date.parse(line.at));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(res.body.items[0]).toMatchObject({ action: 'LOGIN', entity: 'User', by: { role: expect.any(String), fullName: expect.any(String) } });
    expect(res.body.items[0].ip).toMatch(/^10\./);
    const second = await call(auditor, 'get', '/api/audit?pageSize=5&page=2');
    expect(second.body.items[0].id).not.toBe(res.body.items[0].id);
  });

  it('narrows to one part of the system', async () => {
    const adminLines = await call(auditor, 'get', '/api/audit?group=ADMIN&pageSize=100');
    expect(adminLines.body.total).toBeGreaterThan(10);
    for (const line of adminLines.body.items) expect(line.action).toMatch(/^ADMIN_/);

    const signIns = await call(auditor, 'get', '/api/audit?group=SIGN_IN&pageSize=100');
    for (const line of signIns.body.items) expect(['LOGIN', 'LOGIN_FAILED', 'LOGIN_REFUSED', 'LOGOUT']).toContain(line.action);

    const accounts = await call(auditor, 'get', '/api/audit?group=ACCOUNTS&pageSize=100');
    expect(accounts.body.items.map((line: { action: string }) => line.action)).toContain('PASSWORD_SET');
  });

  it('shows only what was refused, when asked', async () => {
    const res = await call(auditor, 'get', '/api/audit?problems=1&pageSize=100');
    expect(res.body.total).toBeGreaterThan(5);
    for (const line of res.body.items) expect(line.action).toMatch(/_(FAILED|REFUSED|BLOCKED)$/);
  });

  it('searches by a name, an action in plain words, and one person', async () => {
    const byName = await call(auditor, 'get', '/api/audit?q=asma&pageSize=100');
    expect(byName.body.total).toBeGreaterThan(10);
    for (const line of byName.body.items) expect(line.by?.fullName).toBe('Asma Admin');

    const byAction = await call(auditor, 'get', '/api/audit?q=turned%20off');
    expect(byAction.body.items.map((line: { action: string }) => line.action)).toContain('ADMIN_USER_TURNED_OFF');

    const one = await call(auditor, 'get', `/api/audit?userId=${adminId}&group=SIGN_IN`);
    for (const line of one.body.items) expect(line.by.id).toBe(adminId);
  });

  it('narrows to a range of days, counted in Pakistan time', async () => {
    const day = (offset: number) => new Date(Date.now() + 5 * 3600 * 1000 + offset * 86400000).toISOString().slice(0, 10);
    expect((await call(auditor, 'get', `/api/audit?from=${day(0)}&to=${day(0)}`)).body.total).toBeGreaterThan(50);
    expect((await call(auditor, 'get', `/api/audit?from=${day(1)}`)).body.total).toBe(0);
    expect((await call(auditor, 'get', `/api/audit?to=${day(-1)}`)).body.total).toBe(0);
    expect((await call(auditor, 'get', '/api/audit?from=22-12-2026')).status).toBe(400);
  });

  it('treats what is typed in the search box as text, never as a query', async () => {
    const res = await call(auditor, 'get', `/api/audit?q=${encodeURIComponent("' OR 1=1 --")}`);
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
  });

  it('cannot be changed or emptied through the API', async () => {
    const first = (await call(admin, 'get', '/api/audit?pageSize=1')).body.items[0];
    const before = await prisma.auditLog.count();
    for (const [method, path] of [['delete', `/api/audit/${first.id}`], ['delete', '/api/audit'], ['put', `/api/audit/${first.id}`], ['post', '/api/audit']] as const) {
      expect((await call(admin, method, path, method === 'delete' ? undefined : { action: 'NOTHING' })).status).toBe(404);
    }
    expect(await prisma.auditLog.count()).toBeGreaterThanOrEqual(before);
  });

  it('holds no password, code or full CNIC', async () => {
    const everything = JSON.stringify(await prisma.auditLog.findMany());
    expect(everything).not.toContain(PASSWORD);
    expect(everything).not.toContain(NEW_PASSWORD);
    expect(everything).not.toContain(people.sana.cnic);
  });
});
