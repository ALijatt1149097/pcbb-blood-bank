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
