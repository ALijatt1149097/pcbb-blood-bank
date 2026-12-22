// Demo data for blood stock and hospital requests, called by seed.ts.
//
// It gives the demo something to show on day one: about a hundred bags at
// every stage (waiting for tests, in stock, close to expiry, expired,
// removed) and a handful of hospital requests, one at each step of the way.
// All of it is made up. Like the rest of the seed it only adds what is
// missing and never changes what is already there.
import type { PrismaClient, Urgency } from '@prisma/client';
import { addDays, bankToday } from './lib/dates.js';
import type { Citizen } from './lib/nadra.js';
import { cnicFingerprint } from './lib/pii.js';
import { eligibility, SHELF_LIFE_DAYS, type ScreeningTest } from './lib/rules.js';
import { expiryOf, newUnitData, sealScreening, usable } from './lib/stock.js';

const HOUR_MS = 3600 * 1000;
const PLACE = 'PCBB Central Blood Bank';

/** What becomes of one demo bag. */
type Fate = 'IN_STOCK' | 'AWAITING_TESTS' | 'EXPIRED_ON_SHELF' | 'FAILED_TEST' | 'DAMAGED' | 'EXPIRED_REMOVED';
interface Step {
  daysAgo: number;
  fate: Fate;
  reacted?: ScreeningTest;
}

/** The list of demo bags to make: how long ago each was given, and what became of it. */
function stockPlan(): Step[] {
  // The bulk: bags in stock, spread evenly over every age from 2 to 34 days,
  // so some are fresh and some are close to their expiry date.
  const plan: Step[] = Array.from({ length: 96 }, (_, k) => ({ daysAgo: 2 + ((k * 10) % 33), fate: 'IN_STOCK' as Fate }));
  const others: Step[] = [
    ...[0, 0, 0, 1, 1, 1].map((daysAgo) => ({ daysAgo, fate: 'AWAITING_TESTS' as Fate })),
    ...[36, 37, 38, 40].map((daysAgo) => ({ daysAgo, fate: 'EXPIRED_ON_SHELF' as Fate })),
    { daysAgo: 6, fate: 'FAILED_TEST', reacted: 'HBV' },
    { daysAgo: 13, fate: 'FAILED_TEST', reacted: 'HCV' },
    { daysAgo: 21, fate: 'FAILED_TEST', reacted: 'MALARIA' },
    { daysAgo: 9, fate: 'DAMAGED' },
    { daysAgo: 44, fate: 'EXPIRED_REMOVED' },
  ];
  // Mixed in at regular steps, so they fall on donors of different blood groups.
  others.forEach((step, n) => plan.splice(3 + n * 7, 0, step));
  return plan;
}

/** Gives every in-date donation that has no bag yet its bag. Returns how many were made. */
async function bagsForEarlierDonations(prisma: PrismaClient, labId: string): Promise<number> {
  const today = bankToday();
  const donations = await prisma.donation.findMany({
    where: { unit: null, donatedAt: { gte: addDays(today, -SHELF_LIFE_DAYS) } },
    include: { donor: { select: { bloodGroup: true } } },
  });
  const bags = donations
    .filter((donation) => donation.donor.bloodGroup)
    .map((donation) => {
      // Blood given in the last day or two is still with the lab.
      const tested = donation.donatedAt <= addDays(today, -2);
      return {
        ...newUnitData(donation, donation.donor.bloodGroup!),
        ...(tested
          ? { status: 'AVAILABLE' as const, testedAt: addDays(donation.donatedAt, 1), testedById: labId, screeningEnc: sealScreening([]) }
          : {}),
      };
    });
  return (await prisma.bloodUnit.createMany({ data: bags, skipDuplicates: true })).count;
}

