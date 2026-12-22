// Demo data for blood drives, the map and the shortage forecast, called by
// seed.ts after the stock and requests of seed-supply.ts are in place.
//
// It adds four things, each only once:
//
//   1. a few more hospitals, so the map has places in more than three cities;
//   2. four weeks of history: blood sent to hospitals day after day. The
//      forecast learns from this how much of each group is used in a day;
//   3. blood drives at every step (waiting, approved, full, past, declined,
//      cancelled), with donors signed up for them;
//   4. a centre for every bag in stock, so each of the eight centres has
//      something in its fridge.
//
// All of it is made up: the organisations, the hospitals and the people.
// Like the rest of the seed it never touches a donor who has an account, so
// a person who registered on the site is left exactly as they are.
import type { Prisma, PrismaClient, Urgency } from '@prisma/client';
import { BLOOD_GROUPS } from './lib/bloodGroups.js';
import { CENTRES } from './lib/centres.js';
import { addDays, bankToday, dayString } from './lib/dates.js';
import { dateOfBirthOf } from './lib/donorRecord.js';
import { sealContactPhone } from './lib/drives.js';
import { cityPoint, MAIN_CENTRE_ID, nearestCentre } from './lib/geo.js';
import type { Citizen } from './lib/nadra.js';
import { cnicFingerprint } from './lib/pii.js';
import { eligibility } from './lib/rules.js';
import { newUnitData, sealScreening, usable } from './lib/stock.js';

const HOUR_MS = 3600 * 1000;

// --------------------------------------------------------------- Hospitals

// Made-up hospitals in the cities the first three do not cover.
const MORE_HOSPITALS = [
  { name: 'Garrison Road Hospital', city: 'Rawalpindi' },
  { name: 'Clocktower General Hospital', city: 'Faisalabad' },
  { name: 'Riverside Medical Complex', city: 'Multan' },
  { name: 'Northgate Hospital', city: 'Peshawar' },
  { name: 'Hillview Hospital', city: 'Quetta' },
];

// ------------------------------------------------- Four weeks of blood sent

/** The drive that already took place, 33 days ago. Some of the blood sent out since then was given there. */
const PAST_DRIVE = {
  organisation: 'Margalla Institute of Technology',
  organisationType: 'UNIVERSITY',
  city: 'Islamabad',
  venue: 'Student centre, ground floor',
  daysAgo: 33,
  startTime: '09:00',
  endTime: '15:00',
  expectedDonors: 40,
  capacity: 30,
  donations: 14,
  noShows: 3,
};
const pastDrivePlace = `Blood drive, ${PAST_DRIVE.organisation}, ${PAST_DRIVE.city}`;

/**
 * How many bags of each group were sent to hospitals in the last four weeks.
 * `fromShelf` are bags the demo stock already holds. `older` are bags from
 * donations of five to nine weeks ago, which this file adds.
 *
 * The numbers are chosen so the forecast has something of everything to
 * show: B+ is used faster than it comes in, A+ a little faster, O+ is
 * steady, and the rare groups are short.
 */
const SENT: Record<string, { fromShelf: number; older: number }> = {
  'O+': { fromShelf: 4, older: 18 },
  'B+': { fromShelf: 14, older: 28 },
  'A+': { fromShelf: 10, older: 22 },
  'AB+': { fromShelf: 1, older: 4 },
  'O-': { fromShelf: 3, older: 3 },
  'B-': { fromShelf: 0, older: 1 },
  'A-': { fromShelf: 0, older: 0 },
  'AB-': { fromShelf: 2, older: 0 },
};

const WARDS = [
  { ward: 'Surgical ward 2', reason: 'SURGERY', urgency: 'ROUTINE' },
  { ward: 'Emergency department', reason: 'TRAUMA', urgency: 'URGENT' },
  { ward: 'Labour ward', reason: 'CHILDBIRTH', urgency: 'URGENT' },
  { ward: 'Paediatric ward', reason: 'THALASSAEMIA', urgency: 'ROUTINE' },
  { ward: 'Oncology day unit', reason: 'CANCER', urgency: 'ROUTINE' },
  { ward: 'Medical ward 4', reason: 'ANAEMIA', urgency: 'ROUTINE' },
  { ward: 'Emergency department', reason: 'TRAUMA', urgency: 'EMERGENCY' },
] as const;

/** How many bags the requests of one group ask for, one after the other. */
const SIZES = [2, 1, 3, 1, 2, 2, 1, 4];

