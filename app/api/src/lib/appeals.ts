// Public appeals for blood donors: what the routes share.
//
// The most important thing in this file is publicAppeal(). It is the ONE
// place that decides what a stranger on the internet may read about an
// appeal, and it works as an allow-list: a field reaches the public only if
// it is written out there by name. A new column in the database is private
// until someone adds it to that function on purpose.
import type { Appeal, AppealOffer, Donor, Prisma } from '@prisma/client';
import { canGiveTo, isBloodGroup } from './compatibility.js';
import { addDays, bankToday, dayString } from './dates.js';
import { dateOfBirthOf } from './donorRecord.js';
import { decrypt, encrypt, fingerprint } from './pii.js';
import { APPEAL_DAYS_SHOWN_AFTER, eligibility, OFFERS_PER_BAG } from './rules.js';

/** For example APL-2026-000012. */
export const appealNumberOf = (appeal: { serial: number; createdAt: Date }): string =>
  `APL-${appeal.createdAt.getUTCFullYear()}-${String(appeal.serial).padStart(6, '0')}`;

// ------------------------------------------------------- Open, or ended?
//
// An appeal leaves the board by itself a couple of days after the date the
// blood was needed by. Like a blood bag's expiry, that is worked out from
// the date whenever someone looks, so no nightly clean-up job is needed and
// nothing stale is shown if such a job ever failed.

/** The last day an open appeal is still shown. */
export const lastDayShown = (appeal: { neededBy: Date }): Date => addDays(appeal.neededBy, APPEAL_DAYS_SHOWN_AFTER);

/** The database condition for "on the public board right now". */
export const liveAppeals = (today: Date = bankToday()): Prisma.AppealWhereInput => ({
  status: 'OPEN',
  neededBy: { gte: addDays(today, -APPEAL_DAYS_SHOWN_AFTER) },
});

export type AppealState = 'OPEN' | 'EXPIRED' | 'FULFILLED' | 'CLOSED' | 'REMOVED';

export function stateOf(appeal: Pick<Appeal, 'status' | 'neededBy'>, today: Date = bankToday()): AppealState {
  if (appeal.status !== 'OPEN') return appeal.status;
  return lastDayShown(appeal) < today ? 'EXPIRED' : 'OPEN';
}

// --------------------------------------------------------- Counting offers

type OfferCount = Pick<AppealOffer, 'status'>;
export type AppealRow = Appeal & { offers: OfferCount[]; check?: { createdAt: Date } | null };

/** Every query that feeds publicAppeal() loads this much and no more. */
export const appealInclude = { offers: { select: { status: true } }, check: { select: { createdAt: true } } } satisfies Prisma.AppealInclude;

export function progressOf(appeal: AppealRow, today: Date = bankToday()) {
  const donated = appeal.offers.filter((offer) => offer.status === 'DONATED').length;
  const offered = appeal.offers.filter((offer) => offer.status === 'OFFERED').length;
  const stillNeeded = Math.max(0, appeal.unitsNeeded - donated);
  return {
    donated,
    offered,
    stillNeeded,
    // Enough donors to phone already? Then no more numbers are shared.
    takingOffers: stateOf(appeal, today) === 'OPEN' && offered < stillNeeded * OFFERS_PER_BAG,
  };
}

// ------------------------------------------------ What the public may read

/**
 * An appeal as anyone may see it. Read the list of fields: no name, no
 * phone number, no account, nothing typed freely by a person except the
 * hospital's name (which the form checks for phone numbers).
 */
