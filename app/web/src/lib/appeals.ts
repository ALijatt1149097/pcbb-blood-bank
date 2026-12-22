// Public appeals for blood donors: the shapes the API sends, and the words
// the screens use for them. See app/api/src/routes/appeals.ts.
import { bags, dateLocale } from './format';
import { msg, t } from './i18n';
import type { Urgency } from '../api';

export type AppealState = 'OPEN' | 'EXPIRED' | 'FULFILLED' | 'CLOSED' | 'REMOVED';
export type OfferStatus = 'INVITED' | 'DECLINED' | 'OFFERED' | 'WITHDRAWN' | 'DONATED' | 'NOT_NEEDED';

/** An appeal as anyone may see it. Nothing in here names a person. */
export interface Appeal {
  id: string;
  /** For example APL-2026-000012. */
  number: string;
  bloodGroup: string;
  unitsNeeded: number;
  unitsDonated: number;
  unitsStillNeeded: number;
  urgency: Urgency;
  reason: string;
  neededBy: string;
  hospitalName: string;
  city: string;
  postedBy: 'HOSPITAL' | 'PERSON';
  /** True when the blood bank's staff confirmed the appeal with the hospital. */
  checkedByBank: boolean;
  donorsOffered: number;
  takingOffers: boolean;
  state: AppealState;
  postedAt: string;
}

/** One donor in the list the owner of an appeal sees. Name and number only when the donor agreed. */
export interface AppealOffer {
  id: string;
  status: OfferStatus;
  /** True when the owner asked this donor directly. */
  direct: boolean;
  at: string;
  name: string | null;
  bloodGroup: string | null;
  city: string;
  phone: string | null;
  /** Where "this donor gave blood" stands between the owner and the donor. */
  gave?: GaveState;
  /** The day the blood was given, as the first of the two said. */
  donatedOn?: string | null;
  /** What the owner may still say about this donor. The server decides. */
  can?: { gave: boolean; notNeeded: boolean; undo: boolean };
}

/**
 * A donation given for an appeal goes on the donor's record when both the
 * person who posted the appeal and the donor have said it happened.
 */
export type GaveState = 'NONE' | 'WAITING_FOR_DONOR' | 'WAITING_FOR_OWNER' | 'DONOR_SAYS_NO' | 'RECORDED' | 'NOT_RECORDED';
/** The donor's own view of it. `problem` says why it could not go on their record. */
export interface MyGave {
  state: GaveState;
  on: string | null;
  gift: boolean;
  problem: string | null;
}

/** What the signed-in person gets on top of the public part. The server decides every line of it. */
export interface AppealViewer {
  isOwner: boolean;
  offer: { status: OfferStatus; direct: boolean; at: string; gave?: MyGave | null } | null;
  canOffer: boolean;
  whyNot: string | null;
  contact: { name: string; phone: string; note: string | null } | null;
  offers: AppealOffer[] | null;
  directRequestsLeft: number | null;
  reported: boolean;
  removeNote: string | null;
  request: { id: string; number: string } | null;
  moderation: {
    postedByName: string;
    contactPhone: string;
    removedBy: string | null;
    closedAt: string | null;
    reports: { reason: string; note: string | null; at: string }[];
    /** How many "gave blood" claims are on record, still waiting for the other side, or denied by the donor. */
    gave?: { recorded: number; waiting: number; disputed: number };
  } | null;
  can: {
    edit: boolean; close: boolean; withdraw: boolean; decline: boolean; askDonors: boolean; report: boolean; remove: boolean; restore: boolean;
    /** The donor's side of "gave blood". */
    sayGave?: boolean; confirmGave?: boolean; denyGave?: boolean; takeBackGave?: boolean;
  };
}

export interface AppealDetail extends Appeal {
  viewer: AppealViewer | null;
}

export interface AppealBoard {
  total: number;
  page: number;
  pageSize: number;
  /** Every open appeal, whatever the filters say. */
  open: number;
  cities: { city: string; open: number }[];
  items: Appeal[];
}

