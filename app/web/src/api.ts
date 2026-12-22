// Small helper for calling the API. Every screen uses this instead of
// calling fetch directly, so errors are handled the same way everywhere.

export type Role = 'SUPER_ADMIN' | 'BANK_STAFF' | 'HOSPITAL_STAFF' | 'LAB_TECH' | 'DONOR' | 'AUDITOR';

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  hospital: string | null;
  /** True when the person's identity was confirmed by the ID service. */
  nadraVerified: boolean;
}

/** What a list of donors shows. The CNIC is masked: 35202-*******-1. */
export interface DonorSummary {
  id: string;
  fullName: string;
  gender: string;
  bloodGroup: string | null;
  cnic: string;
  city: string;
  nadraVerified: boolean;
  lastDonationAt: string | null;
  hasAccount: boolean;
  createdAt: string;
}

export interface Donation {
  id: string;
  bagNumber: string;
  donatedAt: string;
  volumeMl: number;
  hemoglobin: number | null;
  location: string;
  notes?: string | null;
  recordedBy: string | null;
}

/** One person's full record. Some fields are null for roles that may not see them. */
export interface DonorDetail extends DonorSummary {
  phone: string;
  fatherName: string | null;
  dateOfBirth: string | null;
  address: string | null;
  nextEligibleOn: string | null;
  eligibility: { eligible: boolean; reason: string };
  accountEmail?: string | null;
  donations?: Donation[];
}

/** What the signed-in person sees about themselves. */
export interface AccountInfo {
  user: User & { cnic: string | null; passwordChangedAt: string | null; hasRecoveryCode: boolean };
  donor: DonorDetail | null;
  donations: Donation[];
}

export interface Citizen {
  cnic: string;
  fullName: string;
  fatherName: string;
  gender: string;
  dateOfBirth: string;
  city: string;
  address: string;
}

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: 'Super admin',
  BANK_STAFF: 'Blood bank staff',
  HOSPITAL_STAFF: 'Hospital staff',
  LAB_TECH: 'Lab technician',
  DONOR: 'Donor',
  AUDITOR: 'Auditor',
};

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** The message to show for anything a call to the API can throw. */
export const errorMessage = (e: unknown): string => (e instanceof ApiError ? e.message : 'Something went wrong');

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body ? JSON.stringify(options.body) : undefined,
      credentials: 'same-origin', // send the session cookie
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection and try again');
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'Something went wrong');
  return data as T;
}
