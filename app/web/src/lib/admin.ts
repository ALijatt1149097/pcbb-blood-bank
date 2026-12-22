// What the admin control panel and the activity log receive from the API,
// and the words they use for it. See app/api/src/routes/admin.ts and audit.ts.
import type { Role } from '../api';
import { msg, t } from './i18n';

export type AccountStatus = 'ACTIVE' | 'WAITING' | 'OFF';

export interface AdminUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  hospital: { id: string; name: string } | null;
  /** WAITING: no password yet, the owner has still to use their one-time code. */
  status: AccountStatus;
  disabledAt: string | null;
  disabledReason: string | null;
  codePending: boolean;
  codeExpiresAt: string | null;
  identityVerified: boolean;
  donorId: string | null;
  lastLoginAt: string | null;
  passwordChangedAt: string | null;
  createdAt: string;
  isYou: boolean;
}

/** The one-time code a new or reset staff account is given. Shown once. */
export interface IssuedCode {
  user: AdminUser;
  code: string;
  expiresAt: string;
  validHours: number;
}

export interface AuditLine {
  id: string;
  at: string;
  action: string;
  entity: string;
  entityId: string | null;
  detail: string | null;
  ip: string | null;
  /** Null for something a visitor did before signing in. */
  by: { id: string; fullName: string; role: Role } | null;
}

export interface AdminHospital {
  id: string;
  name: string;
  city: string;
  accounts: number;
  requests: number;
  createdAt: string;
}

export interface PartHealth {
  ok: boolean;
  ms: number | null;
  problem: string | null;
}

export interface AdminOverview {
  health: {
    checkedAt: string;
    api: { ok: boolean; version: string | null; startedAt: string; uptimeSeconds: number; node: string; memoryMb: number };
    database: PartHealth & { sizeBytes: number | null };
    idService: PartHealth;
  };
  accounts: { total: number; off: number; waiting: number; staff: number; byRole: Record<Role, number> };
  records: { hospitals: number; donors: number; donations: number; bags: number; requests: number; auditLines: number };
  lastDay: {
    since: string; signIns: number; failedSignIns: number; refusedSignIns: number; identityFailures: number;
    newAccounts: number; adminChanges: number; problems: number;
  };
  signInsByDay: { day: string; ok: number; failed: number }[];
  site: { announcementOn: boolean; registrationOpen: boolean };
  recentChanges: AuditLine[];
}

export type Tone = 'INFO' | 'URGENT';
export interface AdminSettings {
  announcement: { enabled: boolean; text: string; tone: Tone };
  registration: { open: boolean; message: string };
  history: Record<'announcement' | 'registration', { updatedAt: string; updatedBy: string | null } | null>;
  limits: { textLength: number };
}

/** The roles an admin can give. Donor accounts are only ever made by their owner, with a CNIC. */
export const STAFF_ROLES = ['BANK_STAFF', 'LAB_TECH', 'HOSPITAL_STAFF', 'AUDITOR', 'SUPER_ADMIN'] as const satisfies readonly Role[];

/** One line on what each role is for, shown where a role is chosen. */
export const ROLE_HINTS: Record<Role, string> = {
  BANK_STAFF: msg('Registers donors, records donations, manages stock, decides on hospital requests.'),
  LAB_TECH: msg('Records the screening tests that make a bag safe to use.'),
  HOSPITAL_STAFF: msg('Requests blood for patients of one hospital and confirms delivery.'),
  AUDITOR: msg('Reads records and the activity log. Cannot change anything.'),
  SUPER_ADMIN: msg('Runs PCBB: everything above, plus this admin panel.'),
  PARTNER_SHOP: msg('A partner fruit shop. Checks thank-you gift codes at its own till and nothing else.'),
  DONOR: msg('A member of the public with a verified CNIC. Sees only their own record.'),
};