interface SeedDonor {
  id: string;
  bloodGroup: string;
  dateOfBirth: string;
  lastDonationAt: Date | null;
}

/**
 * The seed's own donors, in the seed's order: the people it registered who
 * have a blood group and no account.
 */
async function seedDonors(prisma: PrismaClient, citizens: Citizen[]): Promise<SeedDonor[]> {
  const rows = await prisma.donor.findMany({
    where: { cnicHash: { in: citizens.map((citizen) => cnicFingerprint(citizen.cnic)) }, userId: null, bloodGroup: { not: null } },
  });
  const byHash = new Map(rows.map((row) => [row.cnicHash, row]));
  return citizens.flatMap((citizen) => {
    const row = byHash.get(cnicFingerprint(citizen.cnic));
    return row ? [{ id: row.id, bloodGroup: row.bloodGroup!, dateOfBirth: dateOfBirthOf(row), lastDonationAt: row.lastDonationAt }] : [];
  });
}

/** Adds the four weeks of history. Returns the donors who gave at the past drive. */
async function demoHistory(prisma: PrismaClient, donors: SeedDonor[], staff: { bankId: string; labId: string }) {
  const today = bankToday();
  const wards = [
    await prisma.user.findUniqueOrThrow({ where: { email: 'hospital@pcbb.test' } }),
    await prisma.user.findUniqueOrThrow({ where: { email: 'hospital2@pcbb.test' } }),
  ];
  if (wards.some((ward) => !ward.hospitalId)) return { requests: 0, bags: 0, atPastDrive: [] as string[] };

  // The shelf, by group. The freshest bags are left alone (they were given
  // too recently to have been sent anywhere), and so are the oldest, which
  // the demo needs for its "use first" list.
  const shelf = await prisma.bloodUnit.findMany({ where: usable(today), orderBy: [{ collectedOn: 'desc' }, { bagNumber: 'asc' }] });
  const daysAgo = (date: Date) => Math.round((today.getTime() - date.getTime()) / (24 * HOUR_MS));

  // 1. Plan: for each group, the days (counted back from today) on which a
  //    bag was sent, spread evenly over the four weeks, then grouped into
  //    requests of one to four bags.
  interface Plan {
    bloodGroup: string;
    sentDaysAgo: number;
    shelfBagIds: string[];
    olderCount: number;
    n: number;
  }
  const plans: Plan[] = [];
  const usedDonors = new Set<string>();
  for (const bloodGroup of BLOOD_GROUPS) {
    const want = SENT[bloodGroup] ?? { fromShelf: 0, older: 0 };
    const mine = shelf.filter((bag) => bag.bloodGroup === bloodGroup && daysAgo(bag.collectedOn) >= 5 && daysAgo(bag.collectedOn) <= 26);
    const total = want.fromShelf + want.older;
    let placed = 0;
    let shelfLeft = Math.min(want.fromShelf, mine.length);
    let olderLeft = want.older;
    for (let r = 0; placed < total; r++) {
      const size = Math.min(SIZES[(r + bloodGroup.length) % SIZES.length]!, total - placed);
      // Day 27 back to day 1, in even steps.
      const sentDaysAgo = Math.max(1, Math.round(27 - (placed / Math.max(1, total - 1)) * 26));
      // Shelf bags can only have been sent after they were tested: given at least two days before.
      const fromShelf = mine.filter((bag) => daysAgo(bag.collectedOn) >= sentDaysAgo + 2).slice(0, Math.min(size, shelfLeft));
      for (const bag of fromShelf) mine.splice(mine.indexOf(bag), 1);
      shelfLeft -= fromShelf.length;
      const olderCount = Math.min(size - fromShelf.length, olderLeft);
      olderLeft -= olderCount;
      placed += size;
      if (fromShelf.length + olderCount === 0) continue;
      plans.push({ bloodGroup, sentDaysAgo, shelfBagIds: fromShelf.map((bag) => bag.id), olderCount, n: plans.length });
    }
  }

  // 2. The older donations: each from a donor who was allowed to give on
  //    that day. The first few were given at the past drive.
  interface Older {
    plan: Plan;
    donor: SeedDonor;
    date: Date;
    place: string;
  }
  const older: Older[] = [];
  let atDrive = 0;
  for (const plan of plans) {
    for (let k = 0; k < plan.olderCount; k++) {
      const viaDrive = atDrive < PAST_DRIVE.donations && PAST_DRIVE.daysAgo >= plan.sentDaysAgo + 2 && (plan.n + k) % 3 === 0;
      // Given five to nine weeks ago, and never more than 33 days before it was sent.
      const givenDaysAgo = viaDrive ? PAST_DRIVE.daysAgo : Math.min(plan.sentDaysAgo + 33, Math.max(29, plan.sentDaysAgo + 4 + ((plan.n * 5 + k * 3) % 14)));
      const date = addDays(today, -givenDaysAgo);
      const donor = donors.find(
        (candidate) => candidate.bloodGroup === plan.bloodGroup && !usedDonors.has(candidate.id) && eligibility(candidate.dateOfBirth, candidate.lastDonationAt, date).eligible,
      );
      if (!donor) continue; // nobody of this group was free to give that day
      usedDonors.add(donor.id);
      if (viaDrive) atDrive++;
      older.push({ plan, donor, date, place: viaDrive ? pastDrivePlace : 'PCBB Central Blood Bank' });
    }
  }
  older.sort((a, b) => a.date.getTime() - b.date.getTime());
  const donations = await prisma.donation.createManyAndReturn({
    data: older.map((entry, n) => ({
      donorId: entry.donor.id, donatedAt: entry.date, volumeMl: 450, hemoglobin: (129 + ((n * 7) % 38)) / 10, location: entry.place, recordedById: staff.bankId,
    })),
  });
  const donationOf = new Map(donations.map((donation) => [donation.donorId, donation]));
  await prisma.$transaction(older.map((entry) => prisma.donor.update({ where: { id: entry.donor.id }, data: { lastDonationAt: entry.date } })));
  for (const entry of older) entry.donor.lastDonationAt = entry.date;

  // 3. The requests, oldest first, each with its bags.
  plans.sort((a, b) => b.sentDaysAgo - a.sentDaysAgo || a.n - b.n);
  let requests = 0;
  let bags = 0;
  for (const [n, plan] of plans.entries()) {
    const mine = older.filter((entry) => entry.plan === plan);
    const count = plan.shelfBagIds.length + mine.length;
    if (count === 0) continue;
    const ward = wards[n % wards.length]!;
    const kind = WARDS[(n * 3 + plan.bloodGroup.length) % WARDS.length]!;
    // The morning of that day: asked at about nine, sent within three hours, received an hour later.
    const asked = new Date(addDays(today, -plan.sentDaysAgo).getTime() + (4 + (n % 5)) * HOUR_MS);
    const approved = new Date(asked.getTime() + (0.5 + (n % 3) * 0.5) * HOUR_MS);
    const sent = new Date(approved.getTime() + (1 + (n % 2)) * HOUR_MS);
    const received = new Date(sent.getTime() + HOUR_MS);
    const words = `${count} ${count === 1 ? 'bag' : 'bags'}`;

    const request = await prisma.bloodRequest.create({
      data: {
        hospitalId: ward.hospitalId!, requestedById: ward.id,
        patientRef: `${n % 2 === 0 ? 'MR-2026-' : 'RMC-'}${String(70100 + n * 7).padStart(5, '0')}`,
        bloodGroup: plan.bloodGroup, unitsRequested: count, unitsApproved: count, urgency: kind.urgency as Urgency, reason: kind.reason,
        neededBy: addDays(today, -plan.sentDaysAgo), ward: kind.ward, status: 'DELIVERED', createdAt: asked,
        events: {
          create: [
            { kind: 'SUBMITTED', byId: ward.id, createdAt: asked },
            { kind: 'APPROVED', byId: staff.bankId, createdAt: approved, note: `${count} of ${words}` },
            { kind: 'DISPATCHED', byId: staff.bankId, createdAt: sent, note: words },
            { kind: 'DELIVERED', byId: ward.id, createdAt: received },
          ],
        },
      },
    });
    if (plan.shelfBagIds.length > 0) {
      await prisma.bloodUnit.updateMany({ where: { id: { in: plan.shelfBagIds } }, data: { status: 'ISSUED', requestId: request.id, issuedAt: sent } });
    }
    if (mine.length > 0) {
      await prisma.bloodUnit.createMany({
        data: mine.map((entry) => ({
          ...newUnitData(donationOf.get(entry.donor.id)!, plan.bloodGroup),
          testedAt: new Date(entry.date.getTime() + 26 * HOUR_MS), testedById: staff.labId, screeningEnc: sealScreening([]),
          status: 'ISSUED' as const, requestId: request.id, issuedAt: sent,
        })),
      });
    }
    requests++;
    bags += count;
  }
  return { requests, bags, atPastDrive: older.filter((entry) => entry.place === pastDrivePlace).map((entry) => entry.donor.id) };
}

