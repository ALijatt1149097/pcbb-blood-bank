// "Your blood reached a hospital": the update a donor gets when a bag from
// one of their donations is confirmed as received by a hospital.
//
// Nothing is stored for it. A bag that was sent out (ISSUED) with a request
// the hospital has confirmed (DELIVERED) *is* the update, so it appears the
// moment the hospital presses "received", and it can never claim something
// the records do not show.
//
// What the donor is told, and what not:
//
//   told       which of their donations, the day it arrived, the hospital
//              and its city (or the city only: see communityRules.ts)
//   not told   the patient, the ward, the reason, the request number, the
//              bag's test results, or anything about a bag that did not
//              reach a hospital
//
// That last point is deliberate. A bag can stay in stock, run out of date,
// be damaged, or be discarded after a test. If the donor were shown those
// stages, a missing "passed its tests" would tell them a test had reacted,
// through an app, with nobody there to explain it. So every donation shows
// the same quiet "nothing yet" until, and unless, it reaches a hospital.
import type { Prisma } from '@prisma/client';
import { IMPACT_NAMES_HOSPITAL } from './communityRules.js';
import { bankToday, dayString } from './dates.js';

type Db = Prisma.TransactionClient;

/** The bags of one donor that a hospital has confirmed receiving. */
const reached = (donorId: string): Prisma.BloodUnitWhereInput => ({
  donation: { donorId },
  status: 'ISSUED',
  request: { status: 'DELIVERED' },
});

const lastDelivery = {
  where: { kind: 'DELIVERED' },
  orderBy: { createdAt: 'desc' },
  take: 1,
  select: { createdAt: true },
} satisfies Prisma.BloodRequest$eventsArgs;

export interface ImpactUpdate {
  /** The day the blood was given, as 2026-11-30. */
  donatedOn: string;
  /** The day the hospital confirmed it arrived, on the blood bank's calendar. */
  reachedOn: string;
  /** Null when updates name the city only. */
  hospital: string | null;
  city: string;
  /** True when it arrived after the donor last read their updates. */
  isNew: boolean;
}

/** A donor's updates, newest first, with how many they have not read yet. */
export async function impactFor(db: Db, donorId: string, seenAt: Date | null) {
  const [donations, bags] = await Promise.all([
    db.donation.count({ where: { donorId } }),
    db.bloodUnit.findMany({
      where: reached(donorId),
      select: {
        issuedAt: true,
        donation: { select: { donatedAt: true } },
        request: { select: { hospital: { select: { name: true, city: true } }, events: lastDelivery } },
      },
    }),
  ]);
  const updates = bags
    .map((bag) => {
      // The moment the hospital confirmed. The time the bag left is the fallback.
      const at = bag.request!.events[0]?.createdAt ?? bag.issuedAt ?? new Date(0);
      const update: ImpactUpdate = {
        donatedOn: dayString(bag.donation.donatedAt)!,
        reachedOn: dayString(bankToday(at))!,
        hospital: IMPACT_NAMES_HOSPITAL ? bag.request!.hospital.name : null,
        city: bag.request!.hospital.city,
        isNew: !seenAt || at > seenAt,
      };
      return { at, update };
    })
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .map((entry) => entry.update);
  return { donations, reached: updates.length, unseen: updates.filter((update) => update.isNew).length, updates };
}

/** How many updates the donor has not read. One small query, for the menu. */
export async function unseenImpact(db: Db, donorId: string, seenAt: Date | null): Promise<number> {
  return db.bloodUnit.count({
    where: {
      ...reached(donorId),
      ...(seenAt ? { request: { status: 'DELIVERED', events: { some: { kind: 'DELIVERED', createdAt: { gt: seenAt } } } } } : {}),
    },
  });
}
