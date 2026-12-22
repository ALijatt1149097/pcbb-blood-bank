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
  await emptyMatching();
  await prisma.requestEvent.deleteMany();
  await prisma.bloodUnit.deleteMany();
  await prisma.bloodRequest.deleteMany();
  await prisma.donation.deleteMany();
}

/** Removes every alert, family circle and care plan. They point at requests, donors and accounts, so they go first. */
export async function emptyMatching(): Promise<void> {
  await prisma.alertDelivery.deleteMany();
  await prisma.donorAlert.deleteMany();
  await prisma.carePlanDonor.deleteMany();
  await prisma.carePlan.deleteMany();
  await prisma.familyMember.deleteMany();
  await prisma.donorPreference.deleteMany();
}

/** Removes every invite and community row. Donors, and their donations, stay. */
export async function emptyCommunity(): Promise<void> {
  await prisma.referral.deleteMany();
  await prisma.communityProfile.deleteMany();
}
