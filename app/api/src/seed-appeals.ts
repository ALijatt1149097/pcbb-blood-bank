// Demo data for the public blood appeals, called by seed.ts.
//
// It gives the public board something to show on day one: about a dozen
// open appeals in different cities, a few that have ended, donors who
// offered, a request sent straight to the demo donor, one appeal that was
// reported and one that the blood bank took down.
//
// An offer belongs to an account, so the demo needs more people with an
// account than the single demo donor. The last 30 demo donors each get one
// (person1@pcbb.test to person30@pcbb.test, same password as the other demo
// accounts), as if they had signed up themselves. That also gives you a
// second person to sign in as, to see both sides of an appeal.
//
// All of it is made up. Like the rest of the seed it only adds what is
// missing and never changes an appeal that is already there.
import type { AppealStatus, OfferStatus, PrismaClient, Urgency } from '@prisma/client';
import { sealContact } from './lib/appeals.js';
import { canGiveTo, isBloodGroup } from './lib/compatibility.js';
import { addDays, bankToday } from './lib/dates.js';
import type { Citizen } from './lib/nadra.js';
import { cnicFingerprint, decrypt, encrypt } from './lib/pii.js';
import { MAX_OPEN_OFFERS_PER_DONOR, type REPORT_REASONS, type REQUEST_REASONS } from './lib/rules.js';

const HOUR_MS = 3600 * 1000;
const PEOPLE = 30;

/** A demo person: an account and the donor record that belongs to it. */
interface Person {
  userId: string;
  donorId: string;
  bloodGroup: string | null;
  name: string;
  phone: string;
  /** Whether this donor agreed to be asked directly. */
  open: boolean;
}

/** Who posts a demo appeal: person number N, the demo donor, or one of the two hospital accounts. */
type Poster = number | 'demo' | 'city' | 'rehman';

interface DemoOffer {
  /** 'demo' is the demo donor. 'someone' is the next demo person whose blood group fits. */
  who: 'demo' | 'someone';
  status: OfferStatus;
  /** True when the person who posted the appeal asked this donor directly. */
  direct?: boolean;
  hoursAgo: number;
}

interface DemoAppeal {
  by: Poster;
  bloodGroup: string;
  units: number;
  urgency: Urgency;
  reason: (typeof REQUEST_REASONS)[number];
  /** When the blood is needed, in days from today. Negative is in the past. */
  inDays: number;
  postedHoursAgo: number;
  /** Where the patient is. Left out for a hospital account: it is always its own hospital. */
  hospital?: string;
  city?: string;
  note?: string;
  /** Hospital accounts only: the patient number of the request to the blood bank that this appeal is for. */
  patientRef?: string;
  status?: AppealStatus;
  endedHoursAgo?: number;
  removeNote?: string;
  offers?: DemoOffer[];
  reports?: { reason: (typeof REPORT_REASONS)[number]; note?: string }[];
}

