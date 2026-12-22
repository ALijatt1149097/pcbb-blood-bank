// Donor levels, points and badges: the blood bank's way of saying thank you.
//
// Nothing here is stored. Points, level and badges are worked out from the
// donation records every time someone asks, so they can never disagree with
// those records, and there is no points balance that could be edited.
//
// The rules are written so that they never push anyone to give blood more
// often than is safe:
//
//   - Points come only from donations that are on record, and the donation
//     rules (12 weeks apart, see rules.ts) are enforced before a donation
//     can be recorded at all.
//   - There are no streaks to lose and nothing expires. Waiting costs nothing.
//   - There is no ranking of donors against each other. A donor sees only
//     their own progress.
import { invitePointsFor, type PointsLine } from './community.js';
import { INVITE_POINTS_FRIEND, INVITE_POINTS_INVITER } from './communityRules.js';
import { prisma } from './prisma.js';

export const POINTS = {
  /** For every donation on record. */
  DONATION: 100,
  /** Extra, when the donation was given at a visit the donor had booked. */
  KEPT_VISIT: 20,
  /** For each friend the donor invited who has given blood (see lib/community.ts). */
  INVITED_FRIEND: INVITE_POINTS_INVITER,
  /** Once, for the first donation of a donor who joined through an invite. */
  JOINED_BY_INVITE: INVITE_POINTS_FRIEND,
} as const;

export const LEVELS = [
  { id: 'NEW', name: 'New donor', points: 0 },
  { id: 'BRONZE', name: 'Bronze donor', points: 100 },
  { id: 'SILVER', name: 'Silver donor', points: 300 },
  { id: 'GOLD', name: 'Gold donor', points: 600 },
  { id: 'PLATINUM', name: 'Platinum donor', points: 1200 },
  { id: 'DIAMOND', name: 'Diamond donor', points: 2500 },
] as const;
export type LevelId = (typeof LEVELS)[number]['id'];

/** What the records say about one donor. Donations are listed oldest first. */
export interface DonorFacts {
  bloodGroup: string | null;
  donations: {
    donatedAt: Date;
    /** Given at a visit the donor had booked. */
    booked: boolean;
    /** Checked in at the desk by scanning the donor card. */
    byCard: boolean;
  }[];
  /** Points that do not come from the donor's own donations: today, the invite points. */
  extras?: PointsLine[];
}

const YEAR_MS = 365 * 24 * 3600 * 1000;
const day = (date: Date): string => date.toISOString().slice(0, 10);

/** The level a number of points gives. */
export const levelFor = (points: number) => [...LEVELS].reverse().find((level) => points >= level.points)!;

/** The most donations that fall inside any twelve months, and the day that count was first reached. */
function busiestYear(dates: Date[], need: number): { have: number; reachedOn: Date | null } {
  let have = 0;
  let reachedOn: Date | null = null;
  dates.forEach((last, index) => {
    const inWindow = dates.slice(0, index + 1).filter((date) => last.getTime() - date.getTime() < YEAR_MS).length;
    have = Math.max(have, inWindow);
    if (inWindow >= need && !reachedOn) reachedOn = last;
  });
  return { have, reachedOn };
}