// ------------------------------------------------------------- Blood drives

interface DemoDrive {
  organisation: string;
  organisationType: 'UNIVERSITY' | 'COMPANY' | 'COMMUNITY' | 'OTHER';
  city: string;
  venue: string;
  /** Days from today. Below zero the day has passed. */
  inDays: number;
  startTime: string;
  endTime: string;
  expectedDonors: number;
  status: 'PROPOSED' | 'APPROVED' | 'DECLINED' | 'CANCELLED';
  capacity?: number;
  /** How many donors have a place. */
  signups?: number;
  /** A group to sign up first, to show a drive helping a group that is short. */
  firstGroup?: string;
  /** Proposed by the demo donor's account instead of the blood bank's. */
  byDonor?: boolean;
  notes?: string;
  decisionNote?: string;
  /** Days ago that the proposal was sent. */
  proposedDaysAgo: number;
}

// Every organisation here is invented for the demo.
const DEMO_DRIVES: DemoDrive[] = [
  {
    organisation: 'Ravi Valley University', organisationType: 'UNIVERSITY', city: 'Lahore', venue: 'Main auditorium foyer, Block A', inDays: 3,
    startTime: '09:00', endTime: '16:00', expectedDonors: 60, status: 'APPROVED', capacity: 40, signups: 24, firstGroup: 'A-', proposedDaysAgo: 16,
    notes: 'Student blood society. Volunteers will bring donors in by department.', decisionNote: 'A team of six with four beds. Please keep the foyer free from 8 am.',
  },
  {
    organisation: 'Bayline Software', organisationType: 'COMPANY', city: 'Karachi', venue: 'Staff cafeteria, 3rd floor', inDays: 6,
    startTime: '10:00', endTime: '15:00', expectedDonors: 35, status: 'APPROVED', capacity: 25, signups: 14, proposedDaysAgo: 12,
  },
  {
    organisation: 'Kohsar College of Engineering', organisationType: 'UNIVERSITY', city: 'Rawalpindi', venue: 'Sports hall', inDays: 10,
    startTime: '09:30', endTime: '14:30', expectedDonors: 50, status: 'APPROVED', capacity: 30, signups: 9, proposedDaysAgo: 9,
  },
  {
    organisation: 'Hillside School Old Students', organisationType: 'COMMUNITY', city: 'Quetta', venue: 'School assembly hall', inDays: 12,
    startTime: '10:00', endTime: '13:00', expectedDonors: 12, status: 'APPROVED', capacity: 8, signups: 8, proposedDaysAgo: 8,
    decisionNote: 'A small team with two beds, so eight places.',
  },
  {
    organisation: 'Sunrise Weaving Mills', organisationType: 'COMPANY', city: 'Faisalabad', venue: 'Workers canteen, Gate 2', inDays: 17,
    startTime: '11:00', endTime: '17:00', expectedDonors: 80, status: 'APPROVED', capacity: 50, signups: 6, proposedDaysAgo: 5,
  },
  {
    organisation: 'Old City Traders Association', organisationType: 'COMMUNITY', city: 'Peshawar', venue: 'Community hall, upper storey', inDays: 24,
    startTime: '10:00', endTime: '14:00', expectedDonors: 30, status: 'APPROVED', capacity: 20, signups: 3, proposedDaysAgo: 3,
  },
  // Yesterday's drive: the blood bank still has to mark who came and close it.
  {
    organisation: 'Green Belt Housing Society', organisationType: 'COMMUNITY', city: 'Islamabad', venue: 'Community centre, Street 4', inDays: -1,
    startTime: '10:00', endTime: '14:00', expectedDonors: 20, status: 'APPROVED', capacity: 15, signups: 7, proposedDaysAgo: 15,
  },
  // Waiting for the blood bank's answer.
  {
    organisation: 'Northern Lights Call Centre', organisationType: 'COMPANY', city: 'Islamabad', venue: 'Training room 2, ground floor', inDays: 21,
    startTime: '10:00', endTime: '15:00', expectedDonors: 40, status: 'PROPOSED', byDonor: true, proposedDaysAgo: 1,
    notes: 'Two shifts, so donors can come before or after work. Parking for the van is at the back gate.',
  },
  {
    organisation: 'Multan Institute of Arts', organisationType: 'UNIVERSITY', city: 'Multan', venue: 'Exhibition hall', inDays: 28,
    startTime: '09:00', endTime: '13:00', expectedDonors: 45, status: 'PROPOSED', byDonor: true, proposedDaysAgo: 0,
  },
  {
    organisation: 'Hostel Block C Residents', organisationType: 'OTHER', city: 'Lahore', venue: 'Common room, Hostel Block C', inDays: 9,
    startTime: '18:00', endTime: '20:00', expectedDonors: 10, status: 'DECLINED', byDonor: true, proposedDaysAgo: 6,
    decisionNote: 'The common room is too small for the beds and the rest area. The Ravi Valley University drive is a ten minute walk away: please sign up there.',
  },
  {
    organisation: 'Canal View Fitness Club', organisationType: 'COMPANY', city: 'Lahore', venue: 'Studio 1', inDays: 14,
    startTime: '09:00', endTime: '12:00', expectedDonors: 25, status: 'CANCELLED', byDonor: true, proposedDaysAgo: 7,
    decisionNote: 'The club is closed for repairs that week. We will propose a new day.',
  },
];

