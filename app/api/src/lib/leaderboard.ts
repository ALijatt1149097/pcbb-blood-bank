// The university leaderboard: which university's donors have given the most
// blood, this year or ever.
//
// It ranks groups, never people. No donor's name, blood group or count
// appears on it, and a university is listed only once it has a few members
// (LEADERBOARD_MIN_MEMBERS), so that no row is one known person's record.
// That also keeps it in step with the donor levels, which on purpose do not
// rank one donor against another: nobody should feel pushed to give blood
// more often than is safe. A university climbs by bringing in new donors.
import type { Prisma } from '@prisma/client';
import { CAMPUSES, campusById } from './campuses.js';
import { LEADERBOARD_MIN_MEMBERS } from './communityRules.js';
import { bankToday, dayString } from './dates.js';
import { prisma } from './prisma.js';
import { remember } from './remember.js';

type Db = Prisma.TransactionClient;

export const PERIODS = ['year', 'all'] as const;
export type Period = (typeof PERIODS)[number];

/** The first day that counts: 1 January of this year at the blood bank, or no limit. */
export function periodStart(period: Period, today: Date = bankToday()): Date | null {
  return period === 'year' ? new Date(Date.UTC(today.getUTCFullYear(), 0, 1)) : null;
}

export interface Standing {
  campusId: string;
  name: string;
  city: string;
  /** 1 is the top. Universities with the same numbers share a place. */
  rank: number;
  /** Donors who chose this university. */
  members: number;
  /** Members who gave blood in the period. */
  donors: number;
  /** Donations by its members in the period. */
  donations: number;
}

interface Tally {
  members: number;
  donors: number;
  donations: number;
}

/** Counts members, donors and donations for every university that has at least one member. */
async function tally(db: Db, period: Period): Promise<Map<string, Tally>> {
  const profiles = await db.communityProfile.findMany({ where: { campusId: { not: null } }, select: { donorId: true, campusId: true } });
  const campusOf = new Map(profiles.map((profile) => [profile.donorId, profile.campusId!]));
  const from = periodStart(period);
  const given = await db.donation.groupBy({
    by: ['donorId'],
    where: { donorId: { in: [...campusOf.keys()] }, ...(from ? { donatedAt: { gte: from } } : {}) },
    _count: { _all: true },
  });

  const totals = new Map<string, Tally>();
  const of = (campusId: string): Tally => {
    let entry = totals.get(campusId);
    if (!entry) totals.set(campusId, (entry = { members: 0, donors: 0, donations: 0 }));
    return entry;
  };
  for (const campusId of campusOf.values()) of(campusId).members += 1;
  for (const row of given) {
    const entry = of(campusOf.get(row.donorId)!);
    entry.donors += 1;
    entry.donations += row._count._all;
  }
  return totals;
}

/** The whole board for a period: the listed universities in order, and how many are still too small to list. */
export async function buildLeaderboard(db: Db, period: Period) {
  const totals = await tally(db, period);
  const listed = [...totals]
    // A university that was taken off the list in campuses.ts simply drops out.
    .filter(([campusId, entry]) => campusById(campusId) && entry.members >= LEADERBOARD_MIN_MEMBERS)
    .map(([campusId, entry]) => ({ campusId, name: campusById(campusId)!.name, city: campusById(campusId)!.city, ...entry }))
    // Most donations first. Among equals, the one with more donors, then by name so the order never jumps about.
    .sort((a, b) => b.donations - a.donations || b.donors - a.donors || a.name.localeCompare(b.name));

  const standings: Standing[] = [];
  listed.forEach((row, index) => {
    const previous = standings[index - 1];
    const tied = previous && previous.donations === row.donations && previous.donors === row.donors;
    standings.push({ ...row, rank: tied ? previous.rank : index + 1 });
  });

  return {
    period,
    from: dayString(periodStart(period)),
    minMembers: LEADERBOARD_MIN_MEMBERS,
    standings,
    // Told as a number only: which universities these are would give away their one or two members.
    gettingStarted: [...totals].filter(([campusId, entry]) => campusById(campusId) && entry.members < LEADERBOARD_MIN_MEMBERS).length,
    universities: CAMPUSES.length,
    countedAt: new Date().toISOString(),
  };
}

export type Leaderboard = Awaited<ReturnType<typeof buildLeaderboard>>;

/** How long a counted board is reused. Anyone can open the page, so it must not cost a count per visitor. */
export const LEADERBOARD_SECONDS = 60;

const kept = {
  year: remember(LEADERBOARD_SECONDS, () => buildLeaderboard(prisma, 'year')),
  all: remember(LEADERBOARD_SECONDS, () => buildLeaderboard(prisma, 'all')),
};

export const leaderboard = (period: Period): Promise<Leaderboard> => kept[period]();

/** Throws the kept boards away, after a donor joined or left a university. */
export function forgetLeaderboards(): void {
  kept.year.forget();
  kept.all.forget();
}

/**
 * Where one university stands, for a member of it. A university that is
 * still too small to be listed has no place yet; its member is told how
 * many more people it needs.
 */
export async function standingOf(db: Db, campusId: string, period: Period = 'year') {
  const board = await leaderboard(period);
  const listed = board.standings.find((row) => row.campusId === campusId);
  if (listed) return { listed: true as const, rank: listed.rank, of: board.standings.length, members: listed.members, donations: listed.donations, needs: 0 };
  const members = await db.communityProfile.count({ where: { campusId } });
  return { listed: false as const, rank: null, of: board.standings.length, members, donations: null, needs: Math.max(LEADERBOARD_MIN_MEMBERS - members, 0) };
}
