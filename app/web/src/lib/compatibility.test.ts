import { describe, expect, it } from 'vitest';
import { BLOOD_GROUPS } from '../api';
import { canGiveTo, donorsFor, groupFact, groupName, recipientsOf } from './compatibility';

describe('red cell compatibility', () => {
  it('lets O- give to every group (universal donor)', () => {
    expect(recipientsOf('O-')).toEqual([...BLOOD_GROUPS]);
  });

  it('lets AB+ receive from every group (universal recipient)', () => {
    expect(donorsFor('AB+')).toEqual([...BLOOD_GROUPS]);
  });

  it('matches the standard chart, group by group', () => {
    // Donor on the left, everyone who can receive their red cells on the right.
    const chart: Record<string, string[]> = {
      'O-': ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'],
      'O+': ['A+', 'B+', 'AB+', 'O+'],
      'A-': ['A+', 'A-', 'AB+', 'AB-'],
      'A+': ['A+', 'AB+'],
      'B-': ['B+', 'B-', 'AB+', 'AB-'],
      'B+': ['B+', 'AB+'],
      'AB-': ['AB+', 'AB-'],
      'AB+': ['AB+'],
    };
    for (const group of BLOOD_GROUPS) {
      expect(recipientsOf(group), `${group} gives to`).toEqual(chart[group]);
    }
  });

  it('never lets Rh positive blood go to an Rh negative person', () => {
    for (const donor of BLOOD_GROUPS.filter((g) => g.endsWith('+'))) {
      for (const recipient of BLOOD_GROUPS.filter((g) => g.endsWith('-'))) {
        expect(canGiveTo(donor, recipient), `${donor} to ${recipient}`).toBe(false);
      }
    }
  });

  it('always lets a group give to itself', () => {
    for (const group of BLOOD_GROUPS) expect(canGiveTo(group, group)).toBe(true);
  });

  it('agrees with itself in both directions', () => {
    for (const a of BLOOD_GROUPS) {
      for (const b of BLOOD_GROUPS) {
        expect(donorsFor(b).includes(a)).toBe(recipientsOf(a).includes(b));
      }
    }
  });

  it('names groups in words and sums them up', () => {
    expect(groupName('AB-')).toBe('AB negative');
    expect(groupName('O+')).toBe('O positive');
    expect(groupFact('O-')).toMatch(/universal donor/);
    expect(groupFact('AB+')).toMatch(/universal recipient/);
    expect(groupFact('A+')).toBe('A+ can give to 2 of the 8 groups and receive from 4.');
  });
});
