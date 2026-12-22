// Invites, the university leaderboard and "reached a hospital" updates:
// the shapes the API sends, and the small helpers the screens share.

import { screenLang, t } from './i18n';

// ------------------------------------------------------------------ Shapes

export interface Campus {
  id: string;
  name: string;
  city: string;
}

/** What a donor is told about their invites. Friends are never named. */
export interface InviteInfo {
  code: string;
  friends: { joinedOn: string; donated: boolean }[];
  joined: number;
  donated: number;
  points: number;
  /** Set when this account itself joined through a friend's invite. */
  invited: { joinedOn: string; bonusEarned: boolean } | null;
  canEnterCode: boolean;
  enterCodeUntil: string | null;
  rules: { inviterPoints: number; friendPoints: number; windowDays: number };
}

export interface CampusStanding {
  /** False while the university has too few members to be shown. */
  listed: boolean;
  rank: number | null;
  /** How many universities are on the board. */
  of: number;
  members: number;
  donations: number | null;
  /** How many more members it needs to be shown. */
  needs: number;
}

export interface CampusInfo {
  current: Campus | null;
  standing: CampusStanding | null;
  /** The date from which the university can be changed again, or null if it can be now. */
  changeFrom: string | null;
  changeDays: number;
  options: Campus[];
}

export interface ImpactUpdate {
  donatedOn: string;
  reachedOn: string;
  /** Null when updates name the city only. */
  hospital: string | null;
  city: string;
  isNew: boolean;
}

export interface ImpactInfo {
  donations: number;
  reached: number;
  unseen: number;
  updates: ImpactUpdate[];
}

export interface CommunityInfo {
  invite: InviteInfo;
  campus: CampusInfo;
  impact: ImpactInfo;
}

export type Period = 'year' | 'all';

export interface Standing {
  campusId: string;
  name: string;
  city: string;
  rank: number;
  members: number;
  donors: number;
  donations: number;
}

export interface LeaderboardInfo {
  period: Period;
  from: string | null;
  minMembers: number;
  standings: Standing[];
  /** Universities that have members but too few to be shown. A number only. */
  gettingStarted: number;
  universities: number;
  countedAt: string;
}

// ------------------------------------------------------------------ Invites

export const INVITE_PATH = '/invite';

/** The link a donor sends to friends. It holds the code and nothing about the donor. */
export const inviteLink = (code: string): string => `${window.location.origin}${INVITE_PATH}/${code}`;

/** K7QM2XPD is easier to read out as K7QM-2XPD. */
export const spellCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;

/** What people type or paste, tidied the way the server does. Null when it cannot be a code. */
export function readInviteCode(text: string): string | null {
  const code = text.replace(/[\s-]/g, '').toUpperCase();
  return /^[A-HJKMNP-Z2-9]{8}$/.test(code) ? code : null;
}

// A visitor who opens an invite link has no account yet. The code waits in
// this browser while they create one, and is handed in once they are signed
// in (see InviteCarryOver in components/community.tsx).
const STORED_INVITE = 'pcbb.invite';
const KEEP_DAYS = 14;

export function keepInvite(code: string): void {
  try {
    localStorage.setItem(STORED_INVITE, JSON.stringify({ code, at: Date.now() }));
  } catch {
    // Private browsing can refuse storage. The code can still be typed in later.
  }
}

export function keptInvite(): string | null {
  try {
    const kept = JSON.parse(localStorage.getItem(STORED_INVITE) ?? 'null') as { code?: unknown; at?: unknown } | null;
    if (!kept || typeof kept.code !== 'string' || typeof kept.at !== 'number') return null;
    if (Date.now() - kept.at > KEEP_DAYS * 24 * 3600 * 1000) {
      dropInvite();
      return null;
    }
    return readInviteCode(kept.code);
  } catch {
    return null;
  }
}

export function dropInvite(): void {
  try {
    localStorage.removeItem(STORED_INVITE);
  } catch {
    // Nothing to remove.
  }
}

// ------------------------------------------------------------------ Sharing

/** A link that opens WhatsApp with the message ready to send. The person still chooses who gets it. */
export const whatsAppLink = (text: string): string => `https://wa.me/?text=${encodeURIComponent(text)}`;

export const inviteMessage = (code: string, friendPoints: number): string =>
  t('I give blood with PCBB. Join me: it takes a few minutes to sign up, and we each earn {points} points when you first give blood. {link}', { points: friendPoints, link: inviteLink(code) });

/** The city only: the message is going out to other people, so it says less than the donor's own screen. */
export const impactMessage = (update: Pick<ImpactUpdate, 'city'>, code: string): string =>
  t('Blood I gave has reached a hospital in {city}. If you can give blood too, join me on PCBB: {link}', { city: update.city, link: inviteLink(code) });

// ------------------------------------------------------------- Small helpers

/** Tells the menu to count the donor's unread updates again. */
export const COMMUNITY_CHANGED = 'pcbb:community-changed';
export const announceCommunityChange = (): void => {
  window.dispatchEvent(new Event(COMMUNITY_CHANGED));
};

/** Tells an open Community screen that a waiting invite code was just handed in, so it shows the result. */
export const INVITE_HANDED_IN = 'pcbb:invite-handed-in';
export const announceInviteHandedIn = (): void => {
  window.dispatchEvent(new Event(INVITE_HANDED_IN));
};

/** 1st, 2nd, 3rd, 4th, 11th, 22nd. */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

/** 1 donation, 2 donations. */
export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The same counts, in the language of the screen. */
export const donationsText = (n: number): string => (n === 1 ? t('1 donation') : t('{n} donations', { n }));
export const membersText = (n: number): string => (n === 1 ? t('1 member') : t('{n} members', { n }));
export const universitiesText = (n: number): string => (n === 1 ? t('1 university') : t('{n} universities', { n }));
/** "3rd" in English; in Urdu, "No. 3". */
export const rankText = (n: number): string => (screenLang() === 'ur' ? t('No. {n}', { n }) : ordinal(n));
