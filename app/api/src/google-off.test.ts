// "Continue with Google" is optional. These tests run the API the way it
// runs before anyone has given it a Google client ID: everything about
// Google must say "not here", and nothing else may change.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';

delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;

const { createApp } = await import('./app.js');
const { config } = await import('./config.js');
const { prisma } = await import('./lib/prisma.js');
const { emptyDatabase } = await import('./test-support/db.js');
const app = createApp();

const PASSWORD = 'Correct-Horse-42';

beforeAll(async () => {
  await emptyDatabase();
  await prisma.user.create({ data: { email: 'bank@test.local', fullName: 'Bank', role: 'BANK_STAFF', passwordHash: await bcrypt.hash(PASSWORD, 4) } });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Google sign-in switched off', () => {
  it('is off unless both values are given', () => {
    expect(config.google).toBeNull();
  });

  it('tells the web app not to show the button', async () => {
    const res = await request(app).get('/api/auth/google');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ enabled: false, pending: null });
  });

  it('sends nobody to Google', async () => {
    const res = await request(app).get('/api/auth/google/start');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/login?google=off');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('answers a visit to the way back with "off" as well', async () => {
    const res = await request(app).get('/api/auth/google/callback').query({ code: 'x', state: 'y' });
    expect(res.headers.location).toBe('/login?google=off');
  });

  it('refuses the steps that follow a Google sign-in', async () => {
    const card = { cnic: '35202-1111111-1', dateOfBirth: '1990-05-05', cnicIssueDate: '2020-01-15', phone: '0300-1234567' };
    expect((await request(app).post('/api/auth/google/register').send(card)).status).toBe(401);
    expect((await request(app).post('/api/auth/google/connect').send({ email: 'bank@test.local', password: PASSWORD })).status).toBe(401);
    expect((await request(app).post('/api/auth/google/app/start')).status).toBe(404);
    expect((await request(app).post('/api/auth/google/app/finish').send({ idToken: 'x'.repeat(40) })).status).toBe(404);
  });

  it('does not offer to connect Google from My account', async () => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/login').send({ email: 'bank@test.local', password: PASSWORD })).status).toBe(200);
    const res = await agent.post('/api/auth/google/link').send({ currentPassword: PASSWORD });
    expect(res.status).toBe(404);
    const account = await agent.get('/api/account');
    expect(account.body.user).toMatchObject({ hasPassword: true, google: null });
  });

  it('leaves signing in with a password exactly as it was', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'bank@test.local', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ email: 'bank@test.local', role: 'BANK_STAFF' });
    expect(await request(app).get('/api/auth/session').then((r) => r.body)).toEqual({ user: null });
  });
});
