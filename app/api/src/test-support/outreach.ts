// Shared set-up for the blood drive, map and forecast tests: a donor who can
// sign in, and a quick way to put a drive in any state.
import bcrypt from 'bcryptjs';
import type { DriveStatus } from '@prisma/client';
import { addDays, bankToday } from '../lib/dates.js';
import { encrypt } from '../lib/pii.js';
import { prisma } from '../lib/prisma.js';
import { PASSWORD } from './supply.js';

let counter = 0;

/**
 * A donor with a login, as if the person had created the account themselves.
 * `lastGaveDaysAgo` is how long ago they last gave blood (never, when left out).
 */
export async function makeDonorAccount({ group = 'O+' as string | null, dateOfBirth = '1990-05-05', lastGaveDaysAgo = null as number | null } = {}) {
  const n = ++counter;
  const email = `giver-${n}@test.local`;
  const user = await prisma.user.create({
    data: { email, role: 'DONOR', fullName: `Giver Number ${n}`, passwordHash: await bcrypt.hash(PASSWORD, 4) },
  });
  const donor = await prisma.donor.create({
    data: {
      cnicHash: `outreach-test-${n}`, cnicEnc: 'x', fullName: user.fullName, fatherNameEnc: 'x',
      // The date of birth is read back to check the age rule, so it is really encrypted.
      dateOfBirthEnc: encrypt(dateOfBirth, 'donor.dateOfBirth'),
      gender: 'F', bloodGroup: group, phoneEnc: 'x', city: 'Lahore', addressEnc: 'x', userId: user.id,
      lastDonationAt: lastGaveDaysAgo === null ? null : addDays(bankToday(), -lastGaveDaysAgo),
    },
  });
  return { email, user, donor };
}

/** What a host types into the form, for a drive `inDays` from today. */
export const proposal = (inDays = 14, extra: Record<string, unknown> = {}) => ({
  organisation: 'Punjab University',
  organisationType: 'UNIVERSITY',
  city: 'Lahore',
  venue: 'Main hall, New Campus',
  day: addDays(bankToday(), inDays).toISOString().slice(0, 10),
  startTime: '09:00',
  endTime: '15:00',
  expectedDonors: 60,
  contactPhone: '0300-1234567',
  notes: 'Parking is behind the hall',
  ...extra,
});

/** Puts a drive straight into the database, in any state and on any day (also one in the past). */
export async function makeDrive({
  hostEmail = 'donor@test.local', status = 'APPROVED' as DriveStatus, inDays = 10, capacity = 40 as number | null, city = 'Lahore', centreId = 'LHE', organisation = 'Test College',
} = {}) {
  const host = await prisma.user.findUniqueOrThrow({ where: { email: hostEmail } });
  return prisma.bloodDrive.create({
    data: {
      organisation, organisationType: 'UNIVERSITY', city, venue: 'Sports hall', day: addDays(bankToday(), inDays),
      startTime: '10:00', endTime: '16:00', expectedDonors: 50, centreId, status,
      capacity: status === 'PROPOSED' || status === 'DECLINED' ? null : capacity,
      proposedById: host.id,
    },
  });
}

/** Removes the donor accounts these tests made, and leaves the staff accounts alone. */
export async function removeDonorAccounts(): Promise<void> {
  await prisma.auditLog.deleteMany({ where: { user: { email: { startsWith: 'giver-' } } } });
  await prisma.donor.deleteMany();
  await prisma.user.deleteMany({ where: { email: { startsWith: 'giver-' } } });
}
