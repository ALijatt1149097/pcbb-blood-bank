// Shared set-up for the appointment, donor card and reward tests: donors
// who have their own login, and quick ways to put a visit or a donation on
// record without going through the screens.
import bcrypt from 'bcryptjs';
import type { AppointmentStatus } from '@prisma/client';
import { slotsOn } from '../lib/appointments.js';
import { addDays, bankToday, dayString } from '../lib/dates.js';
import { newDonorData } from '../lib/donorRecord.js';
import type { Citizen } from '../lib/nadra.js';
import { cnicFingerprint, encrypt } from '../lib/pii.js';
import { prisma } from '../lib/prisma.js';
import { PASSWORD } from './supply.js';

export const emailOf = (citizen: Citizen): string => `${citizen.fullName.split(' ')[0]!.toLowerCase()}@donor.test`;

/**
 * A donor with an online account, as if they had registered themselves.
 * `lastGave` is how many days ago they last gave blood (never, when left out).
 */
export async function makeDonorAccount(citizen: Citizen, { group = 'O+', lastGave }: { group?: string; lastGave?: number } = {}) {
  const user = await prisma.user.create({
    data: {
      email: emailOf(citizen), fullName: citizen.fullName, role: 'DONOR', passwordHash: await bcrypt.hash(PASSWORD, 4),
      cnicHash: cnicFingerprint(citizen.cnic), cnicEnc: encrypt(citizen.cnic, 'user.cnic'), nadraVerifiedAt: new Date(),
    },
  });
  const donor = await prisma.donor.create({ data: { ...newDonorData(citizen, '0300-1234567', group), userId: user.id } });
  if (lastGave !== undefined) await giveBlood(donor.id, lastGave);
  return { donor, email: user.email };
}

/** Puts a donation on record, `daysAgo` days back, and keeps the donor's "last donation" in step. */
export async function giveBlood(donorId: string, daysAgo: number) {
  const donatedAt = addDays(bankToday(), -daysAgo);
  const donation = await prisma.donation.create({ data: { donorId, donatedAt, volumeMl: 450, location: 'Test' } });
  const donor = await prisma.donor.findUniqueOrThrow({ where: { id: donorId } });
  if (!donor.lastDonationAt || donor.lastDonationAt < donatedAt) await prisma.donor.update({ where: { id: donorId }, data: { lastDonationAt: donatedAt } });
  return donation;
}

/** The first day, `from` or more days ahead, on which the centres are open. */
export function openDay(from = 1): string {
  let day = addDays(bankToday(), from);
  while (slotsOn(day).length === 0) day = addDays(day, 1);
  return dayString(day)!;
}

let chair = 0;

/**
 * Writes a visit straight into the database, for tests about what happens
 * on the day or after it. Booking through the API only takes future times,
 * and the tests must pass on a Sunday night as well.
 */
export function makeVisit(donorId: string, { daysFromNow = 0, slot = '10:00', status = 'BOOKED' as AppointmentStatus, centreId = 'LHE' } = {}) {
  const open = status === 'BOOKED' || status === 'ARRIVED';
  return prisma.appointment.create({
    data: {
      donorId, centreId, day: addDays(bankToday(), daysFromNow), slot, status,
      // Each gets a chair of its own, far above the real ones, so they never collide.
      place: status === 'CANCELLED' ? null : 100 + ++chair,
      openFor: open ? donorId : null,
      arrivedAt: status === 'ARRIVED' ? new Date() : null,
    },
  });
}
