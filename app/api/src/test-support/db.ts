// Empties the throwaway test database, in an order the links between the
// tables allow: what points at something goes before the thing it points at.
import { prisma } from '../lib/prisma.js';

export async function emptyDatabase(): Promise<void> {
  await prisma.auditLog.deleteMany();
  await prisma.failedIdentityCheck.deleteMany();
  await emptySupply();
  await emptyCommunity();
  await prisma.donor.deleteMany();
  await prisma.user.deleteMany();
  await prisma.hospital.deleteMany();
}

/** Removes every bag, request and donation, and leaves people and hospitals alone. */
export async function emptySupply(): Promise<void> {
  await emptyVisits();
  await prisma.requestEvent.deleteMany();
  await prisma.bloodUnit.deleteMany();
  await prisma.bloodRequest.deleteMany();
  await prisma.donation.deleteMany();
}

/** Removes every appointment and donor card. They point at donors and donations, so they go first. */
export async function emptyVisits(): Promise<void> {
  await prisma.appointment.deleteMany();
  await prisma.donorCard.deleteMany();
}

/** Removes every invite and community row. Donors, and their donations, stay. */
export async function emptyCommunity(): Promise<void> {
  await prisma.referral.deleteMany();
  await prisma.communityProfile.deleteMany();
}