// Hospital names other than the three in PCBB are invented, like everything
// else here.
const DEMO_APPEALS: DemoAppeal[] = [
  // ---- Ended, oldest first.
  {
    by: 2, bloodGroup: 'O+', units: 2, urgency: 'URGENT', reason: 'SURGERY', inDays: -6, postedHoursAgo: 190,
    hospital: 'City General Hospital', city: 'Lahore', status: 'FULFILLED', endedHoursAgo: 150,
    offers: [
      { who: 'someone', status: 'DONATED', hoursAgo: 186 },
      { who: 'someone', status: 'DONATED', hoursAgo: 181 },
      { who: 'someone', status: 'NOT_NEEDED', hoursAgo: 178 },
    ],
  },
  {
    by: 'rehman', bloodGroup: 'A+', units: 2, urgency: 'ROUTINE', reason: 'CANCER', inDays: -3, postedHoursAgo: 140,
    note: 'Ask for the blood desk on the ground floor.', status: 'CLOSED', endedHoursAgo: 96,
    offers: [{ who: 'someone', status: 'DONATED', hoursAgo: 130 }],
  },
  {
    by: 7, bloodGroup: 'B+', units: 3, urgency: 'URGENT', reason: 'OTHER', inDays: 1, postedHoursAgo: 60,
    hospital: 'Hillview Hospital', city: 'Peshawar', status: 'REMOVED', endedHoursAgo: 52,
    removeNote: 'Two donors told us they were asked to pay for a "registration fee". Blood is never for sale.',
    reports: [{ reason: 'ASKS_FOR_MONEY', note: 'The person on the phone asked for a fee before giving the ward name.' }, { reason: 'FAKE' }],
  },
  // Nobody closed this one: the date passed, so it shows as "out of date".
  {
    by: 3, bloodGroup: 'B+', units: 1, urgency: 'ROUTINE', reason: 'ANAEMIA', inDays: -4, postedHoursAgo: 170,
    hospital: 'Seaview Teaching Hospital', city: 'Karachi',
    offers: [{ who: 'someone', status: 'OFFERED', hoursAgo: 160 }],
  },

  // ---- Open now.
  {
    by: 3, bloodGroup: 'B+', units: 4, urgency: 'ROUTINE', reason: 'THALASSAEMIA', inDays: 4, postedHoursAgo: 30,
    hospital: 'Seaview Teaching Hospital', city: 'Karachi', note: 'Children\'s ward, visiting hours 4 pm to 7 pm.',
    offers: [{ who: 'someone', status: 'DONATED', hoursAgo: 22 }, { who: 'someone', status: 'OFFERED', hoursAgo: 9 }],
  },
  {
    by: 8, bloodGroup: 'A+', units: 8, urgency: 'ROUTINE', reason: 'OTHER', inDays: 9, postedHoursAgo: 26,
    hospital: 'Garrison Road Hospital', city: 'Rawalpindi',
    reports: [{ reason: 'WRONG_DETAILS', note: 'I phoned the hospital. They say they have no such patient.' }],
  },
  {
    by: 4, bloodGroup: 'AB+', units: 1, urgency: 'ROUTINE', reason: 'ANAEMIA', inDays: 8, postedHoursAgo: 20,
    hospital: 'Canal Bank Hospital', city: 'Multan',
    offers: [{ who: 'demo', status: 'OFFERED', hoursAgo: 12 }],
  },
  {
    by: 'city', bloodGroup: 'B-', units: 1, urgency: 'ROUTINE', reason: 'SURGERY', inDays: 5, postedHoursAgo: 16,
    note: 'Blood bank counter, open 8 am to 8 pm.',
  },
  {
    by: 5, bloodGroup: 'O+', units: 2, urgency: 'URGENT', reason: 'THALASSAEMIA', inDays: 3, postedHoursAgo: 11,
    hospital: 'Northgate Children\'s Hospital', city: 'Quetta',
    offers: [{ who: 'someone', status: 'DONATED', hoursAgo: 6 }],
  },
  // The demo donor's own appeal: sign in as donor@pcbb.test to see the
  // owner's side, with one donor who offered and one who was asked directly.
  {
    by: 'demo', bloodGroup: 'A+', units: 2, urgency: 'URGENT', reason: 'SURGERY', inDays: 2, postedHoursAgo: 8,
    hospital: 'City General Hospital', city: 'Lahore', note: 'Surgical ward 2. Please phone before you set off.',
    offers: [{ who: 'someone', status: 'OFFERED', hoursAgo: 5 }, { who: 'someone', status: 'INVITED', direct: true, hoursAgo: 3 }],
  },
  {
    by: 6, bloodGroup: 'A+', units: 1, urgency: 'ROUTINE', reason: 'CANCER', inDays: 6, postedHoursAgo: 7,
    hospital: 'Rehman Medical Centre', city: 'Islamabad',
  },
  {
    by: 2, bloodGroup: 'O+', units: 2, urgency: 'URGENT', reason: 'SURGERY', inDays: 1, postedHoursAgo: 5,
    hospital: 'City General Hospital', city: 'Lahore',
    offers: [{ who: 'someone', status: 'DONATED', hoursAgo: 3 }, { who: 'someone', status: 'OFFERED', hoursAgo: 2 }],
  },
  // Person 1 asked the demo donor directly: sign in as donor@pcbb.test to
  // answer it, or as person1@pcbb.test to see the side of the person asking.
  {
    by: 1, bloodGroup: 'B+', units: 2, urgency: 'URGENT', reason: 'SURGERY', inDays: 2, postedHoursAgo: 4,
    hospital: 'Rehman Medical Centre', city: 'Islamabad', note: 'Ward 4, second floor. Phone me when you reach the gate.',
    offers: [{ who: 'someone', status: 'OFFERED', hoursAgo: 3 }, { who: 'demo', status: 'INVITED', direct: true, hoursAgo: 1 }],
  },
  {
    by: 'rehman', bloodGroup: 'O-', units: 2, urgency: 'URGENT', reason: 'CHILDBIRTH', inDays: 1, postedHoursAgo: 2,
    note: 'Labour ward reception, any time.',
  },
  {
    by: 9, bloodGroup: 'O+', units: 3, urgency: 'EMERGENCY', reason: 'TRAUMA', inDays: 0, postedHoursAgo: 1,
    hospital: 'Lakeside Medical Centre', city: 'Faisalabad',
    offers: [{ who: 'someone', status: 'OFFERED', hoursAgo: 0.7 }, { who: 'someone', status: 'OFFERED', hoursAgo: 0.4 }],
  },
  // The hospital asked the blood bank for this patient, and asks the public too.
  {
    by: 'city', bloodGroup: 'AB-', units: 3, urgency: 'EMERGENCY', reason: 'TRAUMA', inDays: 0, postedHoursAgo: 0.3,
    patientRef: 'MR-2026-00480', note: 'Emergency department. Say you came for the PCBB appeal.',
    offers: [{ who: 'someone', status: 'OFFERED', hoursAgo: 0.1 }],
  },
];

