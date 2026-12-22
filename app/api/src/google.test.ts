// Tests for "Continue with Google". Google itself is a stand-in here: the
// test makes its own signing key, publishes the public half the way Google
// does, and plays Google's two addresses (the code swap and the key list).
// Everything on our side is the real code, so each check on Google's answer
// is exercised for real. Like the other API tests these need a throwaway
// PostgreSQL database in DATABASE_URL.
import { createHash, generateKeyPairSync } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import type { Citizen } from './lib/nadra.js';

const CLIENT_ID = 'pcbb-test.apps.googleusercontent.com';
const CLIENT_SECRET = 'test-client-secret';
const SITE = 'https://pcbb.test';
const REDIRECT = `${SITE}/api/auth/google/callback`;
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

// Settings are read once, when the app is loaded, so they come first.
process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
process.env.GOOGLE_CLIENT_SECRET = CLIENT_SECRET;
process.env.WEB_ORIGIN = SITE;

vi.mock('./lib/nadra.js', async (original) => {
  const { withFakeNadra } = await import('./test-support/fakeNadra.js');
  return withFakeNadra(await original<typeof import('./lib/nadra.js')>());
});

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { forgetGoogleKeys } = await import('./lib/google.js');
const { siteSettings } = await import('./lib/settings.js');
const { card, people } = await import('./test-support/fakeNadra.js');
const { emptyDatabase } = await import('./test-support/db.js');
const app = createApp();

type Agent = ReturnType<typeof request.agent>;
const STAFF_PASSWORD = 'Correct-Horse-42';
const GOOD_PASSWORD = 'river-Stone-2026';

// Each call arrives from its own made-up address, so the per-address limits
// do not get in the way of testing one rule at a time.
let addressCounter = 0;
const freshAddress = () => `10.9.${(addressCounter >> 8) & 255}.${addressCounter++ & 255}`;
const post = (client: Agent, path: string, body: object = {}) => client.post(path).set('X-Forwarded-For', freshAddress()).send(body);
const get = (client: Agent, path: string) => client.get(path).set('X-Forwarded-For', freshAddress());

// ------------------------------------------------------------ Stand-in Google

const signingKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const strangerKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KEY_ID = 'google-key-1';
let published: object[] = [{ ...signingKey.publicKey.export({ format: 'jwk' }), kid: KEY_ID, use: 'sig', alg: 'RS256' }];

interface GoogleAccount {
  sub: string;
  email: string;
  verified?: boolean;
}
type Claims = Record<string, unknown>;
/** Lets a test make Google's statement wrong in one particular way. */
interface Tweak {
  claims?: Claims;
  sign?: (claims: Claims) => string;
}

const signed = (claims: Claims) => jwt.sign(claims, signingKey.privateKey, { algorithm: 'RS256', keyid: KEY_ID, expiresIn: 3600 });

function idToken(account: GoogleAccount, nonce: string | null, tweak: Tweak = {}): string {
  const claims: Claims = {
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    azp: CLIENT_ID,
    sub: account.sub,
    email: account.email,
    email_verified: account.verified ?? true,
    nonce,
    ...tweak.claims,
  };
  return (tweak.sign ?? signed)(claims);
}

let googleDown = false;
let keyListRequests = 0;
let codeCounter = 0;
/** Codes Google has handed out and not yet swapped: the statement, and the PKCE hash it was shown. */
const codes = new Map<string, { idToken: string; challenge: string }>();

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function standInGoogle(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (googleDown) throw new TypeError('fetch failed');
  if (url === CERTS_URL) {
    keyListRequests++;
    return json({ keys: published });
  }
  if (url === TOKEN_URL && init?.method === 'POST') {
    const form = new URLSearchParams(String(init.body));
    const issued = codes.get(form.get('code') ?? '');
    codes.delete(form.get('code') ?? ''); // a code works once
    const pkceOk = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') === issued?.challenge;
    const ours =
      form.get('grant_type') === 'authorization_code' &&
      form.get('client_id') === CLIENT_ID &&
      form.get('client_secret') === CLIENT_SECRET &&
      form.get('redirect_uri') === REDIRECT;
    if (!issued || !pkceOk || !ours) return json({ error: 'invalid_grant' }, 400);
    return json({ id_token: issued.idToken, access_token: 'not-used', token_type: 'Bearer', expires_in: 3599 });
  }
  throw new Error(`The API made a request the tests did not expect: ${url}`);
}

/** Step 1: the browser is sent to Google. Returns the Google address it was sent to. */
async function start(agent: Agent, next?: string): Promise<URL> {
  const res = await get(agent, `/api/auth/google/start${next ? `?next=${encodeURIComponent(next)}` : ''}`);
  expect(res.status).toBe(302);
  return new URL(res.headers.location);
}

/** Step 2: the person signs in at Google, which hands out a one-time code. */
function codeFrom(googlePage: URL, account: GoogleAccount, tweak?: Tweak): string {
  const code = `code-${++codeCounter}`;
  codes.set(code, {
    idToken: idToken(account, googlePage.searchParams.get('nonce'), tweak),
    challenge: googlePage.searchParams.get('code_challenge') ?? '',
  });
  return code;
}

