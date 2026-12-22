// Shared set-up for the public appeal tests: people with a verified account
// and a donor record, and a quick way to put an appeal on the board.
import bcrypt from 'bcryptjs';
import type { AppealStatus, Urgency } from '@prisma/client';
import { sealContact } from '../lib/appeals.js';
import { addDays, bankToday } from '../lib/dates.js';
import { encrypt } from '../lib/pii.js';
import { prisma } from '../lib/prisma.js';
import { PASSWORD } from './supply.js';

let counter = 0;

/**
 * Creates a person the way registration leaves them: an account whose
 * identity was checked, and the donor record that goes with it. The phone
 * number and date of birth are really encrypted, because the appeal routes
 * read them back.
 */
export async function makePerson(
  name: string,
  { group = 'O+' as string | null, born = '1990-05-05', lastGaveDaysAgo = null as number | null, verified = true, donorRecord = true } = {},
) {
  const n = ++counter;
  const email = `${name.toLowerCase().replace(/\s+/g, '.')}@test.local`;
  const phone = `0300-${String(1000000 + n).padStart(7, '0')}`;
  const user = await prisma.user.create({
    data: {
      email, fullName: name, role: 'DONOR', passwordHash: await bcrypt.hash(PASSWORD, 4),
      cnicHash: verified ? `appeal-test-user-${n}` : null,
      nadraVerifiedAt: verified ? new Date() : null,
    },
  });
  const donor = donorRecord
    ? await prisma.donor.create({
        data: {
          cnicHash: `appeal-test-donor-${n}`, cnicEnc: 'x', fullName: name, fatherNameEnc: 'x', gender: 'F', bloodGroup: group, city: 'Lahore', addressEnc: 'x',
          dateOfBirthEnc: encrypt(born, 'donor.dateOfBirth'),
          phoneEnc: encrypt(phone, 'donor.phone'),
          lastDonationAt: lastGaveDaysAgo === null ? null : addDays(bankToday(), -lastGaveDaysAgo),
          userId: user.id,
        },
      })
    : null;
  return { email, phone, name, userId: user.id, donorId: donor?.id ?? null };
}

/** Puts an appeal straight into the database, as posted by `postedById`. `inDays` is when the blood is needed. */
export function makeAppeal(
  postedById: string,
  {
    group = 'O+', units = 2, urgency = 'ROUTINE' as Urgency, inDays = 2, city = 'Lahore', hospitalName = 'Jinnah Hospital', status = 'OPEN' as AppealStatus,
    hospitalId = null as string | null, phone = '0321-7654321', contactName = 'Contact Person', note = null as string | null,
  } = {},
) {
  return prisma.appeal.create({
    data: {
      postedById, hospitalId, bloodGroup: group, unitsNeeded: units, urgency, reason: 'SURGERY', neededBy: addDays(bankToday(), inDays),
      hospitalName, city, status, ...sealContact({ name: contactName, phone, note }),
    },
  });
}
