// Passwords and recovery codes: the rules for choosing them and the safe way
// to store and compare them.
import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { fingerprint, sameFingerprint } from './pii.js';

export const PASSWORD_MIN_LENGTH = 10;
// bcrypt only looks at the first 72 bytes of a password. Refusing longer ones
// is more honest than silently ignoring the rest.
export const PASSWORD_MAX_BYTES = 72;
const BCRYPT_ROUNDS = 12;

// Passwords that satisfy the length rule but are among the first an attacker
// tries. Compared in lower case.
const COMMON_PASSWORDS = new Set([
  'password123', 'password1234', 'password12345', 'password12', 'passw0rd123', 'p@ssw0rd123',
  'qwerty12345', 'qwerty123456', 'qwertyuiop1', 'qwertyuiop123', '1q2w3e4r5t', '1q2w3e4r5t6y',
  'abc1234567', 'abcd123456', 'abcdef12345', 'a123456789', 'a1234567890', '123456789a', '1234567890a',
  'iloveyou123', 'iloveyou12', 'welcome123', 'welcome1234', 'letmein123', 'letmein1234',
  'admin12345', 'admin123456', 'administrator1', 'pakistan123', 'pakistan1234', 'pakistan12345',
  'pakistan786', 'bismillah786', 'bismillah123', 'allah123456', 'lahore12345', 'karachi12345',
  'islamabad123', 'football123', 'cricket1234', 'cricket12345', 'changeme123', 'trustno1234',
  'superman123', 'monkey12345', 'dragon12345', 'master12345', 'sunshine123', 'princess123',
]);

/**
 * Returns what is wrong with a new password, or null when it is acceptable.
 * `personal` lists things an attacker could guess from knowing the person
 * (their email, name, CNIC), which must not appear inside the password.
 */
export function passwordProblem(password: string, personal: string[] = []): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `Use at least ${PASSWORD_MIN_LENGTH} characters for the password`;
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) return 'That password is too long. Use 72 characters or fewer';
  if (!/\p{L}/u.test(password) || !/\d/.test(password)) return 'The password needs at least one letter and one number';
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return 'That password is too common. Choose one that is harder to guess';
  const squeezed = lower.replace(/[^a-z0-9]/g, '');
  for (const item of personal) {
    const part = item.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (part.length >= 4 && squeezed.includes(part)) {
      return 'Do not use your name, email or CNIC inside the password';
    }
  }
  return null;
}

/** The pieces of a person's details that must not be used inside their password. */
export function personalParts(email: string, fullName: string, cnic?: string): string[] {
  return [email.split('@')[0] ?? '', ...fullName.split(/\s+/), cnic ?? ''];
}

export const hashPassword = (password: string): Promise<string> => bcrypt.hash(password, BCRYPT_ROUNDS);

// A real bcrypt hash of a random string. Comparing against it when there is
// no account keeps the response time the same, so attackers cannot tell
// which accounts exist.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomUUID(), BCRYPT_ROUNDS);

/**
 * Checks a password. Takes the same time whether or not the account exists.
 * An empty hash means "no password yet": a staff account that an
 * administrator created or reset, waiting for its owner to choose one. No
 * password opens such an account.
 */
export const checkPassword = (password: string, hash: string | null | undefined): Promise<boolean> =>
  bcrypt.compare(password, hash || DUMMY_HASH).then((ok) => ok && Boolean(hash));

/** Stored in place of a password hash while an account waits for its owner to choose a password. */
export const NO_PASSWORD_YET = '';

// Letters and digits that are hard to mix up when copied by hand
// (no 0 and O, no 1, I and L).
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function randomCode(groups: number, groupLength: number): string {
  const group = () => Array.from({ length: groupLength }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
  return Array.from({ length: groups }, group).join('-');
}

/** The long code a person writes down at registration. About 99 bits of randomness. */
export const newRecoveryCode = (): string => randomCode(4, 5);

/** The short code staff hand over at the counter. Valid for a few minutes, usable once. */
export const newResetCode = (): string => randomCode(2, 4);
export const RESET_CODE_MINUTES = 15;

// The code an administrator gives a member of staff so they can choose their
// own password: for a new account, or after a reset. A donor's code above is
// only half of the proof (the card details are the other half) and lives 15
// minutes. This one stands alone and may be passed on by phone, so it is
// longer (about 59 bits), lives a day, and dies after a few wrong tries.
export const newStaffCode = (): string => randomCode(3, 4);
export const STAFF_CODE_HOURS = 24;
export const STAFF_CODE_MAX_TRIES = 5;

/** People type codes in lower case, with spaces, or without the dashes. Accept all of those. */
const tidyCode = (code: string): string => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** What we store instead of a code. Tied to one account, so it is useless on another. */
export const codeFingerprint = (code: string, userId: string): string => fingerprint(tidyCode(code), `code:${userId}`);

export function codeMatches(code: string, userId: string, stored: string | null | undefined): boolean {
  return Boolean(stored) && sameFingerprint(codeFingerprint(code, userId), stored!);
}
