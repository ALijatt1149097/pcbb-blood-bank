// Small helper for calling the API. Every screen uses this instead of
// calling fetch directly, so errors are handled the same way everywhere.

import { msg, t } from './lib/i18n';
import { serverText } from './lib/serverWords';

export type Role = 'SUPER_ADMIN' | 'BANK_STAFF' | 'HOSPITAL_STAFF' | 'LAB_TECH' | 'DONOR' | 'AUDITOR' | 'PARTNER_SHOP';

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
  /** Null for blood given at a hospital for a public appeal: it never became a PCBB bag. */
  bagNumber: string | null;
  forAppeal?: boolean;
  donatedAt: string;
  volumeMl: number;
  hemoglobin: number | null;
  location: string;
  notes?: string | null;
  recordedBy: string | null;
  /** Where the bag is now. Sent to staff only, and missing for donations older than stock tracking. */
  unit?: { id: string; status: UnitStatus } | null;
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
  user: User & {
    cnic: string | null;
    passwordChangedAt: string | null;
    hasRecoveryCode: boolean;
    /** False for a person who signs in with Google only. */
    hasPassword: boolean;
    /** The Google account that opens this account, if one is connected. */
    google: { email: string | null; connectedAt: string | null } | null;
  };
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

// ------------------------------------------------------------- Blood stock

/** Where a bag of blood is in its life. See app/api/prisma/schema.prisma. */
export type UnitStatus = 'QUARANTINE' | 'AVAILABLE' | 'RESERVED' | 'ISSUED' | 'DISCARDED';
export type StockLevel = 'OK' | 'LOW' | 'OUT';

export interface GroupStock {
  bloodGroup: string;
  available: number;
  /** Bags to use first. Not sent to hospitals. */
  expiringSoon?: number;
  level: StockLevel;
}

export interface StockSummary {
  today: string;
  rules: { shelfLifeDays: number; expiryWarningDays: number; lowStockUnits: number };
  groups: GroupStock[];
  /** How many bags are at each stage. Not sent to hospitals. */
  totals?: { available: number; expiringSoon: number; awaitingTests: number; expired: number; reserved: number };
}

export interface UnitSummary {
  id: string;
  bagNumber: string;
  bloodGroup: string;
  collectedOn: string;
  expiresOn: string;
  /** 0 means today is the last day. Below 0 the bag has expired. */
  daysLeft: number;
  expired: boolean;
  status: UnitStatus;
  discardReason: string | null;
  request: { id: string; number: string; hospital: string | null } | null;
  /** The PCBB centre whose fridge the bag is in. */
  centre?: { id: string; name: string; city: string };
}

export const SCREENING_TESTS = ['HIV', 'HBV', 'HCV', 'SYPHILIS', 'MALARIA'] as const;
export type ScreeningTest = (typeof SCREENING_TESTS)[number];
export type TestOutcome = 'NON_REACTIVE' | 'REACTIVE';
export const SCREENING_LABELS: Record<ScreeningTest, string> = {
  HIV: msg('HIV'),
  HBV: msg('Hepatitis B'),
  HCV: msg('Hepatitis C'),
  SYPHILIS: msg('Syphilis'),
  MALARIA: msg('Malaria'),
};

export interface UnitDetail extends UnitSummary {
  donor: { id: string; fullName: string } | null;
  screening: {
    outcome: 'CLEAR' | 'REACTIVE';
    testedAt: string;
    testedBy: string | null;
    /** Which test gave which result. Null for roles that are told only the outcome. */
    results: Record<ScreeningTest, TestOutcome> | null;
  } | null;
  discardNote: string | null;
  discardedAt: string | null;
  discardedBy: string | null;
  issuedAt: string | null;
}

export const DISCARD_REASONS: Record<string, string> = {
  FAILED_SCREENING: msg('A screening test was not clear'),
  EXPIRED: msg('Past its expiry date'),
  DAMAGED: msg('Bag damaged or leaking'),
  OTHER: msg('Another reason'),
};

// -------------------------------------------------------- Hospital requests

export type RequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'DISPATCHED' | 'DELIVERED';
export type Urgency = 'ROUTINE' | 'URGENT' | 'EMERGENCY';