// What the lines of the activity log say, in plain words. An action that is
// not listed (a newer part of the system may add its own) is shown by its
// name, tidied up, so nothing is ever hidden.
const ACTIONS: Record<string, string> = {
  LOGIN: msg('Signed in'),
  LOGIN_FAILED: msg('Sign-in failed: wrong email or password'),
  LOGIN_REFUSED: msg('Sign-in refused: the account is turned off'),
  LOGOUT: msg('Signed out'),
  REGISTER: msg('Created an account'),
  REGISTER_REFUSED: msg('Account refused: the CNIC already has one'),
  PASSWORD_CHANGED: msg('Changed their password'),
  PASSWORD_CHANGE_FAILED: msg('Password change failed: wrong current password'),
  PASSWORD_RESET: msg('Set a new password with their card details'),
  PASSWORD_SET: msg('Chose a password with a one-time code'),
  SET_PASSWORD_FAILED: msg('One-time code refused'),
  LOGIN_ID_CHANGED: msg('Changed their login email'),
  LOGIN_ID_CHANGE_FAILED: msg('Login email change failed: wrong password'),
  LOGIN_ID_RECOVERED: msg('Was shown their login email'),
  RECOVERY_CODE_RENEWED: msg('Got a new recovery code'),
  RECOVERY_CODE_FAILED: msg('New recovery code refused: wrong password'),
  RESET_CODE_ISSUED: msg('Issued a counter reset code to a donor'),
  IDENTITY_CHECK_FAILED: msg('Identity check failed'),
  IDENTITY_CHECK_BLOCKED: msg('Identity check blocked: too many failures for this CNIC'),
  PHONE_CHANGED: msg('Changed their mobile number'),
  CNIC_SEARCH: msg('Searched for a donor by CNIC'),
  CNIC_LOOKUP: msg('Looked a CNIC up in the ID service'),
  BLOOD_GROUP_CORRECTED: msg("Corrected a donor's blood group"),
  'CREATE:Donor': msg('Registered a donor'),
  'CREATE:Donation': msg('Recorded a donation'),
  'CREATE:BloodRequest': msg('Sent a blood request'),
  'VIEW:Donor': msg('Opened a donor record'),
  'VIEW:BloodUnit': msg('Opened a blood bag'),
  TEST_RECORDED: msg('Recorded screening tests'),
  DISCARD: msg('Removed a bag from stock'),
  APPROVE: msg('Approved a blood request'),
  REJECT: msg('Rejected a blood request'),
  RELEASE: msg('Took back an approval'),
  DISPATCH: msg('Sent blood to a hospital'),
  DELIVER: msg('Confirmed a delivery'),
  CANCEL: msg('Cancelled a blood request'),
  PAYMENT_STARTED: msg('Started a simulated payment'),
  PAYMENT_PAID: msg('Simulated payment received'),
  PAYMENT_FAILED: msg('Simulated payment: the card was declined'),
  PAYMENT_MESSAGE_REFUSED: msg('Refused a message that claimed to come from the payment gateway'),
  ADMIN_USER_CREATED: msg('Created a staff account'),
  ADMIN_USER_UPDATED: msg('Changed an account'),
  ADMIN_USER_ROLE_CHANGED: msg("Changed an account's role"),
  ADMIN_USER_TURNED_OFF: msg('Turned an account off'),
  ADMIN_USER_TURNED_ON: msg('Turned an account back on'),
  ADMIN_USER_SIGNED_OUT: msg('Signed an account out everywhere'),
  ADMIN_PASSWORD_RESET_ISSUED: msg("Reset an account's password"),
  ADMIN_CONFIRM_FAILED: msg('Protected change refused: wrong admin password'),
  ADMIN_HOSPITAL_ADDED: msg('Added a hospital'),
  ADMIN_HOSPITAL_CHANGED: msg('Changed a hospital'),
  ADMIN_HOSPITAL_REMOVED: msg('Removed a hospital'),
  ADMIN_SETTING_CHANGED: msg('Changed a site setting'),
};

/** LOGIN_FAILED becomes "Login failed". */
const tidy = (action: string): string => {
  const words = action.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export const actionText = (line: Pick<AuditLine, 'action' | 'entity'>): string =>
  t(ACTIONS[`${line.action}:${line.entity}`] ?? ACTIONS[line.action] ?? tidy(line.action));

/** True for a line that records something being refused. */
export const isProblem = (action: string): boolean => /_(FAILED|REFUSED|BLOCKED)$/.test(action);

/** 3 h 12 min, 2 days 4 h, 45 s. */
export function durationText(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ${minutes % 60} min`;
  const days = Math.floor(hours / 24);
  return days === 1 ? t('1 day {h} h', { h: hours % 24 }) : t('{n} days {h} h', { n: days, h: hours % 24 });
}

/** 14.2 MB, 1.3 GB. */
export function sizeText(bytes: number | null): string {
  if (bytes === null) return t('not known');
  const mb = bytes / 1024 / 1024;
  return mb < 1024 ? `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB` : `${(mb / 1024).toFixed(1)} GB`;
}
