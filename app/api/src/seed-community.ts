// Demo data for invites, the university leaderboard and the "reached a
// hospital" updates, called by seed.ts.
//
// It gives the demo something to show on day one: about four donors in ten
// have chosen a university, the demo donor has invited three friends (two
// have given blood since), and two of the demo donor's earlier donations
// have reached a hospital. All of it is made up. Like the rest of the seed
// it is added once and never changes what is already there.
import type { PrismaClient } from '@prisma/client';
import { campusesIn } from './lib/campuses.js';
import { newInviteCode } from './lib/community.js';
import { addDays, bankToday } from './lib/dates.js';
import type { Citizen } from './lib/nadra.js';
import { cnicFingerprint } from './lib/pii.js';
import { newUnitData, sealScreening } from './lib/stock.js';

const DAY_MS = 24 * 3600 * 1000;
const HOUR_MS = 3600 * 1000;
const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY_MS);

/**
 * Which university in their city a demo donor joins, or null for the six in
 * ten who join none. The first university of a city gets the most members
 * and the last ones only a few, so the board has clear leaders and some
 * universities that are still too small to be listed.
 */
function campusFor(index: number, city: string): string | null {
  if ((index * 7) % 10 >= 4) return null;
  const campuses = campusesIn(city);
  if (campuses.length === 0) return null;
  const draw = (index * 31) % 100;
  const position = draw < 45 ? 0 : draw < 72 ? 1 : draw < 88 ? 2 : 3 + (index % 3);
  return campuses[Math.min(position, campuses.length - 1)]!.id;
}

/** Universities for the demo donors. Returns how many joined one. */
async function demoMembers(prisma: PrismaClient, citizens: Citizen[], demoDonorId: string | null): Promise<number> {
  const donors = await prisma.donor.findMany({
    where: { cnicHash: { in: citizens.map((citizen) => cnicFingerprint(citizen.cnic)) } },
    select: { id: true, cnicHash: true, city: true },
  });
  const donorOf = new Map(donors.map((donor) => [donor.cnicHash, donor]));
  const members = citizens.flatMap((citizen, index) => {
    const donor = donorOf.get(cnicFingerprint(citizen.cnic));
    const campusId = donor ? campusFor(index, donor.city) : null;
    if (!donor || !campusId || donor.id === demoDonorId) return [];
    return [{ donorId: donor.id, inviteCode: newInviteCode(), campusId, campusChangedAt: daysAgo(40 + (index % 200)) }];
  });
  return (await prisma.communityProfile.createMany({ data: members, skipDuplicates: true })).count;
}

/** The demo donor's own university and three invited friends. Returns how many friends were linked. */
async function demoInvites(prisma: PrismaClient, demoDonor: { id: string; city: string }): Promise<number> {
  const campus = campusesIn(demoDonor.city)[0];
  await prisma.communityProfile.create({
    data: {
      donorId: demoDonor.id, inviteCode: newInviteCode(),
      // Chosen long enough ago that the demo can show changing it.
      ...(campus ? { campusId: campus.id, campusChangedAt: daysAgo(45) } : {}),
    },
  });

  // Two friends who have given blood since they joined, and one who has not yet.
  const today = bankToday();
  const gave = await prisma.donor.findMany({
    where: { id: { not: demoDonor.id }, invitedBy: null, lastDonationAt: { gte: addDays(today, -30), lte: addDays(today, -3) } },
    orderBy: { cnicHash: 'asc' },
    take: 2,
    select: { id: true, lastDonationAt: true },
  });
  const notYet = await prisma.donor.findFirst({
    where: { id: { notIn: [demoDonor.id, ...gave.map((donor) => donor.id)] }, invitedBy: null, donations: { none: {} } },
    orderBy: { cnicHash: 'asc' },
    select: { id: true },
  });
  const friends = [
    // Each joined a little before the day they gave blood.
    ...gave.map((donor, n) => ({ inviterId: demoDonor.id, inviteeId: donor.id, createdAt: new Date(donor.lastDonationAt!.getTime() - (6 + n * 9) * DAY_MS) })),
    ...(notYet ? [{ inviterId: demoDonor.id, inviteeId: notYet.id, createdAt: daysAgo(4) }] : []),
  ];
  return (await prisma.referral.createMany({ data: friends, skipDuplicates: true })).count;
}

