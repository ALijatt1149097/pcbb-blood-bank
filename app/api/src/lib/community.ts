// Invites: a donor's own invite code, who joined through it, and the points
// both sides earn when the friend gives blood.
//
// Two decisions shape this file.
//
// 1. Nothing about a friend is shown to the person who invited them except
//    "joined" and "has given blood". No name, no blood group, no date of
//    the donation. An invite link can end up anywhere (a class group, a
//    public post), so the inviter may not know who used it, and PCBB must
//    not tell them.
//
// 2. "The friend has given blood" is read from the donation records every
//    time, not stored. The points can therefore never disagree with the
//    donations, and the route that records a donation needs no change.
//    Points come with the donation itself, whatever the lab finds later:
//    if they waited for the test, missing points would tell the inviter
//    their friend's test result.
import { randomInt } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { INVITE_ALPHABET, INVITE_CODE_LENGTH, INVITE_POINTS_FRIEND, INVITE_POINTS_INVITER, INVITE_WINDOW_DAYS } from './communityRules.js';
import { addDays, bankToday, dayString } from './dates.js';
import { Refusal } from './http.js';

type Db = Prisma.TransactionClient;

/** A fresh invite code, for example K7QM2XPD. randomInt uses the system's secure random source. */
export function newInviteCode(): string {
  let code = '';
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) code += INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)];
  return code;
}

const CODE_SHAPE = new RegExp(`^[${INVITE_ALPHABET}]{${INVITE_CODE_LENGTH}}$`);

/** What people type or paste, tidied: "k7qm-2xpd " becomes K7QM2XPD. Null when it cannot be a code. */
export function readInviteCode(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const code = text.replace(/[\s-]/g, '').toUpperCase();
  return CODE_SHAPE.test(code) ? code : null;
}

/** The donor's community row. It is made the first time it is needed. */
export async function profileOf(db: Db, donorId: string) {
  const existing = await db.communityProfile.findUnique({ where: { donorId } });
  if (existing) return existing;
  // A new code could, once in a very long while, equal an existing one. The
  // database refuses that (the column is unique), so try again with another.
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.communityProfile.create({ data: { donorId, inviteCode: newInviteCode() } });
    } catch (error) {
      const taken = error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
      if (!taken || attempt >= 4) throw error;
      // Two requests for the same donor at the same moment: the other one won.
      const other = await db.communityProfile.findUnique({ where: { donorId } });
      if (other) return other;
    }
  }
}

/** The day a referral started counting, on the blood bank's calendar. */
const joinedDay = (referral: { createdAt: Date }): Date => bankToday(referral.createdAt);

/**
 * For each referral, the date of the friend's first donation on or after
 * the day they joined, or null if there is none yet.
 */
async function firstDonations(db: Db, referrals: { inviteeId: string; createdAt: Date }[]): Promise<Map<string, Date>> {
  if (referrals.length === 0) return new Map();
  const earliest = referrals.reduce((min, r) => (joinedDay(r) < min ? joinedDay(r) : min), joinedDay(referrals[0]!));
  const donations = await db.donation.findMany({
    where: { donorId: { in: referrals.map((r) => r.inviteeId) }, donatedAt: { gte: earliest } },
    orderBy: { donatedAt: 'asc' },
    select: { donorId: true, donatedAt: true },
  });
  const first = new Map<string, Date>();
  for (const referral of referrals) {
    const day = joinedDay(referral);
    const donation = donations.find((d) => d.donorId === referral.inviteeId && d.donatedAt >= day);
    if (donation) first.set(referral.inviteeId, donation.donatedAt);
  }
  return first;
}

export interface PointsLine {
  /** The day the points were earned, as 2026-12-22. */
  on: string;
  points: number;
  why: string;
}

/**
 * The points a donor has from invites: for each friend of theirs who has
 * given blood, and once for themselves if they joined through an invite and
 * have given blood since. `history` lists each award, so a points statement
 * that includes these adds up.
 *
 * Meant to be added to the donor levels (lib/rewards.ts) with one line.
 */
