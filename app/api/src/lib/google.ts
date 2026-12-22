// "Continue with Google": the conversation with Google.
//
// PCBB never sees anyone's Google password. The person signs in on Google's
// own page, and Google sends them back to us with a one-time code. This file
//   1. builds the address of that Google page,
//   2. swaps the one-time code for a signed statement about who signed in
//      (Google calls it an "ID token"), and
//   3. checks that statement properly before anything else believes it.
//
// This is the standard way to do it: OpenID Connect, "authorization code
// flow", with PKCE. Each protection is explained where it is used. The full
// story is in docs/network-security/GOOGLE-SIGN-IN.md.
import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, type KeyObject } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';

const AUTHORIZATION_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
// Google signs its statements under either of these two names.
const ISSUERS: [string, ...string[]] = ['https://accounts.google.com', 'accounts.google.com'];
const REQUEST_TIMEOUT_MS = 8000;

/** True when the server was given a Google client ID and secret. */
export const googleEnabled = (): boolean => config.google !== null;

function settings() {
  if (!config.google) throw new Error('Google sign-in is not set up on this server');
  return config.google;
}

/**
 * Why a Google sign-in did not go through. `reason` is for the audit log and
 * for choosing the message on the sign-in page. Nothing from Google's reply
 * is ever shown to the visitor.
 */
export class GoogleError extends Error {
  constructor(
    public reason: 'unreachable' | 'refused' | 'bad_token' | 'unverified_email',
    message: string,
  ) {
    super(message);
  }
}

// ------------------------------------------------------------ Signing keys
//
// The cookies that carry a Google sign-in from one step to the next are
// signed with a key of their own, worked out from JWT_SECRET. A login token
// and one of these cookies can therefore never be mistaken for each other.
export const googleFlowKey = createHmac('sha256', config.jwtSecret).update('pcbb google sign-in v1').digest();

// ------------------------------------------------------- One sign-in attempt
//
// Every attempt starts with a fresh random number (the "flow id"), kept in a
// cookie on the person's browser. Three secrets are worked out from it:
//
//   state     sent to Google and handed back unchanged. If what comes back
//             does not match this browser's cookie, the sign-in was started
//             somewhere else (by an attacker's link, say) and is dropped.
//   nonce     Google writes it inside the signed statement, so a statement
//             made for one attempt cannot be replayed in another.
//   verifier  PKCE. Google is shown only a hash of it at the start, and the
//             real value when the code is swapped. A code stolen on the way
//             back is useless without it.
//
// They are worked out with the server's key, not stored in the cookie, so
// the verifier never leaves the server except to Google.

export const newFlowId = (): string => randomBytes(32).toString('base64url');

const derive = (flowId: string, purpose: string): string =>
  createHmac('sha256', googleFlowKey).update(`${purpose}:${flowId}`).digest('base64url');

export function flowSecrets(flowId: string) {
  const verifier = derive(flowId, 'verifier');
  return {
    state: derive(flowId, 'state'),
    nonce: derive(flowId, 'nonce'),
    verifier,
    challenge: createHash('sha256').update(verifier).digest('base64url'),
  };
}

/** Compares two secrets without leaking, through timing, where they differ. */
export function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** The address of Google's sign-in page for this attempt. */
export function authorizationUrl(flowId: string): string {
  const google = settings();
  const secrets = flowSecrets(flowId);
  const query = new URLSearchParams({
    client_id: google.clientId,
    redirect_uri: google.redirectUri,
    response_type: 'code',
    // The least we can ask for: who this is (openid) and their email
    // address. Not their name, photo, contacts or anything else.
    scope: 'openid email',
    state: secrets.state,
    nonce: secrets.nonce,
    code_challenge: secrets.challenge,
    code_challenge_method: 'S256',
    // Always let the person choose the Google account. On a shared computer
    // somebody else's Google account may still be signed in.
    prompt: 'select_account',
  });
  return `${AUTHORIZATION_URL}?${query}`;
}