export const URGENCY_LABELS: Record<Urgency, string> = { ROUTINE: msg('Routine'), URGENT: msg('Urgent'), EMERGENCY: msg('Emergency') };
export const URGENCY_HINTS: Record<Urgency, string> = {
  ROUTINE: msg('Planned treatment. Needed within days.'),
  URGENT: msg('Needed today.'),
  EMERGENCY: msg('A life is at risk now.'),
};

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  PENDING: msg('Waiting for the blood bank'),
  APPROVED: msg('Approved, being prepared'),
  DISPATCHED: msg('On its way'),
  DELIVERED: msg('Delivered'),
  REJECTED: msg('Not approved'),
  CANCELLED: msg('Cancelled'),
};

export const REQUEST_REASONS: Record<string, string> = {
  SURGERY: msg('Surgery'),
  TRAUMA: msg('Accident or injury'),
  CHILDBIRTH: msg('Childbirth'),
  THALASSAEMIA: msg('Thalassaemia'),
  ANAEMIA: msg('Anaemia'),
  CANCER: msg('Cancer treatment'),
  OTHER: msg('Other'),
};

export interface RequestSummary {
  id: string;
  /** For example REQ-2026-000007. */
  number: string;
  hospital: string;
  hospitalCity: string;
  /** The hospital's own number for the patient. PCBB holds no patient names. */
  patientRef: string;
  bloodGroup: string;
  unitsRequested: number;
  unitsApproved: number | null;
  urgency: Urgency;
  reason: string;
  neededBy: string;
  status: RequestStatus;
  createdAt: string;
}

export interface RequestEvent {
  kind: 'SUBMITTED' | 'APPROVED' | 'RELEASED' | 'REJECTED' | 'CANCELLED' | 'DISPATCHED' | 'DELIVERED';
  at: string;
  by: string | null;
  byRole: Role | null;
  note: string | null;
}

export interface RequestDetail extends RequestSummary {
  ward: string | null;
  notes: string | null;
  decisionNote: string | null;
  requestedBy: string;
  events: RequestEvent[];
  /** `id` is null for hospitals: they see their bags by number, without a way into the stock screens. */
  units: { id: string | null; bagNumber: string; bloodGroup: string; expiresOn: string; status: UnitStatus }[];
  /** The public appeal for donors that the hospital posted for this request, if it did. */
  appeal?: { id: string; number: string; state: string } | null;
  /** What the signed-in person may do with this request right now. The server decides. `appeal`: post a public appeal for it. `pay`: pay its processing fee. */
  can: { approve: boolean; reject: boolean; release: boolean; dispatch: boolean; cancel: boolean; deliver: boolean; appeal?: boolean; pay?: boolean };
  /** The (simulated) processing fee, once the blood was delivered. `paymentId` is the payment that settled it. */
  fee?: { amountRupees: number; paymentId: string | null } | null;
  /** Usable bags for this patient. Sent to the blood bank while a decision is due. */
  stock: { sameGroup: number; compatible: number; compatibleGroups: { bloodGroup: string; available: number }[] } | null;
}

export interface RequestCounts {
  pending: number;
  emergencies: number;
  approved: number;
  dispatched: number;
}

// ------------------------------- Appointments, the donor card and rewards

/** A place where PCBB takes donations. See app/api/src/lib/centres.ts. */
export interface Centre {
  id: string;
  name: string;
  city: string;
  address: string;
}

/** Where a booked visit stands. See AppointmentStatus in app/api/prisma/schema.prisma. */
export type VisitStatus = 'BOOKED' | 'ARRIVED' | 'DONATED' | 'DEFERRED' | 'CANCELLED' | 'MISSED';

export const VISIT_STATUS_LABELS: Record<VisitStatus, string> = {
  BOOKED: msg('Booked'),
  ARRIVED: msg('Checked in'),
  DONATED: msg('Gave blood'),
  DEFERRED: msg('Came, did not give'),
  CANCELLED: msg('Cancelled'),
  MISSED: msg('Missed'),
};