async function demoDrives(prisma: PrismaClient, donors: SeedDonor[], staff: { bankId: string }, atPastDrive: string[]) {
  const today = bankToday();
  const demoDonor = await prisma.user.findUniqueOrThrow({ where: { email: 'donor@pcbb.test' } });
  const at = (daysAgo: number, hour: number) => new Date(addDays(today, -daysAgo).getTime() + hour * HOUR_MS);

  // The drive of five weeks ago, closed, with the donors who gave there.
  const point = cityPoint(PAST_DRIVE.city)!;
  const noShows = donors
    .filter((donor) => !atPastDrive.includes(donor.id) && eligibility(donor.dateOfBirth, donor.lastDonationAt, addDays(today, -PAST_DRIVE.daysAgo)).eligible)
    .slice(-PAST_DRIVE.noShows);
  await prisma.bloodDrive.create({
    data: {
      organisation: PAST_DRIVE.organisation, organisationType: PAST_DRIVE.organisationType, city: PAST_DRIVE.city, venue: PAST_DRIVE.venue,
      day: addDays(today, -PAST_DRIVE.daysAgo), startTime: PAST_DRIVE.startTime, endTime: PAST_DRIVE.endTime, expectedDonors: PAST_DRIVE.expectedDonors,
      capacity: PAST_DRIVE.capacity, centreId: nearestCentre(point).id, status: 'COMPLETED', bagsCollected: atPastDrive.length,
      proposedById: staff.bankId, decidedById: staff.bankId, decidedAt: at(PAST_DRIVE.daysAgo + 14, 6), createdAt: at(PAST_DRIVE.daysAgo + 16, 5),
      signups: {
        create: [
          ...atPastDrive.map((donorId, n) => ({ donorId, status: 'ATTENDED', createdAt: at(PAST_DRIVE.daysAgo + 12 - (n % 9), 7) })),
          ...noShows.map((donor, n) => ({ donorId: donor.id, status: 'NO_SHOW', createdAt: at(PAST_DRIVE.daysAgo + 5 - n, 9) })),
        ],
      },
    },
  });

  // A donor can hold one place at a time, so each is signed up once.
  const placed = new Set<string>();
  let signups = atPastDrive.length + noShows.length;
  for (const demo of DEMO_DRIVES) {
    const day = addDays(today, demo.inDays);
    const free = (donor: SeedDonor) => !placed.has(donor.id) && eligibility(donor.dateOfBirth, donor.lastDonationAt, day).eligible;
    const wanted = demo.signups ?? 0;
    const first = demo.firstGroup ? donors.filter((donor) => donor.bloodGroup === demo.firstGroup && free(donor)).slice(0, 3) : [];
    const chosen = [...first, ...donors.filter((donor) => free(donor) && !first.includes(donor))].slice(0, wanted);
    for (const donor of chosen) placed.add(donor.id);
    const decided = demo.status === 'APPROVED' || demo.status === 'DECLINED';
    const data: Prisma.BloodDriveUncheckedCreateInput = {
      organisation: demo.organisation, organisationType: demo.organisationType, city: demo.city, venue: demo.venue, day,
      startTime: demo.startTime, endTime: demo.endTime, expectedDonors: demo.expectedDonors, capacity: demo.capacity ?? null,
      centreId: nearestCentre(cityPoint(demo.city)!).id, notes: demo.notes ?? null, decisionNote: demo.decisionNote ?? null, status: demo.status,
      // A made-up number in a range no real phone uses.
      contactPhoneEnc: demo.byDonor ? sealContactPhone('0300-0000000') : null,
      proposedById: demo.byDonor ? demoDonor.id : staff.bankId,
      decidedById: decided ? staff.bankId : null,
      decidedAt: decided ? at(Math.max(0, demo.proposedDaysAgo - 1), 6) : null,
      createdAt: at(demo.proposedDaysAgo, 5),
      signups: { create: chosen.map((donor, n) => ({ donorId: donor.id, createdAt: at(Math.max(0, demo.proposedDaysAgo - 2 - (n % 6)), 4 + (n % 9)) })) },
    };
    await prisma.bloodDrive.create({ data });
    signups += chosen.length;
  }
  return { drives: DEMO_DRIVES.length + 1, signups };
}

