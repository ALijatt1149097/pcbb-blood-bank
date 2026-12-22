// "Continue with Google": a second way to sign in, next to email and password.
//
// What it changes, and what it does not:
//   - Google replaces the PASSWORD. It tells us "this is the owner of this
//     Google account". It does not tell us who that person is in Pakistan.
//   - So it does not replace the ID check. A person who is new to PCBB still
//     proves who they are with their CNIC card, once, and the rule "one
//     account per CNIC" holds exactly as before.
//   - A Google account is never attached to an existing PCBB account just
//     because the email addresses look the same. The owner has to prove the
//     PCBB account is theirs, with its password.
//
// The steps, for a browser:
//   GET  /start      sends the person to Google's sign-in page
//   GET  /callback   Google sends them back here; we check Google's answer
//                    and then either sign them in (known Google account) or
//                    remember the Google account for 15 minutes and show the
//                    "one more step" page
//   POST /register   new person: card details checked with NADRA, account made
//   POST /connect    existing account: its password, then Google is attached
//
// The checks on Google's answer are in lib/google.ts. The design and its
// reasons are in docs/network-security/GOOGLE-SIGN-IN.md.
import { Router, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { config } from '../config.js';
import { createDonorAccount } from '../lib/accounts.js';
import { audit } from '../lib/audit.js';
import { checkPassword } from '../lib/credentials.js';
import {
  authorizationUrl, exchangeCode, flowSecrets, GoogleError, googleEnabled, googleFlowKey, newFlowId, sameSecret,
  verifyIdToken, type GoogleIdentity,
} from '../lib/google.js';
import { firstProblem, handle, limiter } from '../lib/http.js';
import { identityForSignUp, typedPersonFields } from '../lib/identity.js';
import { maskEmail } from '../lib/pii.js';
import { prisma } from '../lib/prisma.js';
import { clearFailedChecks } from '../lib/throttle.js';
import { bloodGroupField, emailField, identityFields, passwordField, phoneField } from '../lib/validation.js';
import { optionalAuth, requireAuth, setSessionCookie } from '../middleware/auth.js';
import { publicUser } from './auth.js';
import { DEFAULT_PAUSED_MESSAGE, siteSettings } from '../lib/settings.js';

const ACCOUNT_OFF = 'This account has been turned off. Ask an administrator to turn it back on';

export const googleRouter = Router();

const startLimiter = limiter(30, 15, 'Too many sign-in attempts. Try again in a few minutes');
const registerLimiter = limiter(10, 15, 'Too many attempts to create an account. Try again in a few minutes');
const passwordLimiter = limiter(10, 15, 'Too many attempts. Try again in a few minutes');

const OFF = 'Google sign-in is not available on this site';
const PENDING_GONE = 'Your Google sign-in has run out of time. Choose "Continue with Google" again';

// ------------------------------------------------ Two short-lived cookies
//
// flow     one sign-in attempt on its way to Google and back (10 minutes).
// pending  "Google has confirmed who this is, but PCBB does not know the
//          Google account yet" (15 minutes, enough to fill in one form).
//
// Both are signed, so the browser cannot change them, and hidden from page
// scripts. They are only sent to the addresses under /api/auth/google.

const FLOW_COOKIE = 'pcbb_google_flow';
const PENDING_COOKIE = 'pcbb_google_pending';
const FLOW_MINUTES = 10;
const PENDING_MINUTES = 15;
const COOKIE_PATH = '/api/auth/google';

interface Flow {
  /** The random number this attempt's secrets are worked out from. See lib/google.ts. */
  fid: string;
  /** signin: get into PCBB. link: attach Google to the account that is signed in. */
  intent: 'signin' | 'link';
  /** Where to go inside the app once signed in. */
  next: string;
  /** For link: the user who confirmed their password to start it. */
  uid?: string;
}

function setShortCookie(res: Response, name: string, payload: object, minutes: number): void {
  const token = jwt.sign(payload, googleFlowKey, { algorithm: 'HS256', expiresIn: minutes * 60, audience: name });
  res.cookie(name, token, {
    httpOnly: true,
    // "lax" still sends the cookie when Google sends the person back to us,
    // because that is an ordinary page visit. It is not sent on requests
    // that another site makes behind the person's back.
    sameSite: 'lax',
    secure: config.isProduction,
    maxAge: minutes * 60 * 1000,
    path: COOKIE_PATH,
  });
}

function readShortCookie<T>(req: Request, name: string): T | null {
  const token = req.cookies?.[name];
  if (typeof token !== 'string') return null;
  try {
    return jwt.verify(token, googleFlowKey, { algorithms: ['HS256'], audience: name }) as T;
  } catch {
    return null; // expired, changed, or made for the other cookie
  }
}

const clearShortCookie = (res: Response, name: string): void => {
  res.clearCookie(name, { path: COOKIE_PATH });
};

const readFlow = (req: Request): Flow | null => {
  const flow = readShortCookie<Flow>(req, FLOW_COOKIE);
  return flow && typeof flow.fid === 'string' && (flow.intent === 'signin' || flow.intent === 'link') ? flow : null;
};

const readPending = (req: Request): GoogleIdentity | null => {
  const pending = readShortCookie<GoogleIdentity>(req, PENDING_COOKIE);
  return pending && typeof pending.sub === 'string' && typeof pending.email === 'string'
    ? { sub: pending.sub, email: pending.email }
    : null;
};

/** Only an address inside this app is accepted as the place to go next, never another website. */
function safeNext(value: unknown): string {
  return typeof value === 'string' && /^\/(?![/\\])[\x21-\x7e]{0,200}$/.test(value) && !value.includes('\\') ? value : '/dashboard';
}

// Nothing in these answers may be kept by a browser or a proxy.
googleRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// ------------------------------------------------------------------ Status

// The web app asks this before it draws a Google button: is Google sign-in
// switched on here, and is a Google sign-in waiting for its last step?
googleRouter.get('/', handle(async (req, res) => {
  const pending = googleEnabled() ? readPending(req) : null;
  res.json({ enabled: googleEnabled(), pending: pending ? { email: pending.email } : null });
}));

// ----------------------------------------------------------- Off to Google

googleRouter.get('/start', startLimiter, handle(async (req, res) => {
  if (!googleEnabled()) {
    res.redirect('/login?google=off');
    return;
  }
  const fid = newFlowId();
  setShortCookie(res, FLOW_COOKIE, { fid, intent: 'signin', next: safeNext(req.query.next) } satisfies Flow, FLOW_MINUTES);
  res.redirect(authorizationUrl(fid));
}));

// ------------------------------------------------------- Back from Google

/**
 * What to do once Google's statement has been checked. Shared by the
 * browser's way back (/callback) and the phone app's (/app/finish).
 */
async function welcome(req: Request, res: Response, identity: GoogleIdentity) {
  const user = await prisma.user.findUnique({ where: { googleSub: identity.sub }, include: { hospital: true } });
  if (user) {
    req.user = { id: user.id, role: user.role, hospitalId: user.hospitalId };
    // An administrator turned this account off: Google does not open it either.
    if (user.disabledAt) {
      await audit(req, 'LOGIN_REFUSED', 'User', user.id, 'account is turned off (with Google)');
      return { known: true as const, off: true as const, user };
    }
    setSessionCookie(res, user);
    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await audit(req, 'LOGIN', 'User', user.id, 'with Google');
    return { known: true as const, off: false as const, user };
  }
  // PCBB does not know this Google account. Remember it for the one more
  // step: prove who you are (new person) or which account is yours.
  setShortCookie(res, PENDING_COOKIE, identity, PENDING_MINUTES);
  return { known: false as const };
}

/** Attaches the Google account to the signed-in user who asked for it. Returns the note for My account. */
async function attach(req: Request, userId: string, identity: GoogleIdentity): Promise<'connected' | 'taken'> {
  const owner = await prisma.user.findUnique({ where: { googleSub: identity.sub }, select: { id: true } });
  if (owner && owner.id !== userId) return 'taken';
  try {
    await prisma.user.update({
      where: { id: userId },
      data: { googleSub: identity.sub, googleEmail: identity.email, googleLinkedAt: new Date() },
    });
  } catch (error) {
    // Two requests at the same moment: the database lets only one have it.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return 'taken';
    throw error;
  }
  await audit(req, 'GOOGLE_CONNECTED', 'User', userId, maskEmail(identity.email));
  return 'connected';
}

googleRouter.get('/callback', startLimiter, optionalAuth, handle(async (req, res) => {
  const flow = readFlow(req);
  clearShortCookie(res, FLOW_COOKIE); // one attempt, one use
  // A sign-in ends on the sign-in page, a "connect Google" on My account.
  const back = (note: string) => res.redirect(`${flow?.intent === 'link' ? '/account' : '/login'}?google=${note}`);

  if (!googleEnabled()) return back('off');

  // No cookie, or the "state" Google handed back is not the one this
  // browser was given: this sign-in was not started here. Stop.
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  if (!flow || !sameSecret(state, flowSecrets(flow.fid).state)) {
    await audit(req, 'GOOGLE_SIGN_IN_FAILED', 'User', undefined, flow ? 'state does not match' : 'no sign-in in progress');
    return back('expired');
  }
  // The person pressed Cancel on Google's page, or Google reported a problem.
  if (typeof req.query.error === 'string') {
    return back(req.query.error === 'access_denied' ? 'cancelled' : 'failed');
  }
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  if (!code || code.length > 2000) return back('failed');

  let identity: GoogleIdentity;
  try {
    identity = await verifyIdToken(await exchangeCode(code, flow.fid), flow.fid);
  } catch (error) {
    if (!(error instanceof GoogleError)) throw error;
    await audit(req, 'GOOGLE_SIGN_IN_FAILED', 'User', undefined, error.message.slice(0, 200));
    return back(error.reason === 'unverified_email' ? 'unverified' : error.reason === 'unreachable' ? 'unreachable' : 'failed');
  }

  if (flow.intent === 'link') {
    // Only the person who confirmed their password may finish, in the same session.
    if (!req.user || req.user.id !== flow.uid) return back('expired');
    return back(await attach(req, req.user.id, identity));
  }

  const result = await welcome(req, res, identity);
  if (result.known && result.off) return back('turned_off');
  res.redirect(result.known ? flow.next : '/register/google');
}));

// ------------------------------------------------------ The one more step

/** Forget the waiting Google sign-in ("use a different Google account"). */
googleRouter.post('/cancel', handle(async (_req, res) => {
  clearShortCookie(res, PENDING_COOKIE);
  res.status(204).end();
}));

const NOT_VERIFIED =
  'We could not verify these details with NADRA. Check the CNIC, date of birth and card issue date, then try again';

const registerSchema = z.object({
  ...identityFields,
  // Only used where the site runs with open sign-up (see lib/identity.ts).
  ...typedPersonFields,
  phone: phoneField,
  bloodGroup: bloodGroupField.nullish(),
});

// New to PCBB. The same checks as creating an account with a password (see
// routes/auth.ts), except that Google stands in for the password.
googleRouter.post('/register', registerLimiter, handle(async (req, res) => {
  const pending = googleEnabled() ? readPending(req) : null;
  if (!pending) {
    res.status(401).json({ error: PENDING_GONE, code: 'GOOGLE_SIGN_IN_GONE' });
    return;
  }
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Check the details and try again') });
    return;
  }
  const { cnic, dateOfBirth, cnicIssueDate, fullName, gender, city, phone, bloodGroup } = parsed.data;

  // Sign-up paused in the admin control panel is paused for Google too.
  const { registration } = await siteSettings();
  if (!registration.open) {
    res.status(403).json({ error: registration.message || DEFAULT_PAUSED_MESSAGE, code: 'REGISTRATION_PAUSED' });
    return;
  }

  const proof = await identityForSignUp(req, { cnic, dateOfBirth, cnicIssueDate }, { fullName, gender, city }, NOT_VERIFIED);
  if (!proof.ok) {
    res.status(proof.status).json({ error: proof.error });
    return;
  }
  const { citizen, cnicHash, verified } = proof;

  // One person, one account. Knowing the card details is not enough to get
  // into the account that already exists: its password is needed for that.
  if (await prisma.user.findUnique({ where: { cnicHash }, select: { id: true } })) {
    await audit(req, 'REGISTER_REFUSED', 'Citizen', cnicHash.slice(0, 16), 'CNIC already has an account (Google sign-up)');
    res.status(409).json({
      error: 'An account already exists for this CNIC. Choose "I already have a PCBB account" and sign in to it once to connect Google',
      code: 'ACCOUNT_EXISTS',
    });
    return;
  }
  if (await prisma.user.findFirst({ where: { OR: [{ email: pending.email }, { googleSub: pending.sub }] }, select: { id: true } })) {
    res.status(409).json({
      error: `${pending.email} is already the login ID of a PCBB account. If it is yours, choose "I already have a PCBB account"`,
      code: 'ACCOUNT_EXISTS',
    });
    return;
  }

  const { user, recoveryCode } = await createDonorAccount({
    citizen, verified, cnic, cnicHash, email: pending.email, passwordHash: null, phone, bloodGroup: bloodGroup ?? null, google: pending,
  });

  await clearFailedChecks(cnicHash);
  clearShortCookie(res, PENDING_COOKIE);
  setSessionCookie(res, user);
  req.user = { id: user.id, role: user.role, hospitalId: user.hospitalId };
  await audit(req, 'REGISTER', 'User', user.id, `${verified ? 'Identity verified with the ID service' : 'Open sign-up: details as typed, not checked with the ID service'}. Signs in with Google`);
  // The recovery code is the way back in if the Google account is ever lost.
  res.status(201).json({ user: publicUser(user), recoveryCode });
}));

