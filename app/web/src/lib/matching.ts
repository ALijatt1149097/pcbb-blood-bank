// The shapes of what the API sends for emergency alerts, the family circle
// and thalassaemia care plans, and who may open which of those screens.
// The server enforces the permissions. The helpers here only decide what
// to show.
import type { Role, Urgency } from '../api';
import { msg, t } from './i18n';

export const isDonorAccount = (role: Role) => role === 'DONOR';
/** May open the blood bank's list of alerts. */
export const canSeeAlerts = (role: Role) => ['SUPER_ADMIN', 'BANK_STAFF', 'AUDITOR'].includes(role);
export const canSendAlerts = (role: Role) => ['SUPER_ADMIN', 'BANK_STAFF'].includes(role);
export const canSeeCarePlans = (role: Role) => ['SUPER_ADMIN', 'BANK_STAFF', 'AUDITOR', 'HOSPITAL_STAFF'].includes(role);
export const canRegisterPatients = (role: Role) => role === 'HOSPITAL_STAFF';

// ---------------------------------------------------------- Emergency alerts

export type AlertUrgency = Exclude<Urgency, 'ROUTINE'>;
export type AlertResponse = 'NONE' | 'COMING' | 'DECLINED';

export interface AlertCounts {
  alerted: number;
  coming: number;
  declined: number;
  waiting: number;
  /** Donors who have given blood since the alert went out. */
  donated: number;
}

/** One line of the blood bank's list of alerts. */
export interface AlertSummary {
  id: string;
  /** For example ALT-2026-000003. */
  number: string;
  bloodGroup: string;
  unitsNeeded: number;
  urgency: AlertUrgency;
  city: string;
  place: string;
  sentAt: string;
  expiresAt: string;
  open: boolean;
  /** Why the alert stopped asking. Null while it is open. */
  endedBecause: string | null;
  /** Sent by the system itself, for an emergency the shelf could not cover. */
  automatic: boolean;
  sentBy: string | null;
  request: { id: string; number: string; hospital: string } | null;
  counts: AlertCounts;
}

export interface AlertDelivery {
  id: string;
  donorId: string;
  fullName: string;
  bloodGroup: string | null;
  city: string;
  hasAccount: boolean;
  seen: boolean;
  response: AlertResponse;
  respondedAt: string | null;
  /** True when staff typed the answer in after a phone call. */
  byStaff: boolean;
  donated: boolean;
}

export interface AlertDetail extends AlertSummary {
  message: string;
  deliveries: AlertDelivery[];
}

export interface AlertNeed {
  bloodGroup: string;
  city: string;
  place: string;
  urgency: AlertUrgency;
  unitsNeeded: number;
  requestId?: string | null;
}

/** "Who would this reach?" Numbers only: no donor is named before an alert is sent. */
export interface AlertPreview {
  need: AlertNeed;
  donors: number;
  withAccount: number;
  byGroup: { bloodGroup: string; donors: number }[];
  cities: { city: string; km: number; donors: number }[];
  resting: number;
  overLimit: number;
  message: string;
  openHours: number;
  rules: { nearbyKm: number; maxDonors: number; quietHours: number };
  existingAlert: { id: string; number: string } | null;
}

export interface AlertOptions {
  cities: string[];
  urgencies: AlertUrgency[];
  rules: { nearbyKm: number; maxDonors: number; quietHours: number; openHours: Record<AlertUrgency, number> };
}

/** An alert as the donor who received it sees it. */
export interface OwnAlert {
  id: string;
  bloodGroup: string;
  urgency: AlertUrgency;
  place: string;
  city: string;
  message: string;
  sentAt: string;
  expiresAt: string;
  open: boolean;
  endedBecause: string | null;
  response: AlertResponse;
  respondedAt: string | null;
  byStaff: boolean;
  donated: boolean;
}

export interface OwnAlerts {
  hasDonorRecord: boolean;
  emergencyAlerts: boolean;
  open: OwnAlert[];
  past: OwnAlert[];
}

/** What is waiting for a donor's answer. */
export interface InboxCount {
  alerts: number;
  invitations: number;
}

/** What a request's page shows about the alerts sent for it. `id` is null for hospitals. */
export interface RequestAlert {
  id: string | null;
  number: string;
  sentAt: string;
  automatic: boolean;
  open: boolean;
  endedBecause: string | null;
  counts: AlertCounts;
}

// ------------------------------------------------------------- Family circle

export const RELATION_LABELS: Record<string, string> = {
  PARENT: msg('Parent'),
  SPOUSE: msg('Husband or wife'),
  CHILD: msg('Child'),
  SIBLING: msg('Brother or sister'),
  GRANDPARENT: msg('Grandparent'),
  RELATIVE: msg('Other relative'),
  FRIEND: msg('Friend'),
};

export interface FamilyMember {
  id: string;
  name: string;
  relation: string;
  bloodGroup: string | null;
  city: string | null;
}