// -------------------------------------------------------- A centre per bag

// Out of every 20 bags of a group: 6 at the main bank, 4 each in Karachi and
// Lahore, 2 in Rawalpindi, and 1 in each of the other four cities.
const SHARE: Record<string, number> = { ISB: 6, KHI: 4, LHE: 4, RWP: 2, LYP: 1, MUX: 1, PEW: 1, UET: 1 };
const SLOTS = (() => {
  // Dealt out in turn, so the first bags of a group go to different centres.
  const left = { ...SHARE };
  const slots: string[] = [];
  while (slots.length < 20) {
    for (const centre of CENTRES) {
      if ((left[centre.id] ?? 0) > 0) {
        slots.push(centre.id);
        left[centre.id]!--;
      }
    }
  }
  return slots;
})();

/** Shares the usable bags out over the eight centres. Returns how many were moved from the main bank. */
async function shareOutStock(prisma: PrismaClient): Promise<number> {
  const bags = await prisma.bloodUnit.findMany({ where: usable(bankToday()), orderBy: [{ bloodGroup: 'asc' }, { bagNumber: 'asc' }], select: { id: true, bloodGroup: true } });
  const byCentre = new Map<string, string[]>();
  const seen = new Map<string, number>();
  for (const bag of bags) {
    const n = seen.get(bag.bloodGroup) ?? 0;
    seen.set(bag.bloodGroup, n + 1);
    // Each group starts at a different slot, so the rare groups are not all in one city.
    const centreId = SLOTS[(n + BLOOD_GROUPS.indexOf(bag.bloodGroup as (typeof BLOOD_GROUPS)[number]) * 3) % SLOTS.length]!;
    if (centreId !== MAIN_CENTRE_ID) byCentre.set(centreId, [...(byCentre.get(centreId) ?? []), bag.id]);
  }
  let moved = 0;
  for (const [centreId, ids] of byCentre) {
    moved += (await prisma.bloodUnit.updateMany({ where: { id: { in: ids } }, data: { centreId } })).count;
  }
  return moved;
}

