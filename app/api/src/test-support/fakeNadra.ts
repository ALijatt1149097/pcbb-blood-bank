// A stand-in for the ID service, used by the tests. It behaves like
// services/fake-nadra but lives in memory, so tests need no second program.
import type { Citizen, VerifyResult } from '../lib/nadra.js';

const person = (cnic: string, fullName: string, extra: Partial<Citizen> = {}): Citizen => ({
  cnic,
  fullName,
  fatherName: 'Test Father',
  gender: 'M',
  dateOfBirth: '1990-05-05',
  cnicIssueDate: '2020-01-15',
  cnicExpiryDate: '2030-01-15',
  status: 'ACTIVE',
  city: 'Lahore',
  address: 'House 1, Street 1, Model Town, Lahore',
  ...extra,
});

export const people = {
  adult: person('35202-1111111-1', 'Test Adult'),
  child: person('35202-2222222-2', 'Test Child', {
    gender: 'F',
    dateOfBirth: `${new Date().getFullYear() - 10}-01-01`,
    address: 'House 2, Street 1, Lahore',
  }),
  sana: person('35202-3333333-3', 'Sana Tester', { gender: 'F', dateOfBirth: '1985-03-10', cnicIssueDate: '2019-06-20' }),
  blocked: person('35202-4444444-4', 'Blocked Person', { status: 'BLOCKED' }),
  bilal: person('35202-5555555-5', 'Bilal Tester', { dateOfBirth: '1992-11-30', cnicIssueDate: '2021-02-03' }),
  hira: person('35202-6666666-6', 'Hira Tester', { gender: 'F', dateOfBirth: '1995-07-07', cnicIssueDate: '2022-08-09' }),
  usman: person('35202-7777777-7', 'Usman Tester', { dateOfBirth: '1988-01-20', cnicIssueDate: '2018-12-12' }),
  elder: person('35202-8888888-8', 'Elder Tester', { dateOfBirth: '1950-04-04', cnicIssueDate: '2017-03-03' }),
  racer: person('35202-9090909-1', 'Racer Tester', { dateOfBirth: '1993-09-09', cnicIssueDate: '2023-01-01' }),
  target: person('35202-1212121-3', 'Target Tester', { dateOfBirth: '1991-02-02', cnicIssueDate: '2020-10-10' }),
} satisfies Record<string, Citizen>;

const byCnic = new Map<string, Citizen>(Object.values(people).map((c) => [c.cnic, c]));

/** Replaces the two functions that call the ID service. Everything else stays real. */
export function withFakeNadra<T extends object>(real: T) {
  return {
    ...real,
    lookupCitizen: async (cnic: string): Promise<Citizen | null> => byCnic.get(cnic) ?? null,
    verifyCitizen: async (cnic: string, dateOfBirth: string, cnicIssueDate: string): Promise<VerifyResult> => {
      const citizen = byCnic.get(cnic);
      if (!citizen) return { verified: false, reason: 'NO_RECORD' };
      if (citizen.dateOfBirth !== dateOfBirth || citizen.cnicIssueDate !== cnicIssueDate) {
        return { verified: false, reason: 'MISMATCH' };
      }
      if (citizen.status !== 'ACTIVE') return { verified: false, reason: 'NOT_ACTIVE' };
      return { verified: true, citizen };
    },
  };
}

/** The three card details a person types to prove who they are. */
export const card = (c: Citizen) => ({ cnic: c.cnic, dateOfBirth: c.dateOfBirth, cnicIssueDate: c.cnicIssueDate! });