/** Step 3: Google sends the browser back to us with the code and the state. */
const comeBack = (agent: Agent, googlePage: URL, code: string, state = googlePage.searchParams.get('state') ?? '') =>
  get(agent, '/api/auth/google/callback').query({ code, state });

/** All three steps. Returns our answer to the browser coming back. */
async function throughGoogle(agent: Agent, account: GoogleAccount, tweak?: Tweak, next?: string) {
  const googlePage = await start(agent, next);
  return comeBack(agent, googlePage, codeFrom(googlePage, account, tweak));
}

/** A fresh browser that has been through Google with an account PCBB does not know yet. */
async function arriveNew(account: GoogleAccount): Promise<Agent> {
  const agent = request.agent(app);
  const res = await throughGoogle(agent, account);
  expect(res.headers.location).toBe('/register/google');
  return agent;
}

const newPerson = (c: Citizen, extra: object = {}) => ({ ...card(c), phone: '0300-1234567', ...extra });
const whoAmI = async (agent: Agent) => (await get(agent, '/api/auth/session')).body.user;
const lastAudit = (action: string) => prisma.auditLog.findFirst({ where: { action }, orderBy: { createdAt: 'desc' } });
const auditCount = (action: string) => prisma.auditLog.count({ where: { action } });

const amna: GoogleAccount = { sub: '100000000000000000001', email: 'Amna.Tester@gmail.com' };
const bilal: GoogleAccount = { sub: '100000000000000000002', email: 'bilal.g@gmail.com' };
const stranger: GoogleAccount = { sub: '100000000000000000003', email: 'someone.else@gmail.com' };
const hira: GoogleAccount = { sub: '100000000000000000004', email: 'hira.g@gmail.com' };
const usman: GoogleAccount = { sub: '100000000000000000005', email: 'usman.g@gmail.com' };
const racer: GoogleAccount = { sub: '100000000000000000006', email: 'racer.g@gmail.com' };

beforeAll(async () => {
  vi.stubGlobal('fetch', standInGoogle);
  await emptyDatabase();
  const passwordHash = await bcrypt.hash(STAFF_PASSWORD, 4);
  await prisma.user.createMany({
    data: [
      { email: 'bank@test.local', fullName: 'Bank', role: 'BANK_STAFF', passwordHash },
      { email: 'lab@test.local', fullName: 'Lab', role: 'LAB_TECH', passwordHash },
    ],
  });
});

beforeEach(() => {
  googleDown = false;
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await prisma.$disconnect();
});

describe('going to Google', () => {
  it('tells the web app that Google sign-in is on', async () => {
    const res = await get(request.agent(app), '/api/auth/google');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ enabled: true, pending: null });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('sends the browser to Google with our client ID, the least data asked for, and the three protections', async () => {
    const agent = request.agent(app);
    const res = await get(agent, '/api/auth/google/start');
    const page = new URL(res.headers.location);
    expect(page.origin + page.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    const q = page.searchParams;
    expect(q.get('client_id')).toBe(CLIENT_ID);
    expect(q.get('redirect_uri')).toBe(REDIRECT);
    expect(q.get('response_type')).toBe('code');
    expect(q.get('scope')).toBe('openid email'); // no name, no photo, nothing else
    expect(q.get('prompt')).toBe('select_account');
    expect(q.get('code_challenge_method')).toBe('S256');
    for (const name of ['state', 'nonce', 'code_challenge']) expect(q.get(name)).toMatch(/^[\w-]{43}$/);
    expect(new Set([q.get('state'), q.get('nonce'), q.get('code_challenge')]).size).toBe(3);
    // The client secret never travels through the browser.
    expect(res.headers.location).not.toContain(CLIENT_SECRET);

    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('pcbb_google_flow='))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\/api\/auth\/google/);
    expect(cookie).toMatch(/Max-Age=600/);
  });

  it('gives every attempt its own secrets', async () => {
    const one = await start(request.agent(app));
    const two = await start(request.agent(app));
    for (const name of ['state', 'nonce', 'code_challenge']) {
      expect(one.searchParams.get(name)).not.toBe(two.searchParams.get(name));
    }
  });
});

