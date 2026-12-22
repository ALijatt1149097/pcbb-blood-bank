// What the API sends for blood drives, the map and the shortage forecast,
// and the small helpers their screens share. The server's side of each is in
// app/api/src/lib: drives.ts, forecast.ts, and routes/map.ts.
import type { Role, StockLevel } from '../api';
import { msg, screenLang, t } from './i18n';

// The server enforces permissions. These helpers only decide what to show.
/** May approve, decline and close drives, and mark who came. */
export const canRunDrives = (role: Role) => ['SUPER_ADMIN', 'BANK_STAFF'].includes(role);
/** May read every drive, with the donors signed up. */
export const canReadAllDrives = (role: Role) => ['SUPER_ADMIN', 'BANK_STAFF', 'AUDITOR'].includes(role);
export const canSeeForecast = (role: Role) => ['SUPER_ADMIN', 'BANK_STAFF', 'LAB_TECH', 'AUDITOR'].includes(role);

// ------------------------------------------------------------- Blood drives

export type DriveStatus = 'PROPOSED' | 'APPROVED' | 'DECLINED' | 'CANCELLED' | 'COMPLETED';
export type OrganisationType = 'UNIVERSITY' | 'COMPANY' | 'COMMUNITY' | 'OTHER';
export type SignupStatus = 'SIGNED_UP' | 'CANCELLED' | 'ATTENDED' | 'NO_SHOW';

export const ORGANISATION_LABELS: Record<OrganisationType, string> = {
  UNIVERSITY: msg('University or college'),
  COMPANY: msg('Company'),
  COMMUNITY: msg('Community group'),
  OTHER: msg('Something else'),
};

/** What anyone may read about a drive. No person is named in it. */
export interface DrivePublic {
  id: string;
  /** For example DRV-2026-0007. */
  number: string;
  organisation: string;
  organisationType: OrganisationType;
  city: string;
  venue: string;
  day: string;
  startTime: string;
  endTime: string;
  status: DriveStatus;
  /** Null until the blood bank approves the drive and says how many places it has. */
  capacity: number | null;
  signedUp: number;
  placesLeft: number | null;
  /** True while a donor can still take a place. */
  open: boolean;
  centre: { id: string; name: string; city: string } | null;
  latitude: number | null;
  longitude: number | null;
}

/** The same, plus what its host may know. */
export interface DriveForHost extends DrivePublic {
  expectedDonors: number;
  notes: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  bagsCollected: number | null;
  createdAt: string;
}

export interface DriveSignup {
  id: string;
  status: SignupStatus;
  signedUpAt: string;
  donor: { id: string; fullName: string; bloodGroup: string | null };
}

/** One drive, as the server describes it to whoever is asking. */
export interface DriveView extends DrivePublic, Partial<Omit<DriveForHost, keyof DrivePublic>> {
  viewer: 'staff' | 'host' | 'public';
  isHost: boolean;
  mySignup: { id: string; status: SignupStatus } | null;
  /** Whether this person may give blood on the day. Null for someone with no donor record. */
  eligibility: { eligible: boolean; reason: string } | null;
  /** What the signed-in person may do with this drive right now. The server decides. */
  can: { approve: boolean; decline: boolean; cancel: boolean; complete: boolean; markAttendance: boolean; signUp: boolean; cancelSignup: boolean };
  // Sent to the blood bank only.
  proposedBy?: { fullName: string; email: string | null; role: Role; phone: string | null };
  decidedBy?: string | null;
  signups?: DriveSignup[];
}

export interface DriveRules {
  minDaysAhead: number;
  maxDaysAhead: number;
  minDonors: number;
  maxDonors: number;
  earliest: string;
  latest: string;
  minHours: number;
  maxOpenProposals: number;
}

export interface PublicDrives {
  today: string;
  rules: DriveRules;
  cities: string[];
  items: DrivePublic[];
}

export interface MyDrives {
  today: string;
  hasDonorRecord: boolean;
  hosting: DriveForHost[];
  signups: (DrivePublic & { signup: { id: string; status: SignupStatus; signedUpAt: string } })[];
}

export interface DriveCounts {
  waiting: number;
  upcoming: number;
  thisWeek: number;
  toClose: number;
}