/** A donor the owner of an appeal may ask directly. No name, no number, no id. */
export interface MatchingDonor {
  handle: string;
  bloodGroup: string;
  city: string;
  sameCity: boolean;
  sameGroup: boolean;
  experience: 'NEW' | 'SOME' | 'REGULAR';
}
export interface MatchingDonors {
  canAsk: boolean;
  whyNot: string | null;
  total: number;
  donors: MatchingDonor[];
}

export interface AppealOptions {
  canPost: boolean;
  whyNot: string | null;
  kind: 'PERSON' | 'HOSPITAL' | null;
  name: string | null;
  ownHospital: { id: string; name: string; city: string } | null;
  phone: string | null;
  hospitals: { id: string; name: string; city: string }[];
  cities: string[];
  requests: { id: string; number: string; bloodGroup: string; unitsRequested: number; urgency: Urgency; reason: string; neededBy: string }[];
  limits: { maxUnits: number; maxDaysAhead: number; maxOpen: number; daysShownAfter: number };
}

export interface MyAppeals {
  canPost: boolean;
  posted: Appeal[];
  offers: { status: OfferStatus; direct: boolean; at: string; appeal: Appeal; gave?: GaveState }[];
  /** Null for an account with no donor record. */
  openToRequests: boolean | null;
}

export interface AppealCounts {
  open: number;
  emergencies: number;
  forYou?: { bloodGroup: string | null; canHelp: number | null; requests: number; toConfirm?: number };
  mine?: { open: number; offersWaiting: number; toConfirm?: number };
  reported?: number;
}

export interface ManagedAppeal extends Appeal {
  postedByName: string;
  reports: number;
}

export const APPEAL_STATE_LABELS: Record<AppealState, string> = {
  OPEN: msg('Open'),
  EXPIRED: msg('Date has passed'),
  FULFILLED: msg('Blood found'),
  CLOSED: msg('Closed'),
  REMOVED: msg('Taken down'),
};

export const REPORT_REASONS: Record<string, string> = {
  FAKE: msg('It looks made up'),
  ASKS_FOR_MONEY: msg('Someone asked for money'),
  WRONG_DETAILS: msg('The details are wrong'),
  ALREADY_SOLVED: msg('The blood was already found'),
  OTHER: msg('Something else'),
};

export const EXPERIENCE_LABELS: Record<MatchingDonor['experience'], string> = {
  NEW: msg('New donor'),
  SOME: msg('Has given before'),
  REGULAR: msg('Regular donor'),
};

/** "Posted 3 hours ago", in the fewest words that are still true. */
export function timeAgo(value: string, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return t('just now');
  if (minutes < 60) return minutes === 1 ? t('1 minute ago') : t('{n} minutes ago', { n: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? t('1 hour ago') : t('{n} hours ago', { n: hours });
  const days = Math.round(hours / 24);
  return days === 1 ? t('1 day ago') : t('{n} days ago', { n: days });
}

/** "today", "tomorrow", or the date: when the blood is needed, counted from the reader's own day. */
export function neededByText(neededBy: string, todayString: string): string {
  const days = Math.round((Date.parse(`${neededBy}T00:00:00Z`) - Date.parse(`${todayString}T00:00:00Z`)) / 86400000);
  if (days === 0) return t('today');
  if (days === 1) return t('tomorrow');
  if (days === -1) return t('yesterday');
  return new Date(`${neededBy}T00:00:00Z`).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** The address of an appeal, for sharing. */
export const appealLink = (id: string): string => `${window.location.origin}/appeals/${id}`;

/**
 * The short link for passing an appeal on. It leads to the same page, and
 * unlike the page itself it lets WhatsApp show a title and a picture.
 */
export const shareLink = (id: string): string => `${window.location.origin}/s/${id}`;

/** The message a share starts with. It repeats only what is on the public page. */
export function shareText(appeal: Appeal): string {
  return t('{group} blood needed: {bags} at {hospital}, {city}. Can you donate, or pass this on?', { group: appeal.bloodGroup, bags: bags(appeal.unitsStillNeeded), hospital: appeal.hospitalName, city: appeal.city });
}

/** "an A+" but "a B+": the right little word in front of a blood group. */
export const aGroup = (group: string): string => `${/^[AO]/.test(group) ? 'an' : 'a'} ${group}`;