export interface Visit {
  id: string;
  /** For example APT-2026-000012. */
  number: string;
  centre: Centre;
  day: string;
  /** When the slot starts and ends on the blood bank's clock, for example 10:30 and 11:00. */
  slot: string;
  slotEnds: string;
  /** The exact moment the slot starts. */
  startsAt: string;
  status: VisitStatus;
  bookedByStaff: boolean;
  arrivedAt: string | null;
  checkedInWith: 'CARD' | 'MANUAL' | null;
  closedNote: string | null;
  createdAt: string;
  /** Sent to staff only. A donor's own visits come without it. */
  donor: { id: string; fullName: string; bloodGroup: string | null; city: string; cnic: string } | null;
  /** What the signed-in person may do with this visit right now. The server decides. */
  can: { cancel: boolean; move: boolean; arrive: boolean; undoArrive: boolean; defer: boolean };
}

export interface VisitRules {
  opens: string;
  closes: string;
  slotMinutes: number;
  fridayBreak: { from: string; to: string };
  placesPerSlot: number;
  bookAheadDays: number;
  noticeMinutes: number;
  maxMissed: number;
  missedWindowDays: number;
}

export interface SlotAvailability {
  time: string;
  ends: string;
  /** Free places. 0 means the slot is full. */
  left: number;
  /** The slot is too close, or over, to be booked by the person asking. */
  tooLate: boolean;
}

export interface DayAvailability {
  day: string;
  open: boolean;
  free: number;
  slots: SlotAvailability[];
}

export interface Availability {
  centre: Centre;
  today: string;
  lastDay: string;
  rules: VisitRules;
  days: DayAvailability[];
}

/** Whether a donor may book, and from which day. */
export interface BookingState {
  allowed: boolean;
  reason: string | null;
  earliestDay: string | null;
  suggestedCentre: string | null;
}

export interface MyVisits {
  upcoming: Visit | null;
  booking: BookingState;
  past: Visit[];
}

/** The same, about a donor that staff are booking for. */
export interface DonorVisits {
  donor: { id: string; fullName: string; bloodGroup: string | null; city: string };
  upcoming: Visit | null;
  booking: BookingState;
}

export interface DayList {
  centre: Centre;
  day: string;
  today: string;
  open: boolean;
  counts: { booked: number; arrived: number; donated: number; deferred: number; cancelled: number; missed: number };
  items: Visit[];
}

/** A donor's digital card. `code` is the text inside the QR code. */
export interface DonorCardInfo {
  code: string;
  reference: string;
  issuedAt: string;
  lastScannedAt: string | null;
  holder: { fullName: string; bloodGroup: string | null; city: string; donorSince: number; donations: number; level: string | null };
}

/** What the desk gets back for a scanned card. */
export interface ScanResult {
  donor: DonorDetail;
  donations: number;
  level: string | null;
  visit: Visit | null;
}

export interface Badge {
  id: string;
  name: string;
  how: string;
  earned: boolean;
  earnedOn: string | null;
  have: number;
  need: number;
}

export interface Rewards {
  holder: { fullName: string; bloodGroup: string | null };
  points: number;
  donations: number;
  level: { id: string; name: string; points: number; reachedOn: string | null };
  next: { id: string; name: string; points: number; pointsToGo: number } | null;
  badges: Badge[];
  history: { on: string; points: number; why: string }[];
  levels: { id: string; name: string; points: number }[];
  pointRules: { donation: number; keptVisit: number; invitedFriend: number; joinedByInvite: number };
}

/** One page of a longer list, as the API sends it. */
export interface Page<T> {
  total: number;
  page: number;
  pageSize: number;
  items: T[];
}

export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: msg('Super admin'),
  BANK_STAFF: msg('Blood bank staff'),
  HOSPITAL_STAFF: msg('Hospital staff'),
  LAB_TECH: msg('Lab technician'),
  DONOR: msg('Donor'),
  AUDITOR: msg('Auditor'),
  PARTNER_SHOP: msg('Partner shop'),
};

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Anything else the API sent with the error, such as the id of a request that already exists. */
    public data: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** The message to show for anything a call to the API can throw. */
export const errorMessage = (e: unknown): string => serverText(e instanceof ApiError ? e.message : 'Something went wrong');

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
    throw new ApiError(0, msg('Cannot reach the server. Check your connection and try again'));
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data.error ?? 'Something went wrong', data);
  return data as T;
}