/** Records fresh donations for donors who are due, and puts the bags through the plan above. */
async function demoStock(prisma: PrismaClient, citizens: Citizen[], staff: { bankId: string; labId: string }): Promise<number> {
  const today = bankToday();
  const donors = await prisma.donor.findMany({
    where: { cnicHash: { in: citizens.map((c) => cnicFingerprint(c.cnic)) } },
    select: { id: true, cnicHash: true, bloodGroup: true, lastDonationAt: true },
  });
  const donorOf = new Map(donors.map((donor) => [donor.cnicHash, donor]));

  // Walk the donors in order and give each plan step to the next donor who
  // is allowed to donate on that day (old enough, 12 weeks since last time).
  const plan = stockPlan();
  const chosen: { donorId: string; bloodGroup: string; date: Date; step: Step; n: number }[] = [];
  for (const citizen of citizens) {
    const step = plan[chosen.length];
    if (!step) break;
    const donor = donorOf.get(cnicFingerprint(citizen.cnic));
    const date = addDays(today, -step.daysAgo);
    if (!donor?.bloodGroup || !eligibility(citizen.dateOfBirth, donor.lastDonationAt, date).eligible) continue;
    chosen.push({ donorId: donor.id, bloodGroup: donor.bloodGroup, date, step, n: chosen.length });
  }
  // Oldest first, so the bag numbers rise with the dates.
  chosen.sort((a, b) => a.date.getTime() - b.date.getTime());

  const donations = await prisma.donation.createManyAndReturn({
    data: chosen.map((c) => ({
      donorId: c.donorId, donatedAt: c.date, volumeMl: 450, hemoglobin: (128 + ((c.n * 7) % 40)) / 10, location: PLACE, recordedById: staff.bankId,
    })),
  });
  const donationOf = new Map(donations.map((donation) => [donation.donorId, donation]));

  await prisma.bloodUnit.createMany({
    data: chosen.map((c) => {
      const bag = newUnitData(donationOf.get(c.donorId)!, c.bloodGroup);
      const testedAt = new Date(c.date.getTime() + 26 * HOUR_MS); // the morning after
      const cleared = { testedAt, testedById: staff.labId, screeningEnc: sealScreening([]) };
      switch (c.step.fate) {
        case 'AWAITING_TESTS':
          return bag;
        case 'IN_STOCK':
        case 'EXPIRED_ON_SHELF':
          return { ...bag, ...cleared, status: 'AVAILABLE' as const };
        case 'FAILED_TEST':
          return {
            ...bag, testedAt, testedById: staff.labId, screeningEnc: sealScreening([c.step.reacted!]),
            status: 'DISCARDED' as const, discardReason: 'FAILED_SCREENING', discardedAt: testedAt, discardedById: staff.labId,
          };
        case 'DAMAGED':
          return {
            ...bag, ...cleared, status: 'DISCARDED' as const, discardReason: 'DAMAGED', discardNote: 'Bag found leaking at the weekly fridge check',
            discardedAt: addDays(testedAt, 2), discardedById: staff.bankId,
          };
        case 'EXPIRED_REMOVED':
          return {
            ...bag, ...cleared, status: 'DISCARDED' as const, discardReason: 'EXPIRED',
            discardedAt: new Date(expiryOf(c.date).getTime() + 33 * HOUR_MS), discardedById: staff.bankId,
          };
      }
    }),
  });
  await prisma.$transaction(chosen.map((c) => prisma.donor.update({ where: { id: c.donorId }, data: { lastDonationAt: c.date } })));
  return chosen.length;
}

interface DemoRequest {
  ward: 'city' | 'rehman';
  patientRef: string;
  bloodGroup: string;
  units: number;
  urgency: Urgency;
  reason: string;
  wardName: string;
  notes?: string;
  /** Hours ago that each step happened. A step that is left out has not happened. */
  asked: number;
  approved?: number;
  approvedUnits?: number;
  approvalNote?: string;
  dispatched?: number;
  delivered?: number;
  deliveryNote?: string;
  rejected?: number;
  rejectionReason?: string;
  cancelled?: number;
  cancelNote?: string;
  neededInDays: number;
}