const connectSchema = z.object({ email: emailField, password: passwordField });

// Already has a PCBB account. Its password proves it, once; from then on
// Google opens the same account.
googleRouter.post('/connect', passwordLimiter, handle(async (req, res) => {
  const pending = googleEnabled() ? readPending(req) : null;
  if (!pending) {
    res.status(401).json({ error: PENDING_GONE, code: 'GOOGLE_SIGN_IN_GONE' });
    return;
  }
  const parsed = connectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter the login ID and password of your PCBB account' });
    return;
  }
  const { email, password } = parsed.data;

  const user = await prisma.user.findUnique({ where: { email }, include: { hospital: true } });
  const passwordOk = await checkPassword(password, user?.passwordHash);
  if (!user || !passwordOk) {
    await audit(req, 'LOGIN_FAILED', 'User', user?.id, `${email} (connecting Google)`);
    res.status(401).json({ error: 'Wrong email or password' });
    return;
  }
  if (user.disabledAt) {
    req.user = { id: user.id, role: user.role, hospitalId: user.hospitalId };
    await audit(req, 'LOGIN_REFUSED', 'User', user.id, 'account is turned off (connecting Google)');
    res.status(403).json({ error: ACCOUNT_OFF });
    return;
  }
  if (user.googleSub && user.googleSub !== pending.sub) {
    res.status(409).json({
      error: 'This PCBB account is already connected to a different Google account. Sign in with your password and change it in My account',
    });
    return;
  }

  req.user = { id: user.id, role: user.role, hospitalId: user.hospitalId };
  if ((await attach(req, user.id, pending)) === 'taken') {
    res.status(409).json({ error: 'This Google account is already connected to another PCBB account' });
    return;
  }
  clearShortCookie(res, PENDING_COOKIE);
  setSessionCookie(res, user);
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit(req, 'LOGIN', 'User', user.id, 'with password, Google connected');
  res.json(publicUser(user));
}));

