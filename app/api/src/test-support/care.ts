// Shared set-up for the ride and gift tests: donors whose personal details
// are encrypted the way real ones are (the ride rules read them), a second
// donor account, and partner shops with their accounts.
import bcrypt from 'bcryptjs';
import { addDays, bankToday } from '../lib/dates.js';
import { newDonorData } from '../lib/donorRecord.js';
import type { Citizen } from '../lib/nadra.js';
import { prisma } from '../lib/prisma.js';
import { PASSWORD } from './supply.js';

let counter = 0;

/**
 * Adds a donor. `account` links the donor to that login, so the account can
 * book rides and see gifts. `donatedDaysAgo` sets the day of their last donation.
 */
export async function makeDonor({
  city = 'Lahore', account, donatedDaysAgo, dateOfBirth = '1990-05-05',
}: { city?: string; account?: string; donatedDaysAgo?: number; dateOfBirth?: string } = {}) {
  const n = ++counter;
  const citizen: Citizen = {
    cnic: `35202-${String(5000000 + n).padStart(7, '0')}-${n % 10}`,
    fullName: `Rider Number ${n}`,
    fatherName: 'Test Father',
    gender: 'F',
    dateOfBirth,
    city,
    address: `House ${n}, Street 9, Model Town, ${city}`,
  };
  const user = account ? await prisma.user.findUniqueOrThrow({ where: { email: account } }) : null;
  return prisma.donor.create({
    data: {
      ...newDonorData(citizen, '0300-1234567', 'O+'),
      userId: user?.id,
      lastDonationAt: donatedDaysAgo === undefined ? null : addDays(bankToday(), -donatedDaysAgo),
    },
  });
}

/** Two shops in Lahore and one in Karachi, an account for two of them, and extra donor accounts. */
export async function makeCareAccounts() {
  const [a, b, karachi] = await Promise.all([
    prisma.partnerShop.create({ data: { name: 'Shop A', city: 'Lahore', area: 'Gulberg', address: '1 Test Road, Gulberg, Lahore' } }),
    prisma.partnerShop.create({ data: { name: 'Shop B', city: 'Lahore', area: 'Model Town', address: '2 Test Road, Model Town, Lahore' } }),
    prisma.partnerShop.create({ data: { name: 'Shop K', city: 'Karachi', area: 'Saddar', address: '3 Test Road, Saddar, Karachi' } }),
  ]);
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  await prisma.user.createMany({
    data: [
      { email: 'shop-a@test.local', role: 'PARTNER_SHOP', shopId: a.id, passwordHash, fullName: 'shop-a' },
      { email: 'shop-b@test.local', role: 'PARTNER_SHOP', shopId: b.id, passwordHash, fullName: 'shop-b' },
      // A shop account that was never linked to a shop.
      { email: 'shop-none@test.local', role: 'PARTNER_SHOP', passwordHash, fullName: 'shop-none' },
      { email: 'donor2@test.local', role: 'DONOR', passwordHash, fullName: 'donor2' },
      // A donor login with no donor record behind it.
      { email: 'donor-none@test.local', role: 'DONOR', passwordHash, fullName: 'donor-none' },
    ],
  });
  return { a, b, karachi };
}

/**
 * Makes a ride look as if it was booked `seconds` ago, so the simulated
 * partner has moved it on. Whatever has been written down about the ride so
 * far moves back in time with it.
 */
export async function ageRide(id: string, seconds: number): Promise<void> {
  const ride = await prisma.ride.findUniqueOrThrow({ where: { id }, include: { events: true } });
  const then = new Date(Date.now() - seconds * 1000);
  const shift = ride.createdAt.getTime() - then.getTime();
  await prisma.ride.update({ where: { id }, data: { createdAt: then, pickupAt: then } });
  for (const event of ride.events) {
    await prisma.rideEvent.update({ where: { id: event.id }, data: { at: new Date(event.at.getTime() - shift) } });
  }
}