export function publicAppeal(row: AppealRow, today: Date = bankToday()) {
  const progress = progressOf(row, today);
  return {
    id: row.id,
    number: appealNumberOf(row),
    bloodGroup: row.bloodGroup,
    unitsNeeded: row.unitsNeeded,
    unitsDonated: progress.donated,
    unitsStillNeeded: progress.stillNeeded,
    urgency: row.urgency,
    reason: row.reason,
    neededBy: dayString(row.neededBy)!,
    hospitalName: row.hospitalName,
    city: row.city,
    // "Posted by the hospital" or "Posted by a verified person". Never who.
    postedBy: row.hospitalId ? ('HOSPITAL' as const) : ('PERSON' as const),
    // True when the blood bank's staff confirmed the appeal with the hospital. Never who checked.
    checkedByBank: Boolean(row.check),
    donorsOffered: progress.offered,
    takingOffers: progress.takingOffers,
    state: stateOf(row, today),
    postedAt: row.createdAt,
  };
}

// ------------------------------------------------------ The private part

const LABEL = { name: 'appeal.contactName', phone: 'appeal.contactPhone', note: 'appeal.contactNote' };

/** The encrypted columns for who a donor should phone. */
export function sealContact(contact: { name: string; phone: string; note?: string | null }) {
  return {
    contactNameEnc: encrypt(contact.name, LABEL.name),
    contactPhoneEnc: encrypt(contact.phone, LABEL.phone),
    contactNoteEnc: contact.note ? encrypt(contact.note, LABEL.note) : null,
  };
}

/** Who to phone. Call it only for someone who is allowed to know. */
export function openContact(row: Pick<Appeal, 'contactNameEnc' | 'contactPhoneEnc' | 'contactNoteEnc'>) {
  return {
    name: decrypt(row.contactNameEnc, LABEL.name),
    phone: decrypt(row.contactPhoneEnc, LABEL.phone),
    note: row.contactNoteEnc ? decrypt(row.contactNoteEnc, LABEL.note) : null,
  };
}

// ----------------------------------------------------- May this donor offer?

/**
 * Says why this donor cannot offer to give blood for this appeal, or null
 * when they can. The same answer drives the button on the screen and the
 * check the server makes when the button is pressed.
 */
export function offerProblem(
  appeal: AppealRow,
  donor: Donor,
  existing: Pick<AppealOffer, 'status'> | undefined,
  today: Date = bankToday(),
): string | null {
  if (stateOf(appeal, today) !== 'OPEN') return 'This appeal has ended';
  // A direct request that was declined, or an offer taken back, can be followed by a fresh offer.
  if (existing?.status === 'OFFERED') return 'You have already offered to donate for this appeal';
  if (existing?.status === 'DONATED') return 'You have already given blood for this appeal. Thank you';
  if (existing?.status === 'NOT_NEEDED') return 'The person who posted this appeal has enough donors. Thank you for offering';
  // A donor who was asked directly is expected, so the "enough donors" limit does not turn them away.
  if (existing?.status !== 'INVITED' && !progressOf(appeal, today).takingOffers) {
    return 'Enough donors have offered for now. Look at another appeal, or check back later';
  }
  if (donor.bloodGroup && isBloodGroup(donor.bloodGroup) && isBloodGroup(appeal.bloodGroup) && !canGiveTo(donor.bloodGroup, appeal.bloodGroup)) {
    return `Your blood group (${donor.bloodGroup}) cannot be given to a patient who is ${appeal.bloodGroup}`;
  }
  const allowed = eligibility(dateOfBirthOf(donor), donor.lastDonationAt);
  return allowed.eligible ? null : allowed.reason;
}

// --------------------------------------------------------- Direct requests

/**
 * The handle the person who posted an appeal gets for a donor they may ask
 * directly. It is not the donor's id: it is a keyed fingerprint that only
 * means something together with this one appeal. So the list of matching
 * donors gives away nothing that could be used anywhere else, or to
 * recognise the same donor under another appeal.
 */
export const donorHandle = (appealId: string, donorId: string): string => fingerprint(`${appealId}:${donorId}`, 'appeal-direct-request').slice(0, 24);

/** How much a donor has given before, in three steps. An exact count would help to recognise someone. */
export const experienceOf = (donations: number): 'NEW' | 'SOME' | 'REGULAR' => (donations === 0 ? 'NEW' : donations < 3 ? 'SOME' : 'REGULAR');