export async function invitePointsFor(db: Db, donorId: string) {
  const [sent, received] = await Promise.all([
    db.referral.findMany({ where: { inviterId: donorId }, orderBy: { createdAt: 'asc' }, select: { inviteeId: true, createdAt: true } }),
    db.referral.findUnique({ where: { inviteeId: donorId }, select: { inviteeId: true, createdAt: true } }),
  ]);
  const first = await firstDonations(db, [...sent, ...(received ? [received] : [])]);

  const history: PointsLine[] = [];
  for (const referral of sent) {
    const day = first.get(referral.inviteeId);
    if (day) history.push({ on: dayString(day)!, points: INVITE_POINTS_INVITER, why: 'A friend you invited gave blood' });
  }
  const invitesRewarded = history.length;
  const ownFirst = received ? first.get(donorId) : undefined;
  const welcomeBonus = ownFirst ? INVITE_POINTS_FRIEND : 0;
  if (ownFirst) history.push({ on: dayString(ownFirst)!, points: INVITE_POINTS_FRIEND, why: 'Your first donation after joining through an invite' });
  history.sort((a, b) => a.on.localeCompare(b.on));

  return { points: invitesRewarded * INVITE_POINTS_INVITER + welcomeBonus, invitesRewarded, welcomeBonus, history };
}

/** What the Community screen shows a donor about their invites. */
export async function inviteView(db: Db, donor: { id: string; user: { createdAt: Date } | null }, inviteCode: string) {
  const [sent, received, points] = await Promise.all([
    db.referral.findMany({ where: { inviterId: donor.id }, orderBy: { createdAt: 'asc' }, select: { inviteeId: true, createdAt: true } }),
    db.referral.findUnique({ where: { inviteeId: donor.id }, select: { createdAt: true } }),
    invitePointsFor(db, donor.id),
  ]);
  const first = await firstDonations(db, sent);
  const closes = donor.user ? addDays(donor.user.createdAt, INVITE_WINDOW_DAYS) : null;
  return {
    code: inviteCode,
    // No names and no ids: only what the inviter is entitled to know.
    friends: sent.map((referral) => ({ joinedOn: dayString(joinedDay(referral))!, donated: first.has(referral.inviteeId) })),
    joined: sent.length,
    donated: points.invitesRewarded,
    points: points.points,
    invited: received
      ? { joinedOn: dayString(joinedDay(received))!, bonusEarned: points.welcomeBonus > 0 }
      : null,
    // A friend's code can be entered for a short while after creating the account.
    canEnterCode: !received && closes !== null && closes > new Date(),
    enterCodeUntil: !received && closes ? closes : null,
    rules: { inviterPoints: INVITE_POINTS_INVITER, friendPoints: INVITE_POINTS_FRIEND, windowDays: INVITE_WINDOW_DAYS },
  };
}

/**
 * Records that `donor` joined through the invite `code`. Refuses, with a
 * reason the person can act on, when the rules do not allow it.
 */
export async function acceptInvite(db: Db, donor: { id: string; user: { createdAt: Date } | null }, code: string) {
  const inviter = await db.communityProfile.findUnique({ where: { inviteCode: code }, select: { donorId: true } });
  if (!inviter) throw new Refusal(404, 'That invite code is not known. Check it with your friend');
  if (inviter.donorId === donor.id) throw new Refusal(422, 'That is your own invite code. It is for your friends');

  if (await db.referral.findUnique({ where: { inviteeId: donor.id }, select: { id: true } })) {
    throw new Refusal(409, 'Your account already joined through an invite. One is enough');
  }
  // Invites are for new people. Without this, two long-standing donors could
  // "invite" each other for points.
  if (!donor.user || addDays(donor.user.createdAt, INVITE_WINDOW_DAYS) <= new Date()) {
    throw new Refusal(422, `An invite code can be entered in the first ${INVITE_WINDOW_DAYS} days after creating an account`);
  }
  // And two new people cannot invite each other.
  if (await db.referral.findFirst({ where: { inviterId: donor.id, inviteeId: inviter.donorId }, select: { id: true } })) {
    throw new Refusal(422, 'This friend joined through your invite, so you cannot join through theirs');
  }

  try {
    return await db.referral.create({ data: { inviterId: inviter.donorId, inviteeId: donor.id } });
  } catch (error) {
    // Two requests at the same moment: the database let one through.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new Refusal(409, 'Your account already joined through an invite. One is enough');
    }
    throw error;
  }
}