// ------------------------------------------- From My account: connect, remove
//
// Connecting Google adds a second key to the account, and removing it takes
// one away. Like every other change to how you sign in, both ask for the
// current password, so a session left open on a shared computer is not
// enough.

const confirmSchema = z.object({ currentPassword: passwordField });
const WRONG_PASSWORD = 'Your current password is not correct';

/** Loads the signed-in user when the password they just typed is right. */
async function confirmedUser(req: Request) {
  const parsed = confirmSchema.safeParse(req.body);
  if (!parsed.success) return null;
  const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
  return user && (await checkPassword(parsed.data.currentPassword, user.passwordHash)) ? user : null;
}

googleRouter.post('/link', requireAuth, passwordLimiter, handle(async (req, res) => {
  if (!googleEnabled()) {
    res.status(404).json({ error: OFF });
    return;
  }
  const user = await confirmedUser(req);
  if (!user) {
    await audit(req, 'GOOGLE_CONNECT_FAILED', 'User', req.user!.id);
    res.status(403).json({ error: WRONG_PASSWORD });
    return;
  }
  const fid = newFlowId();
  setShortCookie(res, FLOW_COOKIE, { fid, intent: 'link', next: '/account', uid: user.id } satisfies Flow, FLOW_MINUTES);
  // The page sends the browser there itself.
  res.json({ url: authorizationUrl(fid) });
}));