export interface FamilyCircle {
  me: { bloodGroup: string | null; city: string; eligibility: { eligible: boolean; reason: string } } | null;
  members: FamilyMember[];
  limit: number;
  relations: string[];
  cities: string[];
}

export type StockLevelName = 'OK' | 'LOW' | 'OUT';

export interface FamilyMatch {
  member: FamilyMember;
  /** The groups this person can be given, their own first. */
  groups: string[];
  circle: { id: string; name: string; relation: string; bloodGroup: string; ableToGiveNow: boolean | null; note: string | null }[];
  unknownGroups: number;
  bank: { bloodGroup: string; level: StockLevelName }[];
  donorsNearby: { city: string; nearby: string[]; band: 'NONE' | 'FEW' | 'ABOUT'; atLeast: number } | null;
}

// --------------------------------------------------- Thalassaemia care plans

export type CarePlanStatus = 'ACTIVE' | 'PAUSED' | 'ENDED';
export type PanelStatus = 'INVITED' | 'ACTIVE' | 'DECLINED' | 'LEFT' | 'REMOVED';
export type VisitState = 'COVERED' | 'SHORT' | 'FROM_STOCK';

export const PLAN_STATUS_LABELS: Record<CarePlanStatus, string> = { ACTIVE: msg('Running'), PAUSED: msg('Paused'), ENDED: msg('Ended') };
export const PANEL_STATUS_LABELS: Record<PanelStatus, string> = {
  INVITED: msg('Invited, no answer yet'),
  ACTIVE: msg('On the panel'),
  DECLINED: msg('Said no'),
  LEFT: msg('Stepped down'),
  REMOVED: msg('Taken off'),
};
export const VISIT_STATE_LABELS: Record<VisitState, string> = {
  COVERED: msg('Donor ready'),
  SHORT: msg('No donor yet'),
  FROM_STOCK: msg('From stock'),
};

export interface PanelCounts {
  needed: number;
  active: number;
  invited: number;
  short: number;
}

export interface CarePlanSummary {
  id: string;
  /** For example PLAN-2026-000004. */
  number: string;
  hospital: string;
  hospitalCity: string;
  patientRef: string;
  bloodGroup: string;
  unitsPerVisit: number;
  intervalDays: number;
  nextVisitOn: string;
  lastVisitOn: string | null;
  visitsDone: number;
  status: CarePlanStatus;
  overdue: boolean;
  panel: PanelCounts;
  nextVisitState: VisitState | null;
  createdAt: string;
}

export interface PanelMember {
  id: string;
  donorId: string;
  fullName: string;
  bloodGroup: string | null;
  sameGroup: boolean;
  city: string;
  hasAccount: boolean;
  status: PanelStatus;
  invitedAt: string;
  respondedAt: string | null;
  byStaff: boolean;
  nextEligibleOn: string | null;
}

export interface PlannedVisit {
  date: string;
  state: VisitState;
  missing: number;
  donors: number;
  /** Whose turn it is. Null for the hospital, which is told only how many donors are ready. */
  turns: { donorId: string; fullName: string; giveFrom: string; giveTo: string }[] | null;
}

export interface CarePlanDetail extends CarePlanSummary {
  notes: string | null;
  createdBy: string;
  schedule: PlannedVisit[];
  /** The donors behind the patient. Null for the hospital. */
  members: PanelMember[] | null;
  can: { edit: boolean; recordVisit: boolean; pause: boolean; resume: boolean; end: boolean; invite: boolean };
}

export interface CarePlanCounts {
  active: number;
  dueSoon: number;
  shortOfDonors: number;
}

export interface Candidate {
  donorId: string;
  fullName: string;
  bloodGroup: string;
  sameGroup: boolean;
  city: string;
  km: number;
  donations: number;
  nextEligibleOn: string | null;
  hasAccount: boolean;
}

export interface Candidates {
  total: number;
  stillNeeded: number;
  items: Candidate[];
}

/** A donor's own place on a panel. Nothing in it can name the patient. */
export interface OwnMembership {
  id: string;
  status: PanelStatus;
  hospital: string;
  city: string;
  patientGroup: string;
  intervalDays: number;
  paused: boolean;
  invitedAt: string;
  respondedAt: string | null;
  nextTurn: { giveFrom: string; giveTo: string; transfusionOn: string } | null;
}

export interface OwnProgramme {
  hasDonorRecord: boolean;
  regularDonor: boolean;
  bloodGroup: string | null;
  memberships: OwnMembership[];
  rules: { daysBetweenDonations: number; usualIntervalDays: number };
}

/** 1 donor, 2 donors. */
export const donors = (count: number): string => (count === 1 ? t('1 donor') : t('{n} donors', { n: count }));

/** "every 28 days" reads better as "every 4 weeks" when it divides evenly. */
export function everyText(days: number): string {
  return days % 7 === 0 ? t('every {n} weeks', { n: days / 7 }) : t('every {n} days', { n: days });
}