/** Gives the last demo donors an account, and returns them in order (person 1 first). */
async function demoPeople(prisma: PrismaClient, citizens: Citizen[], passwordHash: string): Promise<(Person | null)[]> {
  const people: (Person | null)[] = [];
  for (const [index, citizen] of citizens.slice(-PEOPLE).entries()) {
    const n = index + 1;
    const email = `person${n}@pcbb.test`;
    const cnicHash = cnicFingerprint(citizen.cnic);
    const donor = await prisma.donor.findUnique({ where: { cnicHash } });
    let user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      // One CNIC holds one account. If a visitor already signed up as this
      // citizen, the record is theirs: leave it alone.
      const taken = await prisma.user.findUnique({ where: { cnicHash }, select: { id: true } });
      if (!donor || donor.userId || taken) {
        people.push(null);
        continue;
      }
      user = await prisma.user.create({
        data: {
          email, fullName: citizen.fullName, role: 'DONOR', passwordHash,
          cnicHash, cnicEnc: encrypt(citizen.cnic, 'user.cnic'), nadraVerifiedAt: new Date(),
        },
      });
      // Three in four say they are open to requests sent straight to them.
      donor.openToRequests = n % 4 !== 0;
      await prisma.donor.update({ where: { id: donor.id }, data: { userId: user.id, openToRequests: donor.openToRequests } });
    } else if (!donor || donor.userId !== user.id) {
      people.push(null);
      continue;
    }
    people.push({
      userId: user.id, donorId: donor.id, bloodGroup: donor.bloodGroup, name: citizen.fullName,
      phone: decrypt(donor.phoneEnc, 'donor.phone'), open: donor.openToRequests,
    });
  }
  return people;
}

