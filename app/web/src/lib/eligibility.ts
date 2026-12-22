// The quick "can I donate?" check on the home page.
//
// It runs in the visitor's browser: what they type is never sent anywhere.
// It covers the two things a person can know at home (age, and time since
// the last donation). The blood bank still checks haemoglobin and health on
// the day, and the server applies the full rules when a donation is recorded
// (app/api/src/lib/rules.ts).
import { t } from './i18n';

export interface DonationRules {
  minAge: number;
  maxAge: number;
  daysBetweenDonations: number;
  minHemoglobin: number;
  usualVolumeMl: number;
}

/**
 * Shown until the server has answered, or if it cannot be reached. The home
 * page asks the server for the real rules (GET /api/public/summary), so a
 * change in rules.ts reaches visitors without touching this file.
 */
export const DEFAULT_RULES: DonationRules = {
  minAge: 18,
  maxAge: 65,
  daysBetweenDonations: 84,
  minHemoglobin: 12.5,
  usualVolumeMl: 450,
};

export type QuickCheck =
  | { outcome: 'eligible' }
  | { outcome: 'too-young' }
  | { outcome: 'too-old' }
  | { outcome: 'too-soon'; nextDate: string; daysLeft: number };

const DAY_MS = 24 * 3600 * 1000;
const toTime = (date: string): number => Date.parse(`${date}T00:00:00Z`);

/** Moves a YYYY-MM-DD date by a number of days. */
export function addDays(date: string, days: number): string {
  return new Date(toTime(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from one YYYY-MM-DD date to another. */
export const daysBetween = (from: string, to: string): number => Math.round((toTime(to) - toTime(from)) / DAY_MS);

/**
 * Says whether a person may donate, going by age and timing alone.
 *
 * `age` is in whole years. The server compares a person's exact age with
 * maxAge, so someone who has had their 65th birthday is past the limit: in
 * whole years the range is minAge up to maxAge - 1.
 */
export function quickCheck(
  input: { age: number; lastDonation?: string | null; today: string },
  rules: DonationRules = DEFAULT_RULES,
): QuickCheck {
  if (input.age < rules.minAge) return { outcome: 'too-young' };
  if (input.age >= rules.maxAge) return { outcome: 'too-old' };
  if (input.lastDonation) {
    const nextDate = addDays(input.lastDonation, rules.daysBetweenDonations);
    const daysLeft = daysBetween(input.today, nextDate);
    if (daysLeft > 0) return { outcome: 'too-soon', nextDate, daysLeft };
  }
  return { outcome: 'eligible' };
}

/** 84 becomes "12 weeks"; a number that is not whole weeks stays in days. */
export const asWeeks = (days: number): string => (days % 7 === 0 ? t('{n} weeks', { n: days / 7 }) : t('{n} days', { n: days }));
