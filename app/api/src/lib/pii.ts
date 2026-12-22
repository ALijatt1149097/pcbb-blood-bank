// Protection for personal data (PII) before it is written to the database.
//
// Two tools, two jobs:
//
// 1. encrypt / decrypt: a value that must be read back later (CNIC, phone,
//    address) is scrambled with AES-256-GCM. Without the key the stored text
//    is meaningless, so a stolen database or backup does not expose it. GCM
//    also notices tampering: a changed value fails to decrypt instead of
//    turning into different readable text.
//
// 2. fingerprint: encryption gives a different result every time, so the
//    database cannot search or enforce "unique" on it. For that we store a
//    keyed fingerprint (HMAC-SHA256) next to it. The same CNIC always gives
//    the same fingerprint, but nobody can get from the fingerprint back to
//    the CNIC, or work one out for a guessed CNIC, without the key.
//
// The keys live in environment variables, never in the database, so a copy
// of the data alone is not enough.
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { piiKeys } from './keys.js';

const VERSION = 'v1';

/** Scrambles a value. `label` says which field it is, for example "donor.phone". */
export function encrypt(plain: string, label: string): string {
  const iv = randomBytes(12); // a fresh random start value for every single encryption
  const cipher = createCipheriv('aes-256-gcm', piiKeys.encryption, iv);
  // Binding the label means a value copied into a different column will not decrypt there.
  cipher.setAAD(Buffer.from(label));
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [VERSION, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

/** Reverses encrypt. Throws if the value was changed or the label is wrong. */
export function decrypt(stored: string, label: string): string {
  const [version, iv, tag, data] = stored.split('.');
  if (version !== VERSION || !iv || !tag || data === undefined) throw new Error('Unreadable encrypted value');
  const decipher = createDecipheriv('aes-256-gcm', piiKeys.encryption, Buffer.from(iv, 'base64url'));
  decipher.setAAD(Buffer.from(label));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

/** A keyed, one-way fingerprint. `purpose` keeps fingerprints of different things apart. */
export function fingerprint(value: string, purpose: string): string {
  return createHmac('sha256', piiKeys.index).update(`${purpose}:${value}`).digest('hex');
}

/** The fingerprint stored for a CNIC, used to find a person and to keep CNICs unique. */
export const cnicFingerprint = (cnic: string): string => fingerprint(cnic, 'cnic');

/** Compares two fingerprints without leaking, through timing, where they differ. */
export function sameFingerprint(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** 35202-1234567-1 becomes 35202-*******-1: enough to recognise, not enough to misuse. */
export function maskCnic(cnic: string): string {
  return `${cnic.slice(0, 5)}-*******-${cnic.slice(-1)}`;
}

/** 0300-1234567 becomes 0300-*****67. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return `${digits.slice(0, 4)}-*****${digits.slice(-2)}`;
}

/** sana.malik@example.com becomes s***@example.com. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return at < 1 ? '***' : `${email[0]}***${email.slice(at)}`;
}
