import { describe, expect, it } from 'vitest';
import { addDays, asWeeks, daysBetween, DEFAULT_RULES, quickCheck } from './eligibility';

const today = '2026-12-22';

describe('quick donation check', () => {
  it('accepts an adult who has never donated', () => {
    expect(quickCheck({ age: 30, today })).toEqual({ outcome: 'eligible' });
  });

  it('applies the age limits at their edges', () => {
    expect(quickCheck({ age: 17, today }).outcome).toBe('too-young');
    expect(quickCheck({ age: 18, today }).outcome).toBe('eligible');
    expect(quickCheck({ age: 64, today }).outcome).toBe('eligible');
    // The server refuses anyone past their 65th birthday.
    expect(quickCheck({ age: 65, today }).outcome).toBe('too-old');
  });

  it('asks people to wait 84 days after a donation, and says until when', () => {
    const lastDonation = addDays(today, -61);
    expect(quickCheck({ age: 30, lastDonation, today })).toEqual({
      outcome: 'too-soon',
      nextDate: addDays(today, 23),
      daysLeft: 23,
    });
  });

  it('accepts a donation on the first allowed day, not the day before', () => {
    expect(quickCheck({ age: 30, lastDonation: addDays(today, -83), today }).outcome).toBe('too-soon');
    expect(quickCheck({ age: 30, lastDonation: addDays(today, -84), today }).outcome).toBe('eligible');
  });

  it('checks age before timing', () => {
    expect(quickCheck({ age: 70, lastDonation: addDays(today, -1), today }).outcome).toBe('too-old');
  });

  it('follows the rules it is given, so a change on the server reaches the page', () => {
    const rules = { ...DEFAULT_RULES, minAge: 17, daysBetweenDonations: 56 };
    expect(quickCheck({ age: 17, today }, rules).outcome).toBe('eligible');
    expect(quickCheck({ age: 30, lastDonation: addDays(today, -60), today }, rules).outcome).toBe('eligible');
  });
});

describe('date helpers', () => {
  it('moves dates across month and year ends', () => {
    expect(addDays('2026-12-22', 23)).toBe('2027-01-14');
    expect(addDays('2028-02-28', 2)).toBe('2028-03-01'); // 2028 is a leap year
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  });

  it('counts whole days between two dates', () => {
    expect(daysBetween('2026-12-22', '2027-01-14')).toBe(23);
    expect(daysBetween('2026-12-22', '2026-12-22')).toBe(0);
  });

  it('says a number of days in weeks when it is whole weeks', () => {
    expect(asWeeks(84)).toBe('12 weeks');
    expect(asWeeks(90)).toBe('90 days');
  });
});
