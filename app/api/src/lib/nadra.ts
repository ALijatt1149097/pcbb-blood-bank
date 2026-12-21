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
}

export const CNIC_PATTERN = /^\d{5}-\d{7}-\d$/;

/** Returns the citizen for this CNIC, or null when the service has no record. */
export async function lookupCitizen(cnic: string): Promise<Citizen | null> {
  const response = await fetch(`${config.nadraUrl}/citizens/${encodeURIComponent(cnic)}`, {
    headers: { 'x-api-key': config.nadraApiKey },
    signal: AbortSignal.timeout(5000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`ID service answered with status ${response.status}`);
  return (await response.json()) as Citizen;
}