/** Works out points, level and badges from the facts. A pure function: same facts, same answer. */
export function rewardsFrom(facts: DonorFacts) {
  const donations = facts.donations;
  const dates = donations.map((donation) => donation.donatedAt);

  // Walk through the donations in date order, adding up the points, and
  // note the day each level was reached.
  // Invite points take their place by date. On the same day the donation
  // comes first: an invite is only rewarded because of a donation.
  const lines: PointsLine[] = donations.map((donation) => ({
    on: day(donation.donatedAt),
    points: POINTS.DONATION + (donation.booked ? POINTS.KEPT_VISIT : 0),
    why: donation.booked ? 'Donation at a booked visit' : 'Donation',
  }));
  const history = [...lines, ...(facts.extras ?? [])].sort((a, b) => a.on.localeCompare(b.on));
  let points = 0;
  const reached = new Map<LevelId, string | null>([['NEW', null]]);
  for (const line of history) {
    points += line.points;
    const level = levelFor(points);
    for (const earlier of LEVELS) {
      if (earlier.points <= level.points && !reached.has(earlier.id)) reached.set(earlier.id, line.on);
    }
  }

  const level = levelFor(points);
  const next = LEVELS[LEVELS.findIndex((l) => l.id === level.id) + 1] ?? null;

  const nth = (n: number): string | null => (dates[n - 1] ? day(dates[n - 1]!) : null);
  const firstWhere = (test: (d: DonorFacts['donations'][number]) => boolean): string | null => {
    const found = donations.find(test);
    return found ? day(found.donatedAt) : null;
  };
  const count = (test: (d: DonorFacts['donations'][number]) => boolean): number => donations.filter(test).length;
  const yearRound = busiestYear(dates, 3);
  const rare = facts.bloodGroup?.endsWith('-') ?? false;

  const badge = (id: string, name: string, how: string, have: number, need: number, earnedOn: string | null) => ({
    id, name, how, earned: have >= need, earnedOn: have >= need ? earnedOn : null, have: Math.min(have, need), need,
  });
  const badges = [
    badge('FIRST_DONATION', 'First donation', 'Give blood for the first time.', donations.length, 1, nth(1)),
    badge('THREE_DONATIONS', 'Three donations', 'Give blood three times.', donations.length, 3, nth(3)),
    badge('FIVE_DONATIONS', 'Five donations', 'Give blood five times.', donations.length, 5, nth(5)),
    badge('TEN_DONATIONS', 'Ten donations', 'Give blood ten times.', donations.length, 10, nth(10)),
    badge('KEPT_VISIT', 'On time', 'Book a visit and give blood on that day.', count((d) => d.booked), 1, firstWhere((d) => d.booked)),
    badge('CARD_CHECK_IN', 'Card carrier', 'Check in at the desk with your donor card.', count((d) => d.byCard), 1, firstWhere((d) => d.byCard)),
    badge('YEAR_ROUND', 'Year-round donor', 'Give blood three times within twelve months.', yearRound.have, 3, yearRound.reachedOn ? day(yearRound.reachedOn) : null),
    // Offered only to donors it can apply to. A badge nobody with a common
    // blood group could ever earn would only be a locked box on their screen.
    ...(rare ? [badge('RARE_GROUP', 'Rare blood group', 'Give blood with a rhesus-negative group, which few people have.', donations.length, 1, nth(1))] : []),
  ];

  return {
    points,
    donations: donations.length,
    level: { id: level.id, name: level.name, points: level.points, reachedOn: reached.get(level.id) ?? null },
    next: next ? { id: next.id, name: next.name, points: next.points, pointsToGo: next.points - points } : null,
    badges,
    // Newest first, as a statement reads.
    history: history.reverse(),
  };
}

export type Rewards = ReturnType<typeof rewardsFrom>;

/** Loads the facts for one donor and works out their rewards. Null when there is no such donor. */
export async function rewardsFor(donorId: string): Promise<Rewards | null> {
  const donor = await prisma.donor.findUnique({
    where: { id: donorId },
    select: {
      bloodGroup: true,
      donations: { orderBy: { donatedAt: 'asc' }, select: { donatedAt: true, appointment: { select: { checkedInWith: true } } } },
    },
  });
  if (!donor) return null;
  const invites = await invitePointsFor(prisma, donorId);
  return rewardsFrom({
    extras: invites.history,
    bloodGroup: donor.bloodGroup,
    donations: donor.donations.map((donation) => ({
      donatedAt: donation.donatedAt,
      booked: donation.appointment !== null,
      byCard: donation.appointment?.checkedInWith === 'CARD',
    })),
  });
}