// One request at every step of the way, oldest first.
const DEMO_REQUESTS: DemoRequest[] = [
  {
    ward: 'city', patientRef: 'MR-2026-00412', bloodGroup: 'O+', units: 2, urgency: 'ROUTINE', reason: 'SURGERY', wardName: 'Surgical ward 2',
    asked: 150, approved: 147, dispatched: 144, delivered: 143, deliveryNote: 'Received at the ward, cold box sealed', neededInDays: -5,
  },
  {
    ward: 'rehman', patientRef: 'RMC-88231', bloodGroup: 'B+', units: 3, urgency: 'URGENT', reason: 'TRAUMA', wardName: 'Emergency department',
    notes: 'Road accident, theatre booked', asked: 78, approved: 77, dispatched: 76, delivered: 75, neededInDays: -3,
  },
  {
    ward: 'rehman', patientRef: 'RMC-88302', bloodGroup: 'B-', units: 1, urgency: 'ROUTINE', reason: 'SURGERY', wardName: 'Orthopaedic ward',
    asked: 52, cancelled: 47, cancelNote: 'Operation postponed by the surgeon', neededInDays: 1,
  },
  {
    ward: 'city', patientRef: 'MR-2026-00455', bloodGroup: 'O-', units: 6, urgency: 'ROUTINE', reason: 'SURGERY', wardName: 'Surgical ward 1',
    asked: 30, rejected: 28, rejectionReason: 'Six bags is more than this operation normally needs. Please confirm the number with the surgeon and ask again.',
    neededInDays: 2,
  },
  {
    ward: 'rehman', patientRef: 'RMC-88340', bloodGroup: 'O+', units: 2, urgency: 'ROUTINE', reason: 'CANCER', wardName: 'Oncology day unit',
    asked: 26, approved: 3, approvalNote: 'Ready for collection from 9 am', neededInDays: 1,
  },
  {
    ward: 'city', patientRef: 'MR-2026-00471', bloodGroup: 'A+', units: 4, urgency: 'ROUTINE', reason: 'SURGERY', wardName: 'Cardiac theatre',
    notes: 'Bypass operation on the morning list', asked: 5, neededInDays: 3,
  },
  {
    ward: 'city', patientRef: 'MR-2026-00478', bloodGroup: 'A+', units: 1, urgency: 'URGENT', reason: 'CHILDBIRTH', wardName: 'Labour ward',
    asked: 3, approved: 2.5, dispatched: 0.7, neededInDays: 0,
  },
  {
    ward: 'rehman', patientRef: 'RMC-88377', bloodGroup: 'B+', units: 2, urgency: 'URGENT', reason: 'THALASSAEMIA', wardName: 'Paediatric ward',
    notes: 'Regular transfusion, child is on the ward', asked: 2, neededInDays: 0,
  },
  {
    ward: 'city', patientRef: 'MR-2026-00480', bloodGroup: 'AB-', units: 3, urgency: 'EMERGENCY', reason: 'TRAUMA', wardName: 'Emergency department',
    notes: 'Patient is in resuscitation now', asked: 0.3, neededInDays: 0,
  },
];

