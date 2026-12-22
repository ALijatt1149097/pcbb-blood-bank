// Empties the throwaway test database, in an order the links between the
// tables allow: what points at something goes before the thing it points at.
import { prisma } from '../lib/prisma.js';

export async function emptyDatabase(): Promise<void> {
  await prisma.auditLog.deleteMany();
  await prisma.setting.deleteMany();
  await prisma.failedIdentityCheck.deleteMany();
  await emptySupply();
  await emptyCommunity();
  await prisma.donor.deleteMany();
  await prisma.user.deleteMany();
  await prisma.hospital.deleteMany();
  await prisma.partnerShop.deleteMany();
}

/** Removes every bag, request and donation, and leaves people and hospitals alone. */
export async function emptySupply(): Promise<void> {
  await prisma.driveSignup.deleteMany();
  await prisma.bloodDrive.deleteMany();
  await emptyAppeals();
  await emptyCare();
  await emptyMatching();
  await emptyVisits();
  await prisma.payment.deleteMany();
  await prisma.requestEvent.deleteMany();
  await prisma.bloodUnit.deleteMany();
  await prisma.bloodRequest.deleteMany();
  await prisma.donation.deleteMany();
}

/** Removes every public appeal with its offers and reports. An appeal can point at a request, so it goes first. */
export async function emptyAppeals(): Promise<void> {
  // Live positions and the rides sent for an offer point at appeals and offers.
  await prisma.livePosition.deleteMany();
  await prisma.rideEvent.deleteMany({ where: { ride: { offerId: { not: null } } } });
  await prisma.ride.deleteMany({ where: { offerId: { not: null } } });
  await prisma.appealCheck.deleteMany();
  await prisma.appealReport.deleteMany();
  await prisma.appealOffer.deleteMany();
  await prisma.appeal.deleteMany();
}

/** Removes every ride and gift. Gifts point at donations, so they go first. */
export async function emptyCare(): Promise<void> {
  await prisma.rideEvent.deleteMany();
  await prisma.ride.deleteMany();
  await prisma.giftVoucher.deleteMany();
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