describe('coming back from Google', () => {
  it('holds a Google account that PCBB does not know for the one more step, and signs nobody in', async () => {
    const agent = request.agent(app);
    const res = await throughGoogle(agent, amna);
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/register/google');
    expect(await whoAmI(agent)).toBeNull();
    // The web app can show which Google account it is. The address is kept in lower case.
    expect((await get(agent, '/api/auth/google')).body).toEqual({ enabled: true, pending: { email: 'amna.tester@gmail.com' } });
    expect(await prisma.user.count({ where: { googleSub: amna.sub } })).toBe(0);
  });

  it('drops a sign-in whose state is not the one this browser was given', async () => {
    const agent = request.agent(app);
    const page = await start(agent);
    const before = await auditCount('GOOGLE_SIGN_IN_FAILED');
    const res = await comeBack(agent, page, codeFrom(page, amna), 'state-made-up-by-an-attacker');
    expect(res.headers.location).toBe('/login?google=expired');
    expect(await auditCount('GOOGLE_SIGN_IN_FAILED')).toBe(before + 1);
    expect((await get(agent, '/api/auth/google')).body.pending).toBeNull();
  });

  it('drops a sign-in that was started in another browser', async () => {
    const victim = request.agent(app);
    const attacker = request.agent(app);
    const page = await start(attacker);
    // The attacker sends the victim a link to the last step of the attacker's own sign-in.
    const res = await comeBack(victim, page, codeFrom(page, stranger));
    expect(res.headers.location).toBe('/login?google=expired');
    expect(await whoAmI(victim)).toBeNull();
    expect((await get(victim, '/api/auth/google')).body.pending).toBeNull();
  });

  it('lets one attempt come back once only', async () => {
    const agent = request.agent(app);
    const page = await start(agent);
    expect((await comeBack(agent, page, codeFrom(page, amna))).headers.location).toBe('/register/google');
    expect((await comeBack(agent, page, codeFrom(page, amna))).headers.location).toBe('/login?google=expired');
  });

  it('says so when the person pressed Cancel at Google', async () => {
    const agent = request.agent(app);
    const page = await start(agent);
    const res = await get(agent, '/api/auth/google/callback').query({ error: 'access_denied', state: page.searchParams.get('state') });
    expect(res.headers.location).toBe('/login?google=cancelled');
  });

  it('proves to Google that the code is ours: client secret, and the PKCE verifier that matches the first step', async () => {
    // The stand-in refuses the swap unless all of those are right, as Google does.
    const agent = request.agent(app);
    const page = await start(agent);
    const code = codeFrom(page, amna);
    codes.get(code)!.challenge = 'a-challenge-from-some-other-attempt';
    const res = await comeBack(agent, page, code);
    expect(res.headers.location).toBe('/login?google=failed');
    expect((await lastAudit('GOOGLE_SIGN_IN_FAILED'))?.detail).toBe('Google refused the code: invalid_grant');
  });

  it('refuses a code that was already used', async () => {
    const agent = request.agent(app);
    const page = await start(agent);
    const code = codeFrom(page, amna);
    codes.delete(code); // somebody else swapped it first
    expect((await comeBack(agent, page, code)).headers.location).toBe('/login?google=failed');
  });

  const now = () => Math.floor(Date.now() / 1000);
  const wrongStatements: [string, Tweak, string][] = [
    ['signed by somebody who is not Google', { sign: (c) => jwt.sign(c, strangerKey.privateKey, { algorithm: 'RS256', keyid: KEY_ID, expiresIn: 3600 }) }, 'failed'],
    ['signed with a key Google does not publish', { sign: (c) => jwt.sign(c, strangerKey.privateKey, { algorithm: 'RS256', keyid: 'made-up-key', expiresIn: 3600 }) }, 'failed'],
    ['not signed at all', { sign: (c) => jwt.sign(c, '', { algorithm: 'none', keyid: KEY_ID, expiresIn: 3600 }) }, 'failed'],
    [
      'signed with a shared secret instead of Google\'s private key',
      { sign: (c) => jwt.sign(c, signingKey.publicKey.export({ type: 'spki', format: 'pem' }).toString(), { algorithm: 'HS256', keyid: KEY_ID, expiresIn: 3600 }) },
      'failed',
    ],
    ['written for a different website', { claims: { aud: 'another-site.apps.googleusercontent.com' } }, 'failed'],
    ['handed to a different website', { claims: { aud: [CLIENT_ID, 'another-site.apps.googleusercontent.com'], azp: 'another-site.apps.googleusercontent.com' } }, 'failed'],
    ['not from Google', { claims: { iss: 'https://accounts.evil.example' } }, 'failed'],
    ['made for a different sign-in attempt', { claims: { nonce: 'the-nonce-of-another-attempt' } }, 'failed'],
    ['without a nonce', { claims: { nonce: undefined } }, 'failed'],
    ['already expired', { sign: (c) => jwt.sign({ ...c, iat: now() - 7200, exp: now() - 3600 }, signingKey.privateKey, { algorithm: 'RS256', keyid: KEY_ID }) }, 'failed'],
    ['made half an hour ago', { sign: (c) => jwt.sign({ ...c, iat: now() - 1800, exp: now() + 1800 }, signingKey.privateKey, { algorithm: 'RS256', keyid: KEY_ID }) }, 'failed'],
    ['without an expiry time', { sign: (c) => jwt.sign(c, signingKey.privateKey, { algorithm: 'RS256', keyid: KEY_ID }) }, 'failed'],
    ['without an account number', { claims: { sub: undefined } }, 'failed'],
    ['without an email address', { claims: { email: undefined } }, 'failed'],
    ['about an email address Google has not verified', { claims: { email_verified: false } }, 'unverified'],
  ];
  it.each(wrongStatements)('does not believe a statement that is %s', async (_what, tweak, note) => {
    const agent = request.agent(app);
    const before = await auditCount('GOOGLE_SIGN_IN_FAILED');
    const res = await throughGoogle(agent, amna, tweak);
    expect(res.headers.location).toBe(`/login?google=${note}`);
    expect(await whoAmI(agent)).toBeNull();
    expect((await get(agent, '/api/auth/google')).body.pending).toBeNull();
    expect(await auditCount('GOOGLE_SIGN_IN_FAILED')).toBe(before + 1);
  });

  it('does not accept garbage in place of a statement', async () => {
    const agent = request.agent(app);
    const res = await throughGoogle(agent, amna, { sign: () => 'this.is.not-a-token' });
    expect(res.headers.location).toBe('/login?google=failed');
  });

  it('fails politely when Google cannot be reached', async () => {
    const agent = request.agent(app);
    const page = await start(agent);
    const code = codeFrom(page, amna);
    googleDown = true;
    const res = await comeBack(agent, page, code);
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/login?google=unreachable');
  });

  it('never writes an email address or a token into the audit log', async () => {
    const lines = await prisma.auditLog.findMany({ where: { action: 'GOOGLE_SIGN_IN_FAILED' } });
    expect(lines.length).toBeGreaterThan(10);
    for (const line of lines) {
      expect(line.detail).not.toMatch(/@|eyJ/);
    }
  });

  it("fetches Google's keys once and keeps them", async () => {
    forgetGoogleKeys();
    keyListRequests = 0;
    await throughGoogle(request.agent(app), amna);
    await throughGoogle(request.agent(app), amna);
    await throughGoogle(request.agent(app), amna);
    expect(keyListRequests).toBe(1);
  });

  it('does not ask Google again for every statement that names an unknown key', async () => {
    const before = keyListRequests;
    const tweak: Tweak = { sign: (c) => jwt.sign(c, strangerKey.privateKey, { algorithm: 'RS256', keyid: 'made-up-key', expiresIn: 3600 }) };
    await throughGoogle(request.agent(app), amna, tweak);
    await throughGoogle(request.agent(app), amna, tweak);
    expect(keyListRequests).toBe(before);
  });

  it('follows Google when it replaces its keys', async () => {
    const nextKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const previous = published;
    published = [{ ...nextKey.publicKey.export({ format: 'jwk' }), kid: 'google-key-2', use: 'sig', alg: 'RS256' }];
    forgetGoogleKeys(); // what an hour's passing does on a real server
    const withNewKey: Tweak = { sign: (c) => jwt.sign(c, nextKey.privateKey, { algorithm: 'RS256', keyid: 'google-key-2', expiresIn: 3600 }) };
    expect((await throughGoogle(request.agent(app), amna, withNewKey)).headers.location).toBe('/register/google');
    // The retired key is no longer believed.
    expect((await throughGoogle(request.agent(app), amna)).headers.location).toBe('/login?google=failed');
    published = previous;
    forgetGoogleKeys();
  });
});

