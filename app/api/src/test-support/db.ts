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
  await prisma.driveSignup.deleteMany();
  await prisma.bloodDrive.deleteMany();
  await emptyAppeals();
  await prisma.requestEvent.deleteMany();
  await prisma.bloodUnit.deleteMany();
  await prisma.bloodRequest.deleteMany();
  await prisma.donation.deleteMany();
}

/** Removes every public appeal with its offers and reports. An appeal can point at a request, so it goes first. */
export async function emptyAppeals(): Promise<void> {
  await prisma.appealReport.deleteMany();
  await prisma.appealOffer.deleteMany();
  await prisma.appeal.deleteMany();
}

/** Removes every invite and community row. Donors, and their donations, stay. */
export async function emptyCommunity(): Promise<void> {
  await prisma.referral.deleteMany();
  await prisma.communityProfile.deleteMany();
}