/** Swaps the one-time code for Google's signed statement. Works once per code. */
export async function exchangeCode(code: string, flowId: string): Promise<string> {
  const google = settings();
  let response: Response;
  try {
    response = await fetch(google.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: google.clientId,
        // Proves to Google that the request comes from this server.
        client_secret: google.clientSecret,
        redirect_uri: google.redirectUri,
        code_verifier: flowSecrets(flowId).verifier,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new GoogleError('unreachable', 'Could not reach Google to swap the code');
  }
  const body = (await response.json().catch(() => ({}))) as { id_token?: unknown; error?: unknown };
  if (!response.ok) {
    // Google answers with a short word such as "invalid_grant". Safe to log.
    const why = typeof body.error === 'string' ? body.error.slice(0, 60) : `status ${response.status}`;
    throw new GoogleError('refused', `Google refused the code: ${why}`);
  }
  if (typeof body.id_token !== 'string') throw new GoogleError('bad_token', 'Google sent no ID token');
  return body.id_token;
}

// --------------------------------------------------------- Google's public keys
//
// Google signs each statement with a private key and publishes the matching
// public keys. It replaces them every few days, so they are fetched, kept
// for an hour, and fetched again early when a statement names a key we have
// not seen (at most once a minute, so that junk cannot make us hammer Google).

const KEYS_MAX_AGE_MS = 60 * 60 * 1000;
const KEYS_MIN_REFETCH_MS = 60 * 1000;
let keys = new Map<string, KeyObject>();
let keysFetchedAt = 0;

async function loadKeys(): Promise<void> {
  let response: Response;
  try {
    response = await fetch(settings().certsUrl, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new GoogleError('unreachable', "Could not reach Google to fetch its public keys");
  }
  if (!response.ok) throw new GoogleError('unreachable', `Google's key list answered with status ${response.status}`);
  const body = (await response.json().catch(() => ({}))) as { keys?: Array<Record<string, unknown>> };
  const fresh = new Map<string, KeyObject>();
  for (const jwk of body.keys ?? []) {
    if (jwk.kty !== 'RSA' || typeof jwk.kid !== 'string') continue;
    if (jwk.use !== undefined && jwk.use !== 'sig') continue;
    try {
      fresh.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }));
    } catch {
      // A key we cannot read is skipped. The others still work.
    }
  }
  if (fresh.size === 0) throw new GoogleError('unreachable', "Google's key list held no usable key");
  keys = fresh;
  keysFetchedAt = Date.now();
}

async function keyFor(keyId: string): Promise<KeyObject | null> {
  const age = Date.now() - keysFetchedAt;
  if (age > KEYS_MAX_AGE_MS || (!keys.has(keyId) && age > KEYS_MIN_REFETCH_MS)) await loadKeys();
  return keys.get(keyId) ?? null;
}

/** For the tests: forget the keys, as a freshly started server would have. */
export function forgetGoogleKeys(): void {
  keys = new Map();
  keysFetchedAt = 0;
}

// ---------------------------------------------------- Checking the statement

export interface GoogleIdentity {
  /** Google's own number for the account. It never changes, unlike the email address. */
  sub: string;
  /** The account's email address, in lower case. Google confirmed that the person owns it. */
  email: string;
}

/**
 * Believes Google's statement only when every one of these holds:
 *   - it is signed with one of Google's current keys (so Google wrote it and
 *     nobody changed it), using the one signing method we accept,
 *   - it says it comes from Google (issuer),
 *   - it was written for this site and no other (audience = our client ID),
 *   - it is fresh: made minutes ago and not yet expired,
 *   - it carries the nonce of this very sign-in attempt,
 *   - it names an account and an email address that Google has verified.
 */
export async function verifyIdToken(idToken: string, flowId: string): Promise<GoogleIdentity> {
  const google = settings();
  const outside = jwt.decode(idToken, { complete: true });
  const keyId = outside?.header.kid;
  // The signing method is fixed here, never taken from the token itself.
  if (!outside || outside.header.alg !== 'RS256' || !keyId) throw new GoogleError('bad_token', 'Unreadable ID token');

  const key = await keyFor(keyId);
  if (!key) throw new GoogleError('bad_token', 'ID token signed with a key that Google does not list');

  let claims: jwt.JwtPayload;
  try {
    claims = jwt.verify(idToken, key, {
      algorithms: ['RS256'],
      issuer: ISSUERS,
      audience: google.clientId,
      maxAge: '10m',
      clockTolerance: 60, // clocks on two computers are never exactly the same
    }) as jwt.JwtPayload;
  } catch (error) {
    throw new GoogleError('bad_token', `ID token rejected: ${error instanceof Error ? error.message : 'unknown reason'}`);
  }

  // The library only checks these when they are present. They must be present.
  if (typeof claims.exp !== 'number' || typeof claims.iat !== 'number') {
    throw new GoogleError('bad_token', 'ID token has no issue or expiry time');
  }
  // A statement written for several sites must say that we are the one it was handed to.
  if (Array.isArray(claims.aud) && claims.aud.length > 1 && claims.azp !== google.clientId) {
    throw new GoogleError('bad_token', 'ID token was handed to another site');
  }
  if (typeof claims.nonce !== 'string' || !sameSecret(claims.nonce, flowSecrets(flowId).nonce)) {
    throw new GoogleError('bad_token', 'ID token belongs to a different sign-in attempt');
  }
  if (typeof claims.sub !== 'string' || claims.sub.length < 1 || claims.sub.length > 255) {
    throw new GoogleError('bad_token', 'ID token names no account');
  }
  if (typeof claims.email !== 'string' || !/^\S+@\S+$/.test(claims.email) || claims.email.length > 254) {
    throw new GoogleError('bad_token', 'ID token has no email address');
  }
  if (claims.email_verified !== true && claims.email_verified !== 'true') {
    throw new GoogleError('unverified_email', 'Google has not verified the email address of this account');
  }
  return { sub: claims.sub, email: claims.email.trim().toLowerCase() };
}