describe('a person who is new to PCBB', () => {
  let recoveryCode = '';

  it('cannot skip Google: the last step needs a Google sign-in that just happened', async () => {
    const res = await post(request.agent(app), '/api/auth/google/register', newPerson(people.adult));
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/run out of time/);
  });

  it('is still refused when the ID service does not know the card', async () => {
    const agent = await arriveNew(amna);
    const res = await post(agent, '/api/auth/google/register', { cnic: '35202-0000000-0', dateOfBirth: '1990-01-01', cnicIssueDate: '2020-01-01', phone: '0300-1234567' });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/could not verify these details with NADRA/);
    expect(await whoAmI(agent)).toBeNull();
  });

  it('is refused with a wrong date on a real card, and with a blocked card', async () => {
    const agent = await arriveNew(amna);
    const wrongDate = await post(agent, '/api/auth/google/register', newPerson(people.adult, { dateOfBirth: '1990-05-06' }));
    expect(wrongDate.status).toBe(422);
    const blocked = await post(agent, '/api/auth/google/register', newPerson(people.blocked));
    expect(blocked.status).toBe(422);
    expect(blocked.body.error).toBe(wrongDate.body.error); // one message, whatever was wrong
  });

  it('gets an account after the NADRA check, with no password, and is signed in', async () => {
    const agent = await arriveNew(amna);
    const res = await post(agent, '/api/auth/google/register', newPerson(people.adult, { bloodGroup: 'B+' }));
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: 'amna.tester@gmail.com', fullName: 'Test Adult', role: 'DONOR', nadraVerified: true });
    expect(res.body.recoveryCode).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
    recoveryCode = res.body.recoveryCode;
    expect(JSON.stringify(res.body)).not.toContain(amna.sub);

    expect(await whoAmI(agent)).toMatchObject({ email: 'amna.tester@gmail.com', role: 'DONOR' });
    // The Google sign-in that was waiting is used up.
    expect((await get(agent, '/api/auth/google')).body.pending).toBeNull();

    const user = await prisma.user.findUniqueOrThrow({ where: { googleSub: amna.sub }, include: { donor: true } });
    expect(user.passwordHash).toBeNull();
    expect(user.passwordChangedAt).toBeNull();
    expect(user.googleEmail).toBe('amna.tester@gmail.com');
    expect(user.cnicHash).not.toBeNull();
    expect(user.nadraVerifiedAt).not.toBeNull();
    expect(user.recoveryCodeHash).not.toBeNull();
    expect(user.donor).toMatchObject({ fullName: 'Test Adult', bloodGroup: 'B+', nadraVerified: true });
    expect((await lastAudit('REGISTER'))?.detail).toMatch(/Google/);
  });

  it('is signed straight in by Google from then on, and taken to the page they asked for', async () => {
    const agent = request.agent(app);
    const res = await throughGoogle(agent, amna, undefined, '/account');
    expect(res.headers.location).toBe('/account');
    expect(await whoAmI(agent)).toMatchObject({ fullName: 'Test Adult' });
    const line = await lastAudit('LOGIN');
    expect(line?.detail).toBe('with Google');
    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('pcbb_session='))!;
    expect(cookie).toMatch(/HttpOnly/i);
  });

  it.each(['//evil.example/x', 'https://evil.example/x', '/\\evil.example', 'javascript:alert(1)'])(
    'is never sent to another website after signing in (%s)',
    async (next) => {
      const res = await throughGoogle(request.agent(app), amna, undefined, next);
      expect(res.headers.location).toBe('/dashboard');
    },
  );

  it('is recognised by Google\'s account number, not by the email address', async () => {
    // The person changed the address of their Google account. Same account, same PCBB account.
    const agent = request.agent(app);
    await throughGoogle(agent, { sub: amna.sub, email: 'amna.new.address@gmail.com' });
    expect(await whoAmI(agent)).toMatchObject({ fullName: 'Test Adult' });
    // Somebody else's Google account with the old address written on it opens nothing.
    const other = request.agent(app);
    const res = await throughGoogle(other, { sub: '999999999999999999999', email: 'amna.tester@gmail.com' });
    expect(res.headers.location).toBe('/register/google');
    expect(await whoAmI(other)).toBeNull();
  });

  it('cannot be signed in to with a password, because there is none', async () => {
    for (const password of ['', 'null', 'undefined', GOOD_PASSWORD]) {
      const res = await post(request.agent(app), '/api/auth/login', { email: 'amna.tester@gmail.com', password });
      expect([400, 401]).toContain(res.status);
    }
  });

  it('still gets one account per CNIC: a second Google account cannot register the same card', async () => {
    const agent = await arriveNew(stranger);
    const res = await post(agent, '/api/auth/google/register', newPerson(people.adult));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ACCOUNT_EXISTS');
    expect(await whoAmI(agent)).toBeNull();
    // Knowing the card details did not attach the second Google account to the first person's account.
    expect(await prisma.user.count({ where: { googleSub: stranger.sub } })).toBe(0);
  });

  it('cannot take a login ID that another account already uses', async () => {
    const agent = await arriveNew({ sub: '100000000000000000099', email: 'bank@test.local' });
    const res = await post(agent, '/api/auth/google/register', newPerson(people.sana));
    expect(res.status).toBe(409);
    expect(await prisma.user.count({ where: { cnicHash: { not: null }, email: 'bank@test.local' } })).toBe(0);
  });

  it('shows the Google connection in My account, without Google\'s number for it', async () => {
    const agent = request.agent(app);
    await throughGoogle(agent, amna);
    const res = await get(agent, '/api/account');
    expect(res.body.user.hasPassword).toBe(false);
    expect(res.body.user.google.email).toBe('amna.tester@gmail.com');
    expect(JSON.stringify(res.body)).not.toContain(amna.sub);
  });

  it('cannot remove Google while it is the only way in', async () => {
    const agent = request.agent(app);
    await throughGoogle(agent, amna);
    const res = await post(agent, '/api/auth/google/unlink', { currentPassword: '' });
    expect(res.status).toBe(403);
    expect(await prisma.user.count({ where: { googleSub: amna.sub } })).toBe(1);
  });

  it('can add a password with the recovery code, which then works once', async () => {
    const agent = request.agent(app);
    await throughGoogle(agent, amna);

    const wrong = await post(agent, '/api/account/password/first', { recoveryCode: 'AAAAA-BBBBB-CCCCC-DDDDD', newPassword: GOOD_PASSWORD });
    expect(wrong.status).toBe(403);
    const weak = await post(agent, '/api/account/password/first', { recoveryCode, newPassword: 'short' });
    expect(weak.status).toBe(400);

    const res = await post(agent, '/api/account/password/first', { recoveryCode, newPassword: GOOD_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.recoveryCode).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
    expect(res.body.recoveryCode).not.toBe(recoveryCode);
    expect(await whoAmI(agent)).toMatchObject({ fullName: 'Test Adult' }); // this device stays signed in

    const withPassword = await post(request.agent(app), '/api/auth/login', { email: 'amna.tester@gmail.com', password: GOOD_PASSWORD });
    expect(withPassword.status).toBe(200);
    // Both ways in now open the same account.
    const withGoogle = request.agent(app);
    await throughGoogle(withGoogle, amna);
    expect((await whoAmI(withGoogle)).id).toBe(withPassword.body.id);

    const again = await post(agent, '/api/account/password/first', { recoveryCode: res.body.recoveryCode, newPassword: 'another-Pass-2027' });
    expect(again.status).toBe(400);
    recoveryCode = res.body.recoveryCode;
  });

  it('can get back in with card details and the recovery code if the Google account is lost', async () => {
    const res = await post(request.agent(app), '/api/auth/recover/password', {
      ...card(people.adult), code: recoveryCode, newPassword: 'lake-Garden-2031',
    });
    expect(res.status).toBe(200);
    const login = await post(request.agent(app), '/api/auth/login', { email: 'amna.tester@gmail.com', password: 'lake-Garden-2031' });
    expect(login.status).toBe(200);
  });

  it('lets only one of two requests arriving together create the account', async () => {
    const one = await arriveNew(racer);
    const two = await arriveNew(racer);
    const results = await Promise.all([
      post(one, '/api/auth/google/register', newPerson(people.racer)),
      post(two, '/api/auth/google/register', newPerson(people.racer)),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.user.count({ where: { googleSub: racer.sub } })).toBe(1);
  });
});

