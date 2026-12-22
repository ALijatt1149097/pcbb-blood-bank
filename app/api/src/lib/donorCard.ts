// The digital donor card: what is inside its QR code, and how the desk
// knows a scanned code is real.
//
// The code looks like this:
//
//   PCBB1.4F9C2A7E11D0B3A65C08E2F1.9A1D0C77E5B24F03A6D18C2B
//   ─┬─── ──────────┬───────────── ───────────┬────────────
//    │              │                         └ signature
//    │              └ the card's id: 24 random characters
//    └ says "a PCBB donor card, format 1"
//
// Three decisions, and why:
//
// 1. No personal data. The code holds no name, no CNIC and no blood group.
//    Someone who photographs the card, or scans it with their own phone,
//    learns nothing. Only a signed-in member of the blood bank's staff can
//    turn the code into a person, and every such look-up is logged.
//
// 2. Signed, not stored. The signature is an HMAC of the card's id, made
//    with a key that lives in the server's settings and never in the
//    database. So a made-up id is refused without the key, and a stolen
//    copy of the database does not let anyone print a working card.
//
// 3. Replaceable. A donor who lost their phone, or shared a screenshot by
//    mistake, asks for a new card. The old one stops working at once.
import { randomBytes } from 'node:crypto';
import { fingerprint, sameFingerprint } from './pii.js';

const PREFIX = 'PCBB1';
const ID_LENGTH = 24;
const SIGNATURE_LENGTH = 24; // 24 hex characters = 96 bits, far beyond guessing
const CODE_PATTERN = new RegExp(`^${PREFIX}\\.([0-9A-F]{${ID_LENGTH}})\\.([0-9A-F]{${SIGNATURE_LENGTH}})$`);

/** A fresh card id: 96 random bits, written as 24 characters. */
export const newCardId = (): string => randomBytes(ID_LENGTH / 2).toString('hex').toUpperCase();

const signatureOf = (cardId: string): string => fingerprint(cardId, 'donor-card').slice(0, SIGNATURE_LENGTH).toUpperCase();

/**
 * The text inside the QR code. Capital letters, digits and dots only: that
 * is the QR "alphanumeric" set, which makes a smaller, easier to scan code.
 */
export const cardCode = (cardId: string): string => `${PREFIX}.${cardId}.${signatureOf(cardId)}`;

/** A short reference printed on the card, so two cards can be told apart by eye. Not a secret. */
export const cardReference = (cardId: string): string => `${cardId.slice(0, 4)}-${cardId.slice(4, 8)}`;

/**
 * Checks a scanned code. Returns the card's id when the code has the right
 * shape and a signature only this server could have made, otherwise null.
 * Whether that card is still the donor's current one is for the caller to
 * look up.
 */
export function readCardCode(scanned: string): string | null {
  // A handheld scanner may add spaces or a line break, and some send lower case.
  const match = CODE_PATTERN.exec(scanned.trim().toUpperCase());
  if (!match) return null;
  const [, cardId, signature] = match;
  return sameFingerprint(signature!, signatureOf(cardId!)) ? cardId! : null;
}
