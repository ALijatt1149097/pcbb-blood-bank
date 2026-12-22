// "Prove who you are" for people who are not signed in: used to create an
// account and to get back into one.
//
// The person gives three things printed on their own card: the CNIC number,
// their date of birth and the card's issue date. The ID service confirms
// whether they belong together. PCBB never shows which of the three was
// wrong, and never returns anyone's details from this check.
import type { Request } from 'express';
import { audit } from './audit.js';
import { verifyCitizen, type Citizen } from './nadra.js';
import { cnicFingerprint, maskCnic } from './pii.js';
import { recordFailedCheck, tooManyFailedChecks } from './throttle.js';

export type IdentityProof =
  | { ok: true; citizen: Citizen; cnicHash: string }
  | { ok: false; status: number; error: string };

export interface CardDetails {
  cnic: string;
  dateOfBirth: string;
  cnicIssueDate: string;
}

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
  if (!result.verified) {
    await failIdentity(req, cnicHash, purpose, `${maskCnic(card.cnic)} ${result.reason}`);
    return { ok: false, status: 422, error: refusal };
  }
  return { ok: true, citizen: result.citizen, cnicHash };
}

/** Counts a failed attempt against the CNIC and writes it to the audit log. */
export async function failIdentity(req: Request, cnicHash: string, purpose: string, detail: string): Promise<void> {
  await recordFailedCheck(cnicHash);
  await audit(req, 'IDENTITY_CHECK_FAILED', 'Citizen', cnicHash.slice(0, 16), `${purpose}: ${detail}`);
}