describe('a person who already has a PCBB account', () => {
  beforeAll(async () => {
    // Bilal and Hira created their accounts the usual way, with a password.
    for (const [c, email] of [[people.bilal, 'bilal@example.test'], [people.hira, 'hira.g@gmail.com']] as const) {
      const res = await post(request.agent(app), '/api/auth/register', { ...card(c), email, password: GOOD_PASSWORD, phone: '0300-1234567' });
      expect(res.status).toBe(201);
    }
  });

  it('is not let in just because the Google address equals a login ID', async () => {
    // Hira's login ID is hira.g@gmail.com. A Google sign-in with that address
    // does not open her account: the account has not been connected yet.
    const agent = request.agent(app);
    const res = await throughGoogle(agent, hira);
    expect(res.headers.location).toBe('/register/google');
    expect(await whoAmI(agent)).toBeNull();
    expect((await prisma.user.findUniqueOrThrow({ where: { email: 'hira.g@gmail.com' } })).googleSub).toBeNull();
  });

  it('cannot connect with a wrong password', async () => {
    const agent = await arriveNew(bilal);
    const res = await post(agent, '/api/auth/google/connect', { email: 'bilal@example.test', password: 'wrong-Password-1' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Wrong email or password');
    const unknown = await post(agent, '/api/auth/google/connect', { email: 'nobody@example.test', password: GOOD_PASSWORD });
    expect(unknown.body).toEqual(res.body); // the same answer, whether or not the account exists
    expect((await prisma.user.findUniqueOrThrow({ where: { email: 'bilal@example.test' } })).googleSub).toBeNull();
    expect(await whoAmI(agent)).toBeNull();
  });

  it('cannot connect without a Google sign-in that just happened', async () => {
    const res = await post(request.agent(app), '/api/auth/google/connect', { email: 'bilal@example.test', password: GOOD_PASSWORD });
    expect(res.status).toBe(401);
  });

  it('connects with the account\'s password, once, and Google opens the account from then on', async () => {
    const agent = await arriveNew(bilal);
    const res = await post(agent, '/api/auth/google/connect', { email: 'bilal@example.test', password: GOOD_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ email: 'bilal@example.test', fullName: 'Bilal Tester' });
    expect(await whoAmI(agent)).toMatchObject({ fullName: 'Bilal Tester' });
    expect((await lastAudit('GOOGLE_CONNECTED'))?.detail).toBe('b***@gmail.com');

    const later = request.agent(app);
    expect((await throughGoogle(later, bilal)).headers.location).toBe('/dashboard');
    expect(await whoAmI(later)).toMatchObject({ email: 'bilal@example.test' });
    // The password still works too.
    expect((await post(request.agent(app), '/api/auth/login', { email: 'bilal@example.test', password: GOOD_PASSWORD })).status).toBe(200);
  });

  it('keeps one Google account per PCBB account', async () => {
    // Bilal's account is connected to Bilal's Google. Another Google account cannot be put on top of it this way.
    const agent = await arriveNew(stranger);
    const res = await post(agent, '/api/auth/google/connect', { email: 'bilal@example.test', password: GOOD_PASSWORD });
    expect(res.status).toBe(409);
    expect((await prisma.user.findUniqueOrThrow({ where: { email: 'bilal@example.test' } })).googleSub).toBe(bilal.sub);
  });

  describe('from My account', () => {
    async function signedIn(email: string, password = GOOD_PASSWORD): Promise<Agent> {
      const agent = request.agent(app);
      expect((await post(agent, '/api/auth/login', { email, password })).status).toBe(200);
      return agent;
    }
    /** Confirms the password, goes through Google, and returns our answer to the browser coming back. */
    async function connect(agent: Agent, account: GoogleAccount, password = GOOD_PASSWORD) {
      const res = await post(agent, '/api/auth/google/link', { currentPassword: password });
      expect(res.status).toBe(200);
      const page = new URL(res.body.url);
      return comeBack(agent, page, codeFrom(page, account));
    }

    it('needs a signed-in person and their current password to start', async () => {
      expect((await post(request.agent(app), '/api/auth/google/link', { currentPassword: GOOD_PASSWORD })).status).toBe(401);
      const agent = await signedIn('hira.g@gmail.com');
      const res = await post(agent, '/api/auth/google/link', { currentPassword: 'wrong-Password-1' });
      expect(res.status).toBe(403);
      expect(res.body.url).toBeUndefined();
    });

    it('connects the Google account the person then signs in to', async () => {
      const agent = await signedIn('hira.g@gmail.com');
      const res = await connect(agent, hira);
      expect(res.headers.location).toBe('/account?google=connected');
      const account = (await get(agent, '/api/account')).body.user;
      expect(account.google.email).toBe('hira.g@gmail.com');
      expect(account.hasPassword).toBe(true);
      const later = request.agent(app);
      await throughGoogle(later, hira);
      expect(await whoAmI(later)).toMatchObject({ fullName: 'Hira Tester' });
    });

    it('refuses a Google account that already opens somebody else\'s account', async () => {
      const agent = await signedIn('bank@test.local', STAFF_PASSWORD);
      const res = await connect(agent, hira, STAFF_PASSWORD);
      expect(res.headers.location).toBe('/account?google=taken');
      expect((await prisma.user.findUniqueOrThrow({ where: { email: 'bank@test.local' } })).googleSub).toBeNull();
      expect((await prisma.user.findUniqueOrThrow({ where: { email: 'hira.g@gmail.com' } })).googleSub).toBe(hira.sub);
    });

    it('does not finish in a browser that is no longer signed in as the person who started', async () => {
      const agent = await signedIn('lab@test.local', STAFF_PASSWORD);
      const start = await post(agent, '/api/auth/google/link', { currentPassword: STAFF_PASSWORD });
      const page = new URL(start.body.url);
      // Somebody else signs in on the same browser before Google sends it back.
      expect((await post(agent, '/api/auth/login', { email: 'bank@test.local', password: STAFF_PASSWORD })).status).toBe(200);
      const res = await comeBack(agent, page, codeFrom(page, usman));
      expect(res.headers.location).toBe('/account?google=expired');
      expect(await prisma.user.count({ where: { googleSub: usman.sub } })).toBe(0);
    });

    it('does not let a "connect" come back as a sign-in, or the other way round', async () => {
      // A connect attempt that returns with an unknown Google account must not leave a waiting sign-up behind.
      const agent = await signedIn('lab@test.local', STAFF_PASSWORD);
      await post(agent, '/api/auth/logout');
      const fresh = request.agent(app);
      const page = await start(fresh);
      const res = await comeBack(fresh, page, codeFrom(page, usman));
      expect(res.headers.location).toBe('/register/google');
      expect(await prisma.user.count({ where: { googleSub: usman.sub } })).toBe(0);
    });

    it('removes Google again with the current password, and then Google opens nothing', async () => {
      const agent = await signedIn('hira.g@gmail.com');
      expect((await post(agent, '/api/auth/google/unlink', { currentPassword: 'wrong-Password-1' })).status).toBe(403);
      expect((await prisma.user.findUniqueOrThrow({ where: { email: 'hira.g@gmail.com' } })).googleSub).toBe(hira.sub);

      expect((await post(agent, '/api/auth/google/unlink', { currentPassword: GOOD_PASSWORD })).status).toBe(204);
      expect((await get(agent, '/api/account')).body.user.google).toBeNull();
      const later = request.agent(app);
      expect((await throughGoogle(later, hira)).headers.location).toBe('/register/google');
      expect(await whoAmI(later)).toBeNull();
      expect(await lastAudit('GOOGLE_DISCONNECTED')).not.toBeNull();
    });
  });
});

describe('the cookies of a Google sign-in', () => {
  const cookieValue = (res: request.Response, name: string) =>
    (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith(`${name}=`))!.split(';')[0]!.split('=')[1]!;

  it('cannot be used as a login', async () => {
    const res = await get(request.agent(app), '/api/auth/google/start');
    const flow = cookieValue(res, 'pcbb_google_flow');
    const me = await request(app).get('/api/auth/me').set('Cookie', `pcbb_session=${flow}`);
    expect(me.status).toBe(401);
  });

  it('cannot be swapped for one another, and a login cannot stand in for them', async () => {
    const agent = request.agent(app);
    const startRes = await get(agent, '/api/auth/google/start');
    const flow = cookieValue(startRes, 'pcbb_google_flow');
    // The "attempt in progress" cookie is not accepted as "Google has confirmed who this is".
    const asPending = await request(app).get('/api/auth/google').set('Cookie', `pcbb_google_pending=${flow}`);
    expect(asPending.body.pending).toBeNull();

    const login = await post(request.agent(app), '/api/auth/login', { email: 'bank@test.local', password: STAFF_PASSWORD });
    const session = cookieValue(login, 'pcbb_session');
    const sessionAsPending = await request(app).get('/api/auth/google').set('Cookie', `pcbb_google_pending=${session}`);
    expect(sessionAsPending.body.pending).toBeNull();
    const register = await request(app).post('/api/auth/google/register').set('Cookie', `pcbb_google_pending=${session}`).send(newPerson(people.usman));
    expect(register.status).toBe(401);
  });

  it('is forgotten when the person chooses to use a different Google account', async () => {
    const agent = await arriveNew(usman);
    expect((await post(agent, '/api/auth/google/cancel')).status).toBe(204);
    expect((await get(agent, '/api/auth/google')).body.pending).toBeNull();
    expect((await post(agent, '/api/auth/google/register', newPerson(people.usman))).status).toBe(401);
  });
});

describe('the phone app', () => {
  it('gets the client ID and a nonce, then signs a known person in with Google\'s statement', async () => {
    const agent = request.agent(app);
    const begin = await post(agent, '/api/auth/google/app/start');
    expect(begin.status).toBe(200);
    expect(begin.body.clientId).toBe(CLIENT_ID);
    expect(begin.body.nonce).toMatch(/^[\w-]{43}$/);
    expect(Object.keys(begin.body).sort()).toEqual(['clientId', 'nonce']);

    const res = await post(agent, '/api/auth/google/app/finish', { idToken: idToken(amna, begin.body.nonce) });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'signed_in', user: { fullName: 'Test Adult', role: 'DONOR' } });
    expect(await whoAmI(agent)).toMatchObject({ fullName: 'Test Adult' });
  });

  it('sends a person PCBB does not know to the one more step', async () => {
    const agent = request.agent(app);
    const begin = await post(agent, '/api/auth/google/app/start');
    const res = await post(agent, '/api/auth/google/app/finish', { idToken: idToken(usman, begin.body.nonce) });
    expect(res.body).toEqual({ status: 'new_here', continueAt: '/register/google' });
    expect(await whoAmI(agent)).toBeNull();
    const created = await post(agent, '/api/auth/google/register', newPerson(people.usman));
    expect(created.status).toBe(201);
    expect(created.body.user.fullName).toBe('Usman Tester');
  });

  it('refuses a statement that was made for another attempt, and one sent without starting', async () => {
    const agent = request.agent(app);
    const begin = await post(agent, '/api/auth/google/app/start');
    const other = await post(request.agent(app), '/api/auth/google/app/start');
    const replay = await post(agent, '/api/auth/google/app/finish', { idToken: idToken(amna, other.body.nonce) });
    expect(replay.status).toBe(401);
    expect(await whoAmI(agent)).toBeNull();
    // The attempt is used up, even though it failed.
    const second = await post(agent, '/api/auth/google/app/finish', { idToken: idToken(amna, begin.body.nonce) });
    expect(second.status).toBe(400);

    const cold = await post(request.agent(app), '/api/auth/google/app/finish', { idToken: idToken(amna, begin.body.nonce) });
    expect(cold.status).toBe(400);
  });

  it('checks the statement as strictly as the browser\'s way in', async () => {
    const agent = request.agent(app);
    const begin = await post(agent, '/api/auth/google/app/start');
    const forged = idToken(amna, begin.body.nonce, {
      sign: (c) => jwt.sign(c, strangerKey.privateKey, { algorithm: 'RS256', keyid: KEY_ID, expiresIn: 3600 }),
    });
    const res = await post(agent, '/api/auth/google/app/finish', { idToken: forged });
    expect(res.status).toBe(401);
    expect(await whoAmI(agent)).toBeNull();
  });
});

