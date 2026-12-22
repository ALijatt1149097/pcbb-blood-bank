// "Prove who you are" for people who are not signed in: used to create an
// account and to get back into one.
//
// The person gives three things printed on their own card: the CNIC number,
// their date of birth and the card's issue date. The ID service confirms
// whether they belong together. PCBB never shows which of the three was
// wrong, and never returns anyone's details from this check.
//
// Where the site runs with open sign-up (see `idCheck` in config.ts), a new
// person is not checked with the ID service at all: see `identityForSignUp`.
import type { Request } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { audit } from './audit.js';
import { verifyCitizen, type Citizen } from './nadra.js';
import { cnicFingerprint, decrypt, maskCnic, sameFingerprint, fingerprint } from './pii.js';
import { prisma } from './prisma.js';
import { recordFailedCheck, tooManyFailedChecks } from './throttle.js';

export type IdentityProof =
  | { ok: true; citizen: Citizen; cnicHash: string; verified: boolean }
  | { ok: false; status: number; error: string };

export interface CardDetails {
  cnic: string;
  dateOfBirth: string;
  cnicIssueDate: string;
}

/** What a new person types about themselves when the ID service is not asked. */
export interface TypedPerson {
  fullName?: string | null;
  gender?: 'M' | 'F' | null;
  city?: string | null;
}

// Letters of any script (Urdu names too), spaces, dots, hyphens, apostrophes.
const NAME = /^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u;

/** The extra fields of the sign-up forms. Optional here: only open sign-up needs them. */
export const typedPersonFields = {
  fullName: z.string().trim().min(3, 'Enter your full name').max(80, 'That name is too long').regex(NAME, 'Enter your name using letters only').nullish(),
  gender: z.enum(['M', 'F'], { message: 'Choose male or female' }).nullish(),
  city: z.string().trim().min(2, 'Choose your city').max(60, 'That city name is too long').regex(NAME, 'Choose your city').nullish(),
};

/**
 * `purpose` names the action in the audit log (REGISTER, PASSWORD_RESET...).
 * `refusal` is the one message shown for every kind of failed check.
 */
export async function proveIdentity(req: Request, card: CardDetails, purpose: string, refusal: string): Promise<IdentityProof> {
  const cnicHash = cnicFingerprint(card.cnic);
  // A short piece of the fingerprint lets an auditor see that several log
  // lines concern the same CNIC without the log holding the CNIC itself.
  const logId = cnicHash.slice(0, 16);

  if (await tooManyFailedChecks(cnicHash)) {
    await audit(req, 'IDENTITY_CHECK_BLOCKED', 'Citizen', logId, `${purpose}: ${maskCnic(card.cnic)}`);
    return { ok: false, status: 429, error: 'Too many failed attempts for this CNIC. Wait an hour, then try again' };
  }

  let result;
  try {
    result = await verifyCitizen(card.cnic, card.dateOfBirth, card.cnicIssueDate);
  } catch {
    return { ok: false, status: 502, error: 'The ID service is not answering. Try again shortly' };
  }
  if (result.verified) return { ok: true, citizen: result.citizen, cnicHash, verified: true };

  // A person who signed up without the ID service check has no record
  // there. They prove themselves with the same three details, compared with
  // what they typed when the account was made.
  const own = await selfDeclared(cnicHash, card);
  if (own) return { ok: true, citizen: own, cnicHash, verified: false };

  await failIdentity(req, cnicHash, purpose, `${maskCnic(card.cnic)} ${result.reason}`);
  return { ok: false, status: 422, error: refusal };
}

/** The record of a person who signed up with open sign-up, if these card details are theirs. */
async function selfDeclared(cnicHash: string, card: CardDetails): Promise<Citizen | null> {
  const donor = await prisma.donor.findUnique({ where: { cnicHash } });
  if (!donor || donor.nadraVerified || !donor.cnicIssueDateEnc) return null;
  const dateOfBirth = decrypt(donor.dateOfBirthEnc, 'donor.dateOfBirth');
  const cnicIssueDate = decrypt(donor.cnicIssueDateEnc, 'donor.cnicIssueDate');
  // Compare both every time, and in constant time, so the answer does not
  // show which of the two was wrong.
  const same = (a: string, b: string) => sameFingerprint(fingerprint(a, 'card-date'), fingerprint(b, 'card-date'));
  const birthMatches = same(card.dateOfBirth, dateOfBirth);
  const issueMatches = same(card.cnicIssueDate, cnicIssueDate);
  if (!birthMatches || !issueMatches) return null;
  return {
    cnic: card.cnic,
    fullName: donor.fullName,
    fatherName: decrypt(donor.fatherNameEnc, 'donor.fatherName'),
    gender: donor.gender === 'F' ? 'F' : 'M',
    dateOfBirth,
    city: donor.city,
    address: decrypt(donor.addressEnc, 'donor.address'),
    cnicIssueDate,
    status: 'ACTIVE',
  };
}

/**
 * Who is this, for creating an account?
 *
 * With `idCheck: 'nadra'` this is `proveIdentity`: the ID service decides.
 *
 * With `idCheck: 'open'` the ID service is not asked. The account is made
 * from what the person typed and is marked "not verified". Two things still
 * hold: the details must be complete and sensible, and a CNIC that already
 * has a blood record at PCBB (made by staff, with donations on it) cannot be
 * claimed by typing its number: for that CNIC the full check applies.
 */
export async function identityForSignUp(
  req: Request,
  card: CardDetails,
  person: TypedPerson,
  refusal: string,
): Promise<IdentityProof> {
  if (config.idCheck !== 'open') return proveIdentity(req, card, 'REGISTER', refusal);

  const cnicHash = cnicFingerprint(card.cnic);
  const known = await prisma.donor.findUnique({ where: { cnicHash }, select: { id: true } });
  if (known) return proveIdentity(req, card, 'REGISTER', refusal);

  if (!person.fullName) return { ok: false, status: 400, error: 'Enter your full name' };
  if (!person.gender) return { ok: false, status: 400, error: 'Choose male or female' };
  if (!person.city) return { ok: false, status: 400, error: 'Choose your city' };
  if (card.cnicIssueDate <= card.dateOfBirth) {
    return { ok: false, status: 400, error: 'The card issue date must be after your date of birth' };
  }
  return {
    ok: true,
    cnicHash,
    verified: false,
    citizen: {
      cnic: card.cnic,
      fullName: person.fullName,
      // Not asked for. The columns exist for records that come from the ID service.
      fatherName: '',
      gender: person.gender,
      dateOfBirth: card.dateOfBirth,
      city: person.city,
      address: '',
      cnicIssueDate: card.cnicIssueDate,
      status: 'ACTIVE',
    },
  };
}

/** Counts a failed attempt against the CNIC and writes it to the audit log. */
export async function failIdentity(req: Request, cnicHash: string, purpose: string, detail: string): Promise<void> {
  await recordFailedCheck(cnicHash);
  await audit(req, 'IDENTITY_CHECK_FAILED', 'Citizen', cnicHash.slice(0, 16), `${purpose}: ${detail}`);
}
