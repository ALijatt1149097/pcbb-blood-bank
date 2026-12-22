// Talks to the simulated national ID service.
import { config } from '../config.js';

export interface Citizen {
  cnic: string;
  fullName: string;
  fatherName: string;
  gender: 'M' | 'F';
  dateOfBirth: string;
  city: string;
  address: string;
  cnicIssueDate?: string;
  cnicExpiryDate?: string;
  /** ACTIVE for a normal record. BLOCKED and DECEASED records are refused. */
  status?: 'ACTIVE' | 'BLOCKED' | 'DECEASED';
}

export type VerifyResult =
  | { verified: true; citizen: Citizen }
  | { verified: false; reason: 'NO_RECORD' | 'MISMATCH' | 'NOT_ACTIVE' };

export const CNIC_PATTERN = /^\d{5}-\d{7}-\d$/;

/** True unless the ID service marks the record as blocked or deceased. */
export const isActive = (citizen: Citizen): boolean => (citizen.status ?? 'ACTIVE') === 'ACTIVE';

/**
 * Returns the citizen for this CNIC, or null when the service has no record.
 * For staff only: they have the person and the card in front of them.
 */
export async function lookupCitizen(cnic: string): Promise<Citizen | null> {
  const response = await fetch(`${config.nadraUrl}/citizens/${encodeURIComponent(cnic)}`, {
    headers: { 'x-api-key': config.nadraApiKey },
    signal: AbortSignal.timeout(5000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`ID service answered with status ${response.status}`);
  return (await response.json()) as Citizen;
}

/**
 * Asks the ID service whether this CNIC, date of birth and card issue date
 * belong together and the record is active. Used when someone proves who
 * they are without staff present: to register, or to recover an account.
 */
export async function verifyCitizen(cnic: string, dateOfBirth: string, cnicIssueDate: string): Promise<VerifyResult> {
  const response = await fetch(`${config.nadraUrl}/verify`, {
    method: 'POST',
    headers: { 'x-api-key': config.nadraApiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ cnic, dateOfBirth, cnicIssueDate }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`ID service answered with status ${response.status}`);
  return (await response.json()) as VerifyResult;
}