describe('limits', () => {
  it('slows down one address that starts sign-ins over and over', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 32; i++) {
      statuses.push((await request(app).get('/api/auth/google/start').set('X-Forwarded-For', '10.200.0.1')).status);
    }
    expect(statuses.slice(0, 30).every((s) => s === 302)).toBe(true);
    expect(statuses.slice(30)).toEqual([429, 429]);
  });
});

describe('together with the admin control panel', () => {
  afterAll(async () => {
    await prisma.setting.deleteMany();
    siteSettings.forget();
  });

  it('does not open an account that an administrator turned off', async () => {
    // Bilal's account is connected to Google (see above). An administrator turns it off.
    await prisma.user.update({ where: { email: 'bilal@example.test' }, data: { disabledAt: new Date(), disabledReason: 'test' } });
    const agent = request.agent(app);
    const res = await throughGoogle(agent, bilal);
    expect(res.headers.location).toBe('/login?google=turned_off');
    expect(await whoAmI(agent)).toBeNull();
    expect((await lastAudit('LOGIN_REFUSED'))?.detail).toMatch(/turned off/);
    await prisma.user.update({ where: { email: 'bilal@example.test' }, data: { disabledAt: null, disabledReason: null } });
    expect((await throughGoogle(request.agent(app), bilal)).headers.location).toBe('/dashboard');
  });

  it('does not connect Google to an account that is turned off', async () => {
    await prisma.user.update({ where: { email: 'hira.g@gmail.com' }, data: { disabledAt: new Date() } });
    const agent = await arriveNew({ ...stranger, sub: 'google-sub-for-the-off-test' });
    const res = await post(agent, '/api/auth/google/connect', { email: 'hira.g@gmail.com', password: GOOD_PASSWORD });
    expect(res.status).toBe(403);
    expect(await whoAmI(agent)).toBeNull();
    await prisma.user.update({ where: { email: 'hira.g@gmail.com' }, data: { disabledAt: null } });
  });

  it('creates no account through Google while sign-up is paused', async () => {
    await prisma.setting.create({ data: { key: 'registration', value: JSON.stringify({ open: false, message: 'Back on Monday' }) } });
    siteSettings.forget();
    const agent = await arriveNew({ ...stranger, sub: 'google-sub-for-the-paused-test', email: 'paused.tester@gmail.com' });
    const before = await prisma.user.count();
    const res = await post(agent, '/api/auth/google/register', newPerson(people.usman));
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'REGISTRATION_PAUSED', error: 'Back on Monday' });
    expect(await prisma.user.count()).toBe(before);
  });
});
