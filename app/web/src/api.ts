// Small helper for calling the API. Every screen uses this instead of
// calling fetch directly, so errors are handled the same way everywhere.

export type Role = 'SUPER_ADMIN' | 'BANK_STAFF' | 'HOSPITAL_STAFF' | 'LAB_TECH' | 'DONOR' | 'AUDITOR';

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  hospital: string | null;
}

export interface Donor {
  id: string;
  cnic: string;
  fullName: string;
  fatherName: string;
  dateOfBirth: string;
  gender: string;
  bloodGroup: string;
  phone: string;
  city: string;
  address: string;
  nadraVerified: boolean;
  lastDonationAt: string | null;
  createdAt: string;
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
