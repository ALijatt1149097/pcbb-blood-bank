// API tests. They need a PostgreSQL database in DATABASE_URL (use a throwaway
// one: the tests delete all rows). The ID service is replaced with a stub.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';

vi.mock('./lib/nadra.js', async (original) => {
  const { withFakeNadra } = await import('./test-support/fakeNadra.js');
  return withFakeNadra(await original<typeof import('./lib/nadra.js')>());
});

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const app = createApp();
const PASSWORD = 'Correct-Horse-42';

// Sign in once per account and reuse the session, because the API limits
// how many sign-in attempts one address may make.
const sessions = new Map<string, ReturnType<typeof request.agent>>();
async function signIn(email: string) {
  const existing = sessions.get(email);
  if (existing) return existing;
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  sessions.set(email, agent);
  return agent;
}

beforeAll(async () => {
  await prisma.auditLog.deleteMany();
  await prisma.failedIdentityCheck.deleteMany();
  await prisma.donation.deleteMany();
  await prisma.donor.deleteMany();
  await prisma.user.deleteMany();
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  await prisma.user.createMany({
    data: [
      { email: 'bank@test.local', fullName: 'Bank', role: 'BANK_STAFF', passwordHash },
      { email: 'auditor@test.local', fullName: 'Auditor', role: 'AUDITOR', passwordHash },
      { email: 'hospital@test.local', fullName: 'Hospital', role: 'HOSPITAL_STAFF', passwordHash },
    ],
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('authentication', () => {
  it('rejects a wrong password', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'bank@test.local', password: 'nope' });
    expect(res.status).toBe(401);
  });

  it('gives the same answer for an unknown email', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'ghost@test.local', password: 'nope' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Wrong email or password');
  });

  it('signs in and sets an httpOnly cookie', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'bank@test.local', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.role).toBe('BANK_STAFF');
    expect(res.body.passwordHash).toBeUndefined();
    expect(String(res.headers['set-cookie'])).toMatch(/HttpOnly/);
  });

  it('blocks donor routes without a session', async () => {
    const res = await request(app).get('/api/donors');
    expect(res.status).toBe(401);
  });

  it('rejects a forged token', async () => {
    const res = await request(app).get('/api/auth/me').set('Cookie', 'pcbb_session=not.a.token');
    expect(res.status).toBe(401);
  });

  it('tells a visitor that nobody is signed in, without treating it as an error', async () => {
    const res = await request(app).get('/api/auth/session');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ user: null });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('treats a forged token as nobody, not as somebody', async () => {
    const res = await request(app).get('/api/auth/session').set('Cookie', 'pcbb_session=not.a.token');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ user: null });
  });

  it('tells a signed-in person who they are, and nothing secret', async () => {
    const res = await (await signIn('bank@test.local')).get('/api/auth/session');
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email: 'bank@test.local', role: 'BANK_STAFF' });
    expect(Object.keys(res.body.user).sort()).toEqual(['email', 'fullName', 'hospital', 'id', 'nadraVerified', 'role']);
  });
});

describe('donor registry', () => {
  it('lets bank staff register a donor using ID service details', async () => {
    const bank = await signIn('bank@test.local');
    const res = await bank.post('/api/donors').send({
      cnic: '35202-1111111-1', bloodGroup: 'O-', phone: '0300-1234567',
      fullName: 'Ignored Name', // identity must come from the ID service
    });
    expect(res.status).toBe(201);
    expect(res.body.fullName).toBe('Test Adult');
    expect(res.body.nadraVerified).toBe(true);
  });

  it('refuses the same CNIC twice', async () => {
    const bank = await signIn('bank@test.local');
    const res = await bank.post('/api/donors').send({ cnic: '35202-1111111-1', bloodGroup: 'O-', phone: '0300-1234567' });
    expect(res.status).toBe(409);
  });

  it('refuses a CNIC the ID service does not know', async () => {
    const bank = await signIn('bank@test.local');
    const res = await bank.post('/api/donors').send({ cnic: '35202-9999999-9', bloodGroup: 'A+', phone: '0300-1234567' });
    expect(res.status).toBe(422);
  });

  it('refuses a donor under 18', async () => {
    const bank = await signIn('bank@test.local');
    const res = await bank.post('/api/donors').send({ cnic: '35202-2222222-2', bloodGroup: 'A+', phone: '0300-1234567' });
    expect(res.status).toBe(422);
  });

  it('validates blood group and phone', async () => {
    const bank = await signIn('bank@test.local');
    const res = await bank.post('/api/donors').send({ cnic: '35202-1111111-1', bloodGroup: 'Z+', phone: '123' });
    expect(res.status).toBe(400);
  });

  it('lets an auditor read but not write', async () => {
    const auditor = await signIn('auditor@test.local');
    expect((await auditor.get('/api/donors')).status).toBe(200);
    const res = await auditor.post('/api/donors').send({ cnic: '35202-1111111-1', bloodGroup: 'O-', phone: '0300-1234567' });
    expect(res.status).toBe(403);
  });

  it('keeps hospital staff out of donor records', async () => {
    const hospital = await signIn('hospital@test.local');
    expect((await hospital.get('/api/donors')).status).toBe(403);
  });

  it('treats SQL in the search box as plain text', async () => {
    const bank = await signIn('bank@test.local');
    const res = await bank.get('/api/donors').query({ search: "' OR '1'='1" });
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(0);
  });

  it('locks out repeated sign-in attempts', async () => {
    let last = 0;
    for (let i = 0; i < 12; i++) {
      last = (await request(app).post('/api/auth/login').send({ email: 'bank@test.local', password: 'guess' })).status;
    }
    expect(last).toBe(429);
  });

  it('records actions in the audit log', async () => {
    const created = await prisma.auditLog.count({ where: { action: 'CREATE', entity: 'Donor' } });
    expect(created).toBe(1);
  });
});

describe('visitor address behind a proxy', () => {
  // The sign-in limiter and the audit log both need the visitor's real
  // address. Our own proxy adds it to the END of the X-Forwarded-For header.
  // Anything before that was typed by the visitor and must not be believed.
  it('records the address our proxy added, not one the visitor made up', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '6.6.6.6, 203.0.113.9')
      .send({ email: 'bank@test.local', password: 'nope' });
    expect(res.status).toBe(401);
    expect(await prisma.auditLog.count({ where: { action: 'LOGIN_FAILED', ip: '203.0.113.9' } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { ip: '6.6.6.6' } })).toBe(0);
  });
});