/** Adds the demo appeals. `citizens` are the people the seed registered as donors, in the same order. */
export async function seedAppeals(prisma: PrismaClient, citizens: Citizen[], passwordHash: string): Promise<{ people: number; appeals: number }> {
  // The demo appeals are added once. Any appeal means this database already
  // has them, or is in real use: leave it alone.
  if ((await prisma.appeal.count()) > 0) return { people: 0, appeals: 0 };

  const today = bankToday();
  const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * HOUR_MS);
  const people = await demoPeople(prisma, citizens, passwordHash);
  const bank = await prisma.user.findUniqueOrThrow({ where: { email: 'bank@pcbb.test' } });

  // The demo donor, when that account is linked to a donor record.
  const demoUser = await prisma.user.findUnique({ where: { email: 'donor@pcbb.test' } });
  const demoRecord = demoUser?.nadraVerifiedAt ? await prisma.donor.findFirst({ where: { userId: demoUser.id } }) : null;
  const demo: Person | null = demoUser && demoRecord
    ? { userId: demoUser.id, donorId: demoRecord.id, bloodGroup: demoRecord.bloodGroup, name: demoUser.fullName, phone: decrypt(demoRecord.phoneEnc, 'donor.phone'), open: true }
    : null;
  if (demoRecord) await prisma.donor.update({ where: { id: demoRecord.id }, data: { openToRequests: true } });

  const desks = {
    city: await prisma.user.findUnique({ where: { email: 'hospital@pcbb.test' }, include: { hospital: true } }),
    rehman: await prisma.user.findUnique({ where: { email: 'hospital2@pcbb.test' }, include: { hospital: true } }),
  };
  const deskPhone = { city: '042-5550142', rehman: '051-5550187' };

  // How many offers each donor still has standing, so that nobody in the
  // demo breaks the limit a real donor is held to.
  const standing = new Map<string, number>();
  let next = 0;
  /**
   * The next demo person who could give to this blood group and is not part
   * of the appeal yet. Only a donor who agreed to it can be asked directly.
   */
  const someoneFor = (bloodGroup: string, taken: Set<string>, direct: boolean): Person | null => {
    for (let step = 0; step < people.length; step++) {
      const person = people[(next + step) % people.length];
      if (!person?.bloodGroup || taken.has(person.userId) || (direct && !person.open)) continue;
      if (!isBloodGroup(person.bloodGroup) || !isBloodGroup(bloodGroup) || !canGiveTo(person.bloodGroup, bloodGroup)) continue;
      if ((standing.get(person.donorId) ?? 0) >= MAX_OPEN_OFFERS_PER_DONOR) continue;
      next = (next + step + 1) % people.length;
      return person;
    }
    return null;
  };

  let made = 0;
  for (const appeal of DEMO_APPEALS) {
    // Who posts it, and what a donor who offers is told.
    let postedById: string;
    let hospitalId: string | null = null;
    let hospitalName = appeal.hospital ?? '';
    let city = appeal.city ?? '';
    let contact: { name: string; phone: string };
    if (appeal.by === 'city' || appeal.by === 'rehman') {
      const desk = desks[appeal.by];
      if (!desk?.hospital) continue;
      postedById = desk.id;
      hospitalId = desk.hospital.id;
      hospitalName = desk.hospital.name;
      city = desk.hospital.city;
      contact = { name: 'Blood desk', phone: deskPhone[appeal.by] };
    } else {
      const person = appeal.by === 'demo' ? demo : people[appeal.by - 1];
      if (!person) continue;
      postedById = person.userId;
      contact = { name: person.name, phone: person.phone };
    }

    // The hospital request this appeal goes with, if it is still there and has no appeal yet.
    const request = appeal.patientRef && hospitalId
      ? await prisma.bloodRequest.findFirst({ where: { hospitalId, patientRef: appeal.patientRef, appeal: null }, select: { id: true } })
      : null;

    const taken = new Set([postedById]);
    const offers: { donorId: string; userId: string; status: OfferStatus; direct: boolean; createdAt: Date }[] = [];
    for (const offer of appeal.offers ?? []) {
      const person = offer.who === 'demo' ? demo : someoneFor(appeal.bloodGroup, taken, offer.direct ?? false);
      if (!person || taken.has(person.userId)) continue;
      taken.add(person.userId);
      if (offer.status === 'OFFERED' && appeal.inDays >= 0) standing.set(person.donorId, (standing.get(person.donorId) ?? 0) + 1);
      offers.push({ donorId: person.donorId, userId: person.userId, status: offer.status, direct: offer.direct ?? false, createdAt: at(offer.hoursAgo) });
    }
    // People who reported it: accounts that are not part of it, taken from the end of the list.
    const reporters = people.filter((person): person is Person => !!person && !taken.has(person.userId)).reverse();

    await prisma.appeal.create({
      data: {
        postedById, hospitalId, requestId: request?.id ?? null,
        bloodGroup: appeal.bloodGroup, unitsNeeded: appeal.units, urgency: appeal.urgency, reason: appeal.reason,
        neededBy: addDays(today, appeal.inDays), hospitalName, city,
        ...sealContact({ ...contact, note: appeal.note ?? null }),
        status: appeal.status ?? 'OPEN',
        closedAt: appeal.endedHoursAgo !== undefined ? at(appeal.endedHoursAgo) : null,
        removeNote: appeal.removeNote ?? null,
        removedById: appeal.status === 'REMOVED' ? bank.id : null,
        createdAt: at(appeal.postedHoursAgo),
        offers: { create: offers },
        reports: {
          create: (appeal.reports ?? []).flatMap((report, k) => {
            const reporter = reporters[k];
            return reporter
              ? [{ userId: reporter.userId, reason: report.reason, note: report.note ?? null, createdAt: at(Math.max(appeal.postedHoursAgo - 2 - k, 0.2)) }]
              : [];
          }),
        },
      },
    });
    made++;
  }
  return { people: people.filter(Boolean).length, appeals: made };
}