/** 2026-12-25 becomes Fri 25 Dec 2026. */
export function formatDay(day: string): string {
  const date = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  if (screenLang() === 'ur') return date.toLocaleDateString('ur-PK-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).replace(',', '');
}

/** The parts of a day, for the date block beside a drive. */
export function dayParts(day: string): { weekday: string; date: string; month: string } {
  const date = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  const urdu = screenLang() === 'ur';
  const part = (options: Intl.DateTimeFormatOptions) => date.toLocaleDateString(urdu ? 'ur-PK-u-nu-latn' : 'en-GB', { ...options, timeZone: 'UTC' });
  return { weekday: part({ weekday: urdu ? 'long' : 'short' }), date: part({ day: 'numeric' }), month: part({ month: urdu ? 'long' : 'short' }) };
}

/** How many whole days from `today` to `day`, both as YYYY-MM-DD. */
export const daysUntil = (today: string, day: string): number =>
  Math.round((Date.parse(`${day.slice(0, 10)}T00:00:00Z`) - Date.parse(`${today.slice(0, 10)}T00:00:00Z`)) / 86_400_000);

/** today, tomorrow, in 5 days, yesterday, 3 days ago. */
export function inDaysText(days: number): string {
  if (days === 0) return t('today');
  if (days === 1) return t('tomorrow');
  if (days === -1) return t('yesterday');
  return days > 0 ? t('in {n} days', { n: days }) : t('{n} days ago', { n: -days });
}

/** 1 place left, 12 places left, Full. */
export function placesText(drive: Pick<DrivePublic, 'placesLeft'>): string {
  if (drive.placesLeft === null) return '';
  if (drive.placesLeft === 0) return t('Full');
  return drive.placesLeft === 1 ? t('1 place left') : t('{n} places left', { n: drive.placesLeft });
}

// ------------------------------------------------------------------ The map

export interface MapCentre {
  id: string;
  name: string;
  city: string;
  address: string;
  /** The main bank, where the lab is. */
  main: boolean;
  latitude: number;
  longitude: number;
  /** Usable bags of all groups. Sent to staff only. */
  total?: number;
  /** `available` is sent to staff only. Everyone else gets the level. */
  stock: { bloodGroup: string; level: StockLevel; available?: number }[];
}

export interface PlacesMapData {
  today: string;
  /** A centre with fewer bags of a group than this is "low" for that group. */
  lowBelow: number;
  /** The blood groups donors are most needed for, worst first. */
  mostNeeded: string[];
  cities: { name: string; latitude: number; longitude: number }[];
  centres: MapCentre[];
  hospitals: { name: string; city: string; latitude: number; longitude: number }[];
  drives: DrivePublic[];
  /** True when the numbers of bags are included. */
  counts: boolean;
}

// ------------------------------------------------------------- The forecast

export type ForecastStatus = 'OUT' | 'LOW' | 'WARNING' | 'WATCH' | 'OK';

export interface ForecastGroup {
  bloodGroup: string;
  available: number;
  awaitingTests: number;
  /** Bags sent to hospitals per day, on average over the last four weeks. */
  dailyUse: number;
  dailyIncoming: number;
  /** Bags hospitals have asked for that are not decided yet. */
  pendingBags: number;
  /** Bags expected from the people signed up for coming drives. */
  fromDrives: number;
  /** Bags expected to pass their expiry date unused. */
  expiring: number;
  /** Bags expected to be asked for when none are left. */
  shortfall: number;
  status: ForecastStatus;
  lowIn: number | null;
  lowOn: string | null;
  outIn: number | null;
  outOn: string | null;
  recoversIn: number | null;
  recoversOn: string | null;
  endStock: number;
  /** Registered donors of this group who may give today. */
  donorsReady: number;
  points: { day: string; stock: number }[];
}

export interface Forecast {
  today: string;
  rules: { horizonDays: number; lookbackDays: number; warningDays: number; lowStockUnits: number; passRate: number; driveShowRate: number; shelfLifeDays: number };
  groups: ForecastGroup[];
  drives: { id: string; number: string; organisation: string; city: string; day: string; signedUp: number; expectedBags: number }[];
}

/** The forecast's verdict on a group, in a few words. */
export function forecastText(group: ForecastGroup): string {
  switch (group.status) {
    case 'OUT':
      return group.recoversIn !== null ? t('None in stock. Expected back {when}', { when: inDaysText(group.recoversIn) }) : t('None in stock');
    case 'LOW':
      if (group.recoversIn !== null) return t('Low now. Expected back above the mark {when}', { when: inDaysText(group.recoversIn) });
      return group.outIn !== null ? t('Low now. Expected to run out {when}', { when: inDaysText(group.outIn) }) : t('Low now, and not expected to recover');
    case 'WARNING':
    case 'WATCH':
      return t('Expected to run low {when}', { when: inDaysText(group.lowIn ?? 0) });
    case 'OK':
      return t('Not expected to run low');
  }
}

/** Today's date at the blood bank (Pakistan time, five hours ahead of UTC), as YYYY-MM-DD. */
export const bankToday = (): string => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