googleRouter.post('/unlink', requireAuth, passwordLimiter, handle(async (req, res) => {
  // An account without a password would be left with no way in. confirmedUser
  // refuses it, because there is no password to confirm.
  const user = await confirmedUser(req);
  if (!user) {
    await audit(req, 'GOOGLE_DISCONNECT_FAILED', 'User', req.user!.id);
    res.status(403).json({ error: WRONG_PASSWORD });
    return;
  }
  await prisma.user.update({ where: { id: user.id }, data: { googleSub: null, googleEmail: null, googleLinkedAt: null } });
  await audit(req, 'GOOGLE_DISCONNECTED', 'User', user.id);
  res.status(204).end();
}));

// ------------------------------------------------------ For the phone app
//
// Google does not allow its sign-in page inside an app's built-in browser.
// A phone app signs the person in with the phone's own Google account
// instead, and receives the same kind of signed statement (ID token) that
// /callback gets from Google. These two routes take that statement:
//
//   POST /app/start   -> { clientId, nonce }   the app passes both to Google
//   POST /app/finish  <- { idToken }           Google's statement, checked
//                                              exactly like the browser's
//
// The nonce ties the statement to this one attempt on this one device.

googleRouter.post('/app/start', startLimiter, handle(async (_req, res) => {
  if (!googleEnabled()) {
    res.status(404).json({ error: OFF });
    return;
  }
  const fid = newFlowId();
  setShortCookie(res, FLOW_COOKIE, { fid, intent: 'signin', next: '/dashboard' } satisfies Flow, FLOW_MINUTES);
  res.json({ clientId: config.google!.clientId, nonce: flowSecrets(fid).nonce });
}));