/** Files the demo requests and moves the bags that go with them. */
async function demoRequests(prisma: PrismaClient, bankId: string): Promise<number> {
  const today = bankToday();
  const wards = {
    city: await prisma.user.findUniqueOrThrow({ where: { email: 'hospital@pcbb.test' } }),
    rehman: await prisma.user.findUniqueOrThrow({ where: { email: 'hospital2@pcbb.test' } }),
  };
  // The shelf, freshest first. Demo requests take fresh bags, which leaves
  // the "use first" bags on the shelf for the demo to show.
  const shelf = await prisma.bloodUnit.findMany({ where: usable(today), orderBy: [{ collectedOn: 'desc' }, { bagNumber: 'asc' }] });
  const take = (bloodGroup: string, count: number, collectedBy: Date): string[] => {
    const ids: string[] = [];
    for (let i = 0; i < shelf.length && ids.length < count; i++) {
      const bag = shelf[i]!;
      if (bag.bloodGroup === bloodGroup && bag.collectedOn <= collectedBy) {
        ids.push(bag.id);
        shelf.splice(i--, 1);
      }
    }
    return ids;
  };
  const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * HOUR_MS);

  let made = 0;
  for (const demo of DEMO_REQUESTS) {
    const ward = wards[demo.ward];
    if (!ward.hospitalId) continue;
    const approvedUnits = demo.approvedUnits ?? demo.units;
    // Bags that had already been tested when the request was approved.
    const bagIds = demo.approved === undefined ? [] : take(demo.bloodGroup, approvedUnits, addDays(today, -Math.ceil(demo.approved / 24) - 2));
    if (demo.approved !== undefined && bagIds.length < approvedUnits) continue; // not enough demo stock of this group

    const bags = `${approvedUnits} ${approvedUnits === 1 ? 'bag' : 'bags'}`;
    const events = [
      { kind: 'SUBMITTED', byId: ward.id, createdAt: at(demo.asked), note: null as string | null },
      ...(demo.approved !== undefined
        ? [{ kind: 'APPROVED', byId: bankId, createdAt: at(demo.approved), note: `${approvedUnits} of ${demo.units} ${demo.units === 1 ? 'bag' : 'bags'}${demo.approvalNote ? `. ${demo.approvalNote}` : ''}` }]
        : []),
      ...(demo.dispatched !== undefined ? [{ kind: 'DISPATCHED', byId: bankId, createdAt: at(demo.dispatched), note: bags }] : []),
      ...(demo.delivered !== undefined ? [{ kind: 'DELIVERED', byId: ward.id, createdAt: at(demo.delivered), note: demo.deliveryNote ?? null }] : []),
      ...(demo.rejected !== undefined ? [{ kind: 'REJECTED', byId: bankId, createdAt: at(demo.rejected), note: demo.rejectionReason ?? null }] : []),
      ...(demo.cancelled !== undefined ? [{ kind: 'CANCELLED', byId: ward.id, createdAt: at(demo.cancelled), note: demo.cancelNote ?? null }] : []),
    ];
    const status =
      demo.delivered !== undefined ? 'DELIVERED'
      : demo.dispatched !== undefined ? 'DISPATCHED'
      : demo.approved !== undefined ? 'APPROVED'
      : demo.rejected !== undefined ? 'REJECTED'
      : demo.cancelled !== undefined ? 'CANCELLED'
      : 'PENDING';

    const request = await prisma.bloodRequest.create({
      data: {
        hospitalId: ward.hospitalId, requestedById: ward.id, patientRef: demo.patientRef, bloodGroup: demo.bloodGroup,
        unitsRequested: demo.units, urgency: demo.urgency, reason: demo.reason, neededBy: addDays(today, demo.neededInDays),
        ward: demo.wardName, notes: demo.notes ?? null, status, createdAt: at(demo.asked),
        unitsApproved: demo.approved !== undefined ? approvedUnits : null,
        decisionNote: demo.rejectionReason ?? demo.approvalNote ?? null,
        events: { create: events },
      },
    });
    if (bagIds.length > 0) {
      await prisma.bloodUnit.updateMany({
        where: { id: { in: bagIds } },
        data: demo.dispatched !== undefined
          ? { status: 'ISSUED', requestId: request.id, issuedAt: at(demo.dispatched) }
          : { status: 'RESERVED', requestId: request.id },
      });
    }
    made++;
  }
  return made;
}

/**
 * Adds the demo stock and requests. `citizens` are the people the seed
 * registered as donors, in the same order.
 */
export async function seedSupply(prisma: PrismaClient, citizens: Citizen[]) {
  const bank = await prisma.user.findUniqueOrThrow({ where: { email: 'bank@pcbb.test' } });
  const lab = await prisma.user.findUniqueOrThrow({ where: { email: 'lab@pcbb.test' } });

  // A database from before stock tracking has donations without bags.
  const earlier = await bagsForEarlierDonations(prisma, lab.id);

  // The demo stock and requests are added once. Any request, or any bag the
  // seed did not just make above, means this database already has them, or
  // is in real use: leave it alone.
  const alreadyThere = (await prisma.bloodRequest.count()) > 0 || (await prisma.bloodUnit.count()) > earlier;
  if (alreadyThere) return { bags: earlier, requests: 0 };

  const fresh = await demoStock(prisma, citizens, { bankId: bank.id, labId: lab.id });
  const requests = await demoRequests(prisma, bank.id);
  return { bags: earlier + fresh, requests };
}
