// Finding donors for a patient: the one piece of matching that emergency
// alerts, the family circle and thalassaemia care plans all share.
//
// A donor matches when four things are true:
//   1. Blood group. Their red cells are safe for the patient (compatibility.ts).
//   2. Place. They live in the patient's city or one close to it (cities.ts).
//   3. Health rules. They are of donor age and, when the blood is wanted on
//      a given day, their last donation is at least 12 weeks before it. A
//      donor whose blood once failed a screening test is never asked.
//   4. Consent. They have not switched alerts off, or (for a care plan) they
//      have joined the regular donor programme.
//
// The best matches come first: the patient's own group before other safe
// groups (O negative last, it is needed by those who can take nothing
// else), then the nearest city, then proven donors.
import type { Prisma } from '@prisma/client';
import { nearbyCities, type NearbyCity } from './cities.js';
import { supplyOrder, type BloodGroup } from './compatibility.js';
import { addDays, bankToday } from './dates.js';
import { NEARBY_KM } from './matchRules.js';
import { decrypt } from './pii.js';
import { isDonorAge, MIN_DAYS_BETWEEN_DONATIONS, nextEligibleDate } from './rules.js';

type Db = Prisma.TransactionClient;

export interface DonorQuery {
  patientGroup: BloodGroup;
  city: string;
  /**
   * ALERTS: everyone except donors who switched emergency alerts off.
   * REGULAR: only donors who joined the regular donor programme.
   */
  consent: 'ALERTS' | 'REGULAR';
  /** When set, only donors who may give blood on this day. */
  ableToGiveOn?: Date;
  /** Only donors with a sign-in of their own. */
  withAccountOnly?: boolean;
  excludeDonorIds?: string[];
}

export interface MatchedDonor {
  id: string;
  fullName: string;
  bloodGroup: BloodGroup;
  /** True when the donor has the patient's own group. */
  sameGroup: boolean;
  city: string;
  /** Distance from the patient's city. 0 in the same city. */
  km: number;
  lastDonationAt: Date | null;
  /** The first day the donor may give again. Null for someone who has never given. */
  nextEligibleOn: Date | null;
  donations: number;
  hasAccount: boolean;
}

/** The date of birth, or null when the stored value cannot be read. Such a record is passed over, never guessed at. */
function dateOfBirthOf(row: { dateOfBirthEnc: string }): string | null {
  try {
    return decrypt(row.dateOfBirthEnc, 'donor.dateOfBirth');
  } catch {
    return null;
  }
}

/** The cities that count as near `city`, for showing next to a result. */
export const citiesNear = (city: string): NearbyCity[] => nearbyCities(city, NEARBY_KM);

/** Every donor who matches, best first. The caller decides how many to use. */
export async function findDonors(db: Db, query: DonorQuery): Promise<MatchedDonor[]> {
  const groups = supplyOrder(query.patientGroup);
  const cities = citiesNear(query.city);
  const today = bankToday();
  const day = query.ableToGiveOn ?? today;

  const rows = await db.donor.findMany({
    where: {
      bloodGroup: { in: groups },
      city: { in: cities.map((entry) => entry.city) },
      ...(query.excludeDonorIds?.length ? { id: { notIn: query.excludeDonorIds } } : {}),
      ...(query.withAccountOnly ? { userId: { not: null } } : {}),
      ...(query.ableToGiveOn
        ? { OR: [{ lastDonationAt: null }, { lastDonationAt: { lte: addDays(day, -MIN_DAYS_BETWEEN_DONATIONS) } }] }
        : {}),
      // No row of preferences means the defaults: alerts on, programme off.
      ...(query.consent === 'ALERTS' ? { NOT: { preference: { emergencyAlerts: false } } } : { preference: { regularDonor: true } }),
      // Deferred for good: a bag of theirs was removed because a test reacted.
      donations: { none: { unit: { discardReason: 'FAILED_SCREENING' } } },
    },
    select: {
      id: true, fullName: true, bloodGroup: true, city: true, lastDonationAt: true, userId: true, dateOfBirthEnc: true,
      _count: { select: { donations: true } },
    },
  });

  const kmOf = new Map(cities.map((entry) => [entry.city, entry.km]));
  const matched: MatchedDonor[] = [];
  for (const row of rows) {
    const dateOfBirth = dateOfBirthOf(row);
    if (!dateOfBirth || !isDonorAge(dateOfBirth, day)) continue;
    const bloodGroup = row.bloodGroup as BloodGroup;
    matched.push({
      id: row.id,
      fullName: row.fullName,
      bloodGroup,
      sameGroup: bloodGroup === query.patientGroup,
      city: row.city,
      km: kmOf.get(row.city) ?? 0,
      lastDonationAt: row.lastDonationAt,
      nextEligibleOn: nextEligibleDate(row.lastDonationAt),
      donations: row._count.donations,
      hasAccount: row.userId !== null,
    });
  }

  const rank = (donor: MatchedDonor) => groups.indexOf(donor.bloodGroup);
  const rested = (donor: MatchedDonor) => donor.lastDonationAt?.getTime() ?? 0;
  return matched.sort(
    (x, y) =>
      rank(x) - rank(y) ||
      x.km - y.km ||
      // Someone who has given before knows the way and is more likely to come.
      Number(y.donations > 0) - Number(x.donations > 0) ||
      // Then whoever has rested longest since their last donation.
      rested(x) - rested(y) ||
      x.id.localeCompare(y.id),
  );
}

/** How many of the matched donors have each blood group, in the order the groups would be used. */
export function countByGroup(donors: { bloodGroup: string }[], patientGroup: BloodGroup): { bloodGroup: string; donors: number }[] {
  return supplyOrder(patientGroup)
    .map((bloodGroup) => ({ bloodGroup, donors: donors.filter((donor) => donor.bloodGroup === bloodGroup).length }))
    .filter((entry) => entry.donors > 0);
}