const appFinishSchema = z.object({ idToken: z.string().min(20).max(8000) });

googleRouter.post('/app/finish', startLimiter, handle(async (req, res) => {
  if (!googleEnabled()) {
    res.status(404).json({ error: OFF });
    return;
  }
  const flow = readFlow(req);
  clearShortCookie(res, FLOW_COOKIE);
  const parsed = appFinishSchema.safeParse(req.body);
  if (!flow || flow.intent !== 'signin' || !parsed.success) {
    res.status(400).json({ error: 'Start the Google sign-in again' });
    return;
  }
  let identity: GoogleIdentity;
  try {
    identity = await verifyIdToken(parsed.data.idToken, flow.fid);
  } catch (error) {
    if (!(error instanceof GoogleError)) throw error;
    await audit(req, 'GOOGLE_SIGN_IN_FAILED', 'User', undefined, `app: ${error.message}`.slice(0, 200));
    res.status(error.reason === 'unreachable' ? 502 : 401).json({
      error:
        error.reason === 'unverified_email'
          ? 'Google has not verified the email address of this Google account'
          : error.reason === 'unreachable'
            ? 'Google is not answering. Try again shortly'
            : 'Google sign-in did not work. Try again',
    });
    return;
  }
  const result = await welcome(req, res, identity);
  if (result.known && result.off) {
    res.status(403).json({ error: ACCOUNT_OFF });
    return;
  }
  // "new_here": show the page at `continueAt` for the one more step.
  res.json(result.known ? { status: 'signed_in', user: publicUser(result.user) } : { status: 'new_here', continueAt: '/register/google' });
}));
