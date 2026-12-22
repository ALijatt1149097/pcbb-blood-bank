// The blood bank's rules about who may donate and how often, in one place.
// Guidance differs a little between countries and organisations. These
// values follow the World Health Organization's general advice (age 18 to
// 65) and the more careful figures published by Pakistan's blood transfusion
// authorities (12 weeks between whole blood donations, haemoglobin of at
// least 12.5 g/dL). Change them here if your course or hospital says otherwise.
export const DONOR_MIN_AGE = 18;
export const DONOR_MAX_AGE = 65;
export const MIN_DAYS_BETWEEN_DONATIONS = 84;
export const MIN_HEMOGLOBIN = 12.5;
export const DONATION_VOLUME_ML = { min: 350, max: 500, usual: 450 };

const DAY_MS = 24 * 3600 * 1000;

/** Age in years (with fractions) on a given day. dateOfBirth is YYYY-MM-DD. */
export function ageOn(dateOfBirth: string, on: Date = new Date()): number {
  return (on.getTime() - Date.parse(dateOfBirth)) / (365.25 * DAY_MS);
}

export const isDonorAge = (dateOfBirth: string, on: Date = new Date()): boolean => {
  const age = ageOn(dateOfBirth, on);
  return age >= DONOR_MIN_AGE && age <= DONOR_MAX_AGE;
};

/** The first day a person may donate again, or null if they have never donated. */
export function nextEligibleDate(lastDonationAt: Date | null): Date | null {
  return lastDonationAt ? new Date(lastDonationAt.getTime() + MIN_DAYS_BETWEEN_DONATIONS * DAY_MS) : null;
}

/** Says in words whether the person may donate on the given day. */
export function eligibility(dateOfBirth: string, lastDonationAt: Date | null, on: Date = new Date()): { eligible: boolean; reason: string } {
  const age = ageOn(dateOfBirth, on);
  if (age < DONOR_MIN_AGE) return { eligible: false, reason: `Donors must be at least ${DONOR_MIN_AGE} years old` };
  if (age > DONOR_MAX_AGE) return { eligible: false, reason: `Donors must be ${DONOR_MAX_AGE} or younger` };
  const next = nextEligibleDate(lastDonationAt);
  if (next && next.getTime() > on.getTime()) {
    return { eligible: false, reason: `Too soon after the last donation. Eligible again on ${next.toISOString().slice(0, 10)}` };
  }
  return { eligible: true, reason: 'Eligible to donate' };
}

// ------------------------------------------------------------------- Stock
//
// A bag of whole blood collected with the usual CPDA-1 anticoagulant keeps
// for 35 days in a blood fridge at 2 to 6 °C. After that it must not be used.
export const SHELF_LIFE_DAYS = 35;
/** Bags with this many days left, or fewer, are flagged "use first". */
export const EXPIRY_WARNING_DAYS = 7;
/** A blood group with fewer usable bags than this is flagged as running low. */
export const LOW_STOCK_UNITS = 5;

// The five infections every donation in Pakistan is screened for before the
// blood may be used: HIV, hepatitis B, hepatitis C, syphilis and malaria.
export const SCREENING_TESTS = ['HIV', 'HBV', 'HCV', 'SYPHILIS', 'MALARIA'] as const;
export type ScreeningTest = (typeof SCREENING_TESTS)[number];

// -------------------------------------------------------- Hospital requests
export const MAX_UNITS_PER_REQUEST = 10;
/** How far ahead a hospital may ask for blood. */
export const MAX_DAYS_AHEAD = 30;
export const REQUEST_REASONS = ['SURGERY', 'TRAUMA', 'CHILDBIRTH', 'THALASSAEMIA', 'ANAEMIA', 'CANCER', 'OTHER'] as const;

// ----------------------------------------------------------- Public appeals
//
// An appeal asks the public for donors. These limits keep the public board
// honest and hard to misuse. Each one has a reason next to it.
export const MAX_UNITS_PER_APPEAL = 10;
/** How far ahead blood can be asked for on the public board. */
export const APPEAL_MAX_DAYS_AHEAD = 14;
/** An appeal leaves the board this many days after its needed-by date, by itself. */
export const APPEAL_DAYS_SHOWN_AFTER = 2;
/** One person cannot fill the board: this many open appeals per account. */
export const MAX_OPEN_APPEALS_PER_PERSON = 2;
/** A hospital has many patients, so it gets more room. */
export const MAX_OPEN_APPEALS_PER_HOSPITAL = 20;
/**
 * An offer shows the donor a phone number. Capping how many offers a donor
 * may have open at once stops anyone from "offering" on every appeal just
 * to collect the numbers.
 */
export const MAX_OPEN_OFFERS_PER_DONOR = 3;
/**
 * And the other way round: an appeal takes this many offers per bag it
 * still needs, then stops. The person who posted it has enough donors to
 * phone, and no more donors' numbers are shared than are of use.
 */
export const OFFERS_PER_BAG = 3;
/**
 * A donation given for an appeal can be confirmed by the two people
 * involved for this many days afterwards. After that it is too long ago
 * for either to be sure of the day, and the blood bank's staff decide.
 */
export const APPEAL_DONATION_MAX_DAYS_BACK = 14;
/**
 * Direct requests: the person who posted an appeal may ask this many
 * matching donors per bag, in total. Enough to find someone, too few to
 * work through the whole list of donors.
 */
export const DIRECT_REQUESTS_PER_BAG = 5;
/** A donor with this many unanswered direct requests is not shown to anyone else until they answer. */
export const MAX_WAITING_REQUESTS_PER_DONOR = 3;
export const REPORT_REASONS = ['FAKE', 'ASKS_FOR_MONEY', 'WRONG_DETAILS', 'ALREADY_SOLVED', 'OTHER'] as const;