/**
 * Sends the bags of the demo donor's two latest donations to a hospital, as
 * it would have happened at the time: tested the next day, asked for by a
 * ward, approved, sent and confirmed about ten days after the donation.
 * Returns how many bags reached a hospital.
 */
async function demoImpact(prisma: PrismaClient, demoDonor: { id: string; bloodGroup: string | null }): Promise<number> {
  if (!demoDonor.bloodGroup) return 0;
  const [bank, lab, cityWard, rehmanWard] = await Promise.all(
    ['bank@pcbb.test', 'lab@pcbb.test', 'hospital@pcbb.test', 'hospital2@pcbb.test'].map((email) => prisma.user.findUnique({ where: { email } })),
  );
  const wards = [cityWard, rehmanWard].filter((ward) => ward?.hospitalId);
  if (!bank || !lab || wards.length === 0) return 0;

  const donations = await prisma.donation.findMany({ where: { donorId: demoDonor.id, unit: null }, orderBy: { donatedAt: 'desc' }, take: 2 });
  const stories = [
    { patientRef: 'MR-2026-00301', reason: 'SURGERY', wardName: 'Surgical ward 2', arrivedAfterDays: 9 },
    { patientRef: 'RMC-87012', reason: 'CHILDBIRTH', wardName: 'Labour ward', arrivedAfterDays: 12 },
  ];
  let made = 0;
  for (const [n, donation] of donations.entries()) {
    const ward = wards[n % wards.length]!;
    const story = stories[n]!;
    const arrived = new Date(donation.donatedAt.getTime() + story.arrivedAfterDays * DAY_MS + 10 * HOUR_MS);
    // A donation from before PCBB kept these records cannot have arrived in the future.
    if (arrived > new Date()) continue;
    const asked = new Date(arrived.getTime() - 7 * HOUR_MS);
    const request = await prisma.bloodRequest.create({
      data: {
        hospitalId: ward.hospitalId!, requestedById: ward.id, patientRef: story.patientRef, bloodGroup: demoDonor.bloodGroup,
        unitsRequested: 1, unitsApproved: 1, urgency: 'ROUTINE', reason: story.reason, ward: story.wardName,
        neededBy: bankToday(arrived), status: 'DELIVERED', createdAt: asked,
        events: {
          create: [
            { kind: 'SUBMITTED', byId: ward.id, createdAt: asked },
            { kind: 'APPROVED', byId: bank.id, createdAt: new Date(asked.getTime() + 2 * HOUR_MS), note: '1 of 1 bag' },
            { kind: 'DISPATCHED', byId: bank.id, createdAt: new Date(asked.getTime() + 5 * HOUR_MS), note: '1 bag' },
            { kind: 'DELIVERED', byId: ward.id, createdAt: arrived },
          ],
        },
      },
    });
    await prisma.bloodUnit.create({
      data: {
        ...newUnitData(donation, demoDonor.bloodGroup),
        status: 'ISSUED', requestId: request.id, issuedAt: new Date(asked.getTime() + 5 * HOUR_MS),
        testedAt: new Date(donation.donatedAt.getTime() + 26 * HOUR_MS), testedById: lab.id, screeningEnc: sealScreening([]),
      },
    });
    made++;
  }
  return made;
}

/**
 * Adds the community demo data. `citizens` are the people the seed
 * registered as donors, in the same order; `demoCitizen` is the person
 * behind the demo donor account.
 */
export async function seedCommunity(prisma: PrismaClient, citizens: Citizen[], demoCitizen: Citizen | undefined) {
  // Added once. Any community row means this database already has the demo
  // data, or donors have started using these screens: leave it alone.
  if ((await prisma.communityProfile.count()) > 0) return { members: 0, friends: 0, reached: 0 };

  const demoDonor = demoCitizen
    ? await prisma.donor.findUnique({ where: { cnicHash: cnicFingerprint(demoCitizen.cnic) }, select: { id: true, city: true, bloodGroup: true, userId: true } })
    : null;
  const members = await demoMembers(prisma, citizens, demoDonor?.id ?? null);
  // Only when the demo donor account really is this person (a visitor may have registered as them first).
  if (!demoDonor?.userId) return { members, friends: 0, reached: 0 };
  const friends = await demoInvites(prisma, demoDonor);
  const reached = await demoImpact(prisma, demoDonor);
  return { members: members + 1, friends, reached };
}
