// A donation given for a public appeal or a direct request.
//
// A donor who answers an appeal gives blood at the patient's hospital, not
// at a PCBB centre. Nobody from the blood bank is in the room. So who says
// that it happened?
//
//   Both people who were there, each from their own account:
//     the person who posted the appeal   "this donor gave blood"
//     the donor                          "yes, I gave blood"
//   Either may say it first. Only when both have said it does the donation
//   go on the donor's record.
//
// Why both. One side alone could be wrong, or lying:
//   - If the word of the person who posted the appeal were enough, a
//     stranger could write on a donor's medical record, and lock them out
//     of donating for twelve weeks, without the donor knowing.
//   - If the donor's word were enough, a donor could award themselves
//     points and a thank-you gift for a donation that never happened.
//   Two accounts, each tied to one checked identity, must agree. And a
//   donation is recorded at most once every twelve weeks per donor, the
//   same rule as at the blood bank's own counter, so even two people who
//   agree to cheat gain one fruit basket every twelve weeks and no more.
//
// What the record is. The same Donation row as any other, so the twelve
// weeks, the points, the gift and the "rides without a donation" rule all
// count it without knowing where it came from. It has no bag: the blood
// went to the patient at the hospital and never entered PCBB's stock.
import type { Appeal, AppealOffer, Donor, Prisma } from '@prisma/client';
import { appealNumberOf } from './appeals.js';
import { addDays, bankToday, dayString } from './dates.js';
import { dateOfBirthOf } from './donorRecord.js';
import { issueGift } from './gifts.js';
import { APPEAL_DONATION_MAX_DAYS_BACK, DONATION_VOLUME_ML, eligibility } from './rules.js';

type Db = Prisma.TransactionClient;

const ASK_THE_BANK = 'Please speak to the blood bank, who can put it right';

/**
 * Says what is wrong with a day given as "the day the blood was given",
 * or null. It cannot be in the future, before the donor offered, or so long
 * ago that nobody could check it any more.
 */
export function gaveDayProblem(day: Date, offer: Pick<AppealOffer, 'createdAt'>, today: Date = bankToday()): string | null {
  if (day > today) return 'The day the blood was given cannot be in the future';
  if (day < bankToday(offer.createdAt)) return 'The day the blood was given cannot be before the donor offered';
  if (day < addDays(today, -APPEAL_DONATION_MAX_DAYS_BACK)) {
    return `A donation can be confirmed here up to ${APPEAL_DONATION_MAX_DAYS_BACK} days afterwards. ${ASK_THE_BANK}`;
  }
  return null;
}

/**
 * Says why a donation on `day` cannot go on this donor's record, or null
 * when it can. These are the rules of the blood bank's own counter.
 * The answer is about the donor's own record, so show it to the donor only.
 */
export function recordProblem(donor: Donor, day: Date): string | null {
  if (donor.lastDonationAt && day <= donor.lastDonationAt) {
    return `A donation on ${dayString(donor.lastDonationAt)} is already on your record, so this one cannot be added after it. ${ASK_THE_BANK}`;
  }
  const check = eligibility(dateOfBirthOf(donor), donor.lastDonationAt, day);
  return check.eligible ? null : `${check.reason}. This donation was not put on your record. ${ASK_THE_BANK}`;
}

type OfferToRecord = AppealOffer & { appeal: Appeal; donor: Donor; donation: { id: string } | null };

/**
 * Puts the donation on the donor's record, if both sides have said it
 * happened and the rules allow it. Returns what it made, or null when there
 * was nothing to do. Call it inside the transaction that saved the second
 * "yes", so the two can never disagree.
 *
 * If the blood bank's staff already recorded a donation for this donor on
 * that same day, that record is the one: it is linked to the offer and no
 * second one is made.
 */
export async function recordIfAgreed(db: Db, offerId: string, today: Date = bankToday()) {
  const offer: OfferToRecord | null = await db.appealOffer.findUnique({
    where: { id: offerId },
    include: { appeal: true, donor: true, donation: { select: { id: true } } },
  });
  if (!offer || offer.donation) return null;
  if (offer.status !== 'DONATED' || !offer.ownerSaidAt || !offer.donorSaidAt || !offer.donatedOn) return null;
  const day = offer.donatedOn;

  const sameDay = await db.donation.findFirst({ where: { donorId: offer.donorId, donatedAt: day, appealOfferId: null }, select: { id: true } });
  if (sameDay) {
    await db.donation.update({ where: { id: sameDay.id }, data: { appealOfferId: offer.id } });
    return { donationId: sameDay.id, gift: null, linked: true };
  }
  if (recordProblem(offer.donor, day)) return null;

  const donation = await db.donation.create({
    data: {
      donorId: offer.donorId,
      donatedAt: day,
      // Nobody from PCBB measured it. A standard bag is assumed, and the note says so.
      volumeMl: DONATION_VOLUME_ML.usual,
      location: `${offer.appeal.hospitalName}, ${offer.appeal.city}`,
      notes: `Given at the hospital for appeal ${appealNumberOf(offer.appeal)}. Confirmed by the donor and by the person who posted the appeal. Not measured by PCBB: a standard bag is assumed.`,
      appealOfferId: offer.id,
    },
  });
  await db.donor.update({ where: { id: offer.donorId }, data: { lastDonationAt: day } });
  const gift = await issueGift(db, donation, today);
  return { donationId: donation.id, gift: gift?.voucher ?? null, linked: false };
}

type OfferRow = AppealOffer & { donor: Donor; donation: { id: string; gift: { id: string } | null } | null };

/** Where a "gave blood" stands, in one word. */
export type GaveState = 'NONE' | 'WAITING_FOR_DONOR' | 'WAITING_FOR_OWNER' | 'DONOR_SAYS_NO' | 'RECORDED' | 'NOT_RECORDED';

export function gaveStateOf(offer: Pick<AppealOffer, 'status' | 'ownerSaidAt' | 'donorSaidAt' | 'donorDeniedAt'> & { donation: object | null }): GaveState {
  if (offer.donation) return 'RECORDED';
  if (offer.status === 'DONATED') {
    if (offer.donorDeniedAt) return 'DONOR_SAYS_NO';
    // Marked before donations from appeals were recorded at all: nothing is waiting.
    if (!offer.ownerSaidAt) return 'NONE';
    return offer.donorSaidAt ? 'NOT_RECORDED' : 'WAITING_FOR_DONOR';
  }
  return offer.status === 'OFFERED' && offer.donorSaidAt ? 'WAITING_FOR_OWNER' : 'NONE';
}

/** The donor's own view of it: what was said, whether it is on their record, and why not if it is not. */
export function gaveForDonor(offer: OfferRow) {
  const state = gaveStateOf(offer);
  return {
    state,
    on: dayString(offer.donatedOn),
    gift: Boolean(offer.donation?.gift),
    // The reason comes from the donor's own record, so it is sent to the donor and to nobody else.
    problem: state === 'NOT_RECORDED' && offer.donatedOn ? recordProblem(offer.donor, offer.donatedOn) : null,
  };
}

/** The database condition for "the donor's answer is awaited": said by the owner, not yet answered. */
export const awaitingDonor = { status: 'DONATED', ownerSaidAt: { not: null }, donorSaidAt: null, donorDeniedAt: null, donation: null } satisfies Prisma.AppealOfferWhereInput;
/** And the other way round: the donor says they gave, the owner has not answered. */
export const awaitingOwner = { status: 'OFFERED', donorSaidAt: { not: null } } satisfies Prisma.AppealOfferWhereInput;