/**
 * Adds the demo data for drives, the map and the forecast. `citizens` are
 * the people the seed registered as donors, in the same order.
 */
export async function seedOutreach(prisma: PrismaClient, citizens: Citizen[]) {
  for (const hospital of MORE_HOSPITALS) {
    await prisma.hospital.upsert({ where: { name: hospital.name }, update: {}, create: hospital });
  }

  // Everything else is added once. A drive of any kind means this database
  // already has it, or is in real use: leave it alone.
  if ((await prisma.bloodDrive.count()) > 0) return { history: 0, drives: 0, signups: 0, moved: 0 };

  const bank = await prisma.user.findUniqueOrThrow({ where: { email: 'bank@pcbb.test' } });
  const lab = await prisma.user.findUniqueOrThrow({ where: { email: 'lab@pcbb.test' } });
  const donors = await seedDonors(prisma, citizens);

  const history = await demoHistory(prisma, donors, { bankId: bank.id, labId: lab.id });
  const drives = await demoDrives(prisma, donors, { bankId: bank.id }, history.atPastDrive);
  // Only a database whose bags are all still at the main bank is shared out.
  const elsewhere = await prisma.bloodUnit.count({ where: { centreId: { notIn: [MAIN_CENTRE_ID] } } });
  const moved = elsewhere === 0 ? await shareOutStock(prisma) : 0;
  return { history: history.bags, drives: drives.drives, signups: drives.signups, moved, day: dayString(bankToday()) };
}
