// Shared set-up for the community tests: donors who have their own account,
// and quick ways to give them a donation or a bag.
import bcrypt from 'bcryptjs';
import type { UnitStatus } from '@prisma/client';
import { addDays, bankToday } from '../lib/dates.js';
import { prisma } from '../lib/prisma.js';
import { newUnitData, sealScreening } from '../lib/stock.js';
import { PASSWORD } from './supply.js';

let counter = 0;
let passwordHash: string | undefined;

/**
 * A donor with a login, as if they had created the account `accountAgeDays`
 * ago. The email is `<name>@test.local`. The personal details that would be
 * encrypted in real use are placeholders: these tests never read them.
 */
export async function makeDonorAccount(name: string, { accountAgeDays = 0, group = 'O+', city = 'Lahore' } = {}) {
  passwordHash ??= await bcrypt.hash(PASSWORD, 4);
  const n = ++counter;
  const email = `${name.toLowerCase()}@test.local`;
  const user = await prisma.user.create({
    data: {
      email, passwordHash, fullName: `${name} Tester`, role: 'DONOR', nadraVerifiedAt: new Date(),
      createdAt: new Date(Date.now() - accountAgeDays * 24 * 3600 * 1000),
    },
  });
  const donor = await prisma.donor.create({
    data: {
      cnicHash: `community-test-${n}`, cnicEnc: 'x', fullName: user.fullName, fatherNameEnc: 'x', dateOfBirthEnc: 'x',
      gender: 'F', bloodGroup: group, phoneEnc: 'x', city, addressEnc: 'x', nadraVerified: true, userId: user.id,
    },
  });
  return { email, userId: user.id, donorId: donor.id, fullName: user.fullName };
}

/** Records a donation `daysAgo` days ago, with no bag (as for blood given long ago). */
export const giveBlood = (donorId: string, daysAgo = 0) =>
  prisma.donation.create({ data: { donorId, donatedAt: addDays(bankToday(), -daysAgo), volumeMl: 450, location: 'Test' } });

/** Records a donation and puts its bag on the shelf in the given state. */
export async function giveBag(donorId: string, { daysAgo = 1, status = 'AVAILABLE' as UnitStatus, group = 'O+' } = {}) {
  const donation = await giveBlood(donorId, daysAgo);
  const tested = status === 'QUARANTINE' ? {} : { testedAt: new Date(), screeningEnc: sealScreening([]) };
  return prisma.bloodUnit.create({ data: { ...newUnitData(donation, group), status, ...tested } });
}
