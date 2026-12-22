// The blood bank's calendar.
//
// The server's clock runs on UTC. The blood bank works in Pakistan, which is
// five hours ahead all year round. "Has this bag expired?" must follow the
// date on the wall of the blood bank, not the date in London, or a bag would
// stay usable for five hours after its last day ended.
//
// Dates without a time (a donation date, an expiry date) come out of the
// database as midnight UTC of that day. Everything here uses the same form,
// so two dates can simply be compared.
export const BANK_UTC_OFFSET_HOURS = 5;

const DAY_MS = 24 * 3600 * 1000;

/** Today's date at the blood bank. */
export function bankToday(now: Date = new Date()): Date {
  const local = new Date(now.getTime() + BANK_UTC_OFFSET_HOURS * 3600 * 1000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
}

export const addDays = (date: Date, days: number): Date => new Date(date.getTime() + days * DAY_MS);

/** Whole days from one date to another. Negative when `to` is the earlier one. */
export const daysBetween = (from: Date, to: Date): number => Math.round((to.getTime() - from.getTime()) / DAY_MS);

/** 2026-12-22, or null for no date. */
export const dayString = (date: Date | null): string | null => (date ? date.toISOString().slice(0, 10) : null);

/** Turns 2026-12-22 into the date form used above. */
export const parseDay = (value: string): Date => new Date(`${value}T00:00:00Z`);
