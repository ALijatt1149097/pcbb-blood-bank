// Fills an empty database with demo data: hospitals, one account per role,
// donors taken from the simulated ID service's citizens, a donation history
// for them, (in seed-supply.ts) blood stock and hospital requests, and (in
// seed-matching.ts) donor alerts, thalassaemia care plans and a family
// circle, and (in seed-outreach.ts) blood drives and the history the forecast
// learns from. All of it is fake. Running it twice does no harm: whatever already exists is
// left alone.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { PrismaClient, type Role } from '@prisma/client';
import { newDonorData } from './lib/donorRecord.js';
import type { Citizen } from './lib/nadra.js';
import { cnicFingerprint, encrypt } from './lib/pii.js';
import { ageOn, DONOR_MIN_AGE, isDonorAge } from './lib/rules.js';
import { seedAppeals } from './seed-appeals.js';
import { seedCare } from './seed-care.js';
import { seedCommunity } from './seed-community.js';
import { seedMatching } from './seed-matching.js';
import { seedOutreach } from './seed-outreach.js';
import { seedPayments } from './seed-payments.js';
import { seedSupply } from './seed-supply.js';
import { seedVisits } from './seed-visits.js';

const prisma = new PrismaClient();
const here = dirname(fileURLToPath(import.meta.url));
const DAY_MS = 24 * 3600 * 1000;

const password = process.env.SEED_PASSWORD;
if (!password || password.length < 10) {
  throw new Error('Set SEED_PASSWORD (10+ characters) in .env before seeding.');
}

// Rough real-world share of each blood group, so the demo data looks natural.
const groupWeights: [string, number][] = [
  ['O+', 30], ['B+', 28], ['A+', 22], ['AB+', 8], ['O-', 5], ['B-', 3], ['A-', 3], ['AB-', 1],
];
function bloodGroupFor(index: number): string {
  let n = (index * 37) % 100;
  for (const [group, weight] of groupWeights) {
    if (n < weight) return group;
    n -= weight;
  }
  return 'O+';
}
const phoneFor = (i: number): string =>
  `03${String(10 + (i % 40)).padStart(2, '0')}-${String(1000000 + ((i * 7919) % 8999999)).padStart(7, '0')}`;

async function main() {
  const hospitals = [
    { name: 'City General Hospital', city: 'Lahore' },
    { name: 'Rehman Medical Centre', city: 'Islamabad' },
    { name: 'Seaview Teaching Hospital', city: 'Karachi' },
  ];
  for (const h of hospitals) {
    await prisma.hospital.upsert({ where: { name: h.name }, update: {}, create: h });
  }
  const city = await prisma.hospital.findUniqueOrThrow({ where: { name: 'City General Hospital' } });
  const rehman = await prisma.hospital.findUniqueOrThrow({ where: { name: 'Rehman Medical Centre' } });
  const seaview = await prisma.hospital.findUniqueOrThrow({ where: { name: 'Seaview Teaching Hospital' } });

  const passwordHash = await bcrypt.hash(password!, 12);
  const users: { email: string; fullName: string; role: Role; hospitalId?: string }[] = [
    { email: 'admin@pcbb.test', fullName: 'Demo Admin', role: 'SUPER_ADMIN' },
    { email: 'bank@pcbb.test', fullName: 'Demo Bank Staff', role: 'BANK_STAFF' },
    { email: 'lab@pcbb.test', fullName: 'Demo Lab Technician', role: 'LAB_TECH' },
    { email: 'hospital@pcbb.test', fullName: 'Demo Hospital Staff', role: 'HOSPITAL_STAFF', hospitalId: city.id },
    // A second hospital, to show that one hospital cannot see another's requests.
    { email: 'hospital2@pcbb.test', fullName: 'Demo Hospital Staff (Rehman)', role: 'HOSPITAL_STAFF', hospitalId: rehman.id },
    // A third, so every demo hospital has someone who can register its thalassaemia patients.
    { email: 'hospital3@pcbb.test', fullName: 'Demo Hospital Staff (Seaview)', role: 'HOSPITAL_STAFF', hospitalId: seaview.id },
    { email: 'donor@pcbb.test', fullName: 'Demo Donor', role: 'DONOR' },
    { email: 'auditor@pcbb.test', fullName: 'Demo Auditor', role: 'AUDITOR' },
  ];
  for (const u of users) {
    await prisma.user.upsert({ where: { email: u.email }, update: {}, create: { ...u, passwordHash } });
  }
  const bank = await prisma.user.findUniqueOrThrow({ where: { email: 'bank@pcbb.test' } });

  // Register the first 300 eligible citizens as donors. The rest stay
  // unregistered, so there are CNICs left to try the "create an account" and
  // "register donor" screens with.
  const file = join(here, '..', '..', '..', 'services', 'fake-nadra', 'data', 'citizens.json');
  const citizens: Citizen[] = JSON.parse(readFileSync(process.env.CITIZENS_FILE ?? file, 'utf8'));
  const usable = citizens.filter((c) => (c.status ?? 'ACTIVE') === 'ACTIVE' && isDonorAge(c.dateOfBirth));
  const chosen = usable.slice(0, 300);
  const result = await prisma.donor.createMany({
    data: chosen.map((c, i) => ({ ...newDonorData(c, phoneFor(i), bloodGroupFor(i)), createdById: bank.id })),
    skipDuplicates: true,
  });

  // The demo donor account belongs to the next citizen on the list, as if
  // that person had created the account themselves.
  const demoCitizen = usable[300];
  const demoDonor = await prisma.user.findUniqueOrThrow({ where: { email: 'donor@pcbb.test' } });
  const demoHash = demoCitizen ? cnicFingerprint(demoCitizen.cnic) : null;
  // One CNIC holds one account. If a visitor already created an account as
  // this citizen, the demo donor stays as it is.
  const takenBy = demoHash ? await prisma.user.findUnique({ where: { cnicHash: demoHash }, select: { id: true } }) : null;
  if (demoCitizen && demoHash && !demoDonor.cnicHash && !takenBy) {
    const cnicHash = demoHash;
    await prisma.user.update({
      where: { id: demoDonor.id },
      data: {
        fullName: demoCitizen.fullName,
        cnicHash,
        cnicEnc: encrypt(demoCitizen.cnic, 'user.cnic'),
        nadraVerifiedAt: new Date(),
      },
    });
    await prisma.donor.upsert({
      where: { cnicHash },
      update: { userId: demoDonor.id },
      create: { ...newDonorData(demoCitizen, phoneFor(300), 'B+'), userId: demoDonor.id },
    });
  }

  // A made-up donation history: none to four donations per donor, at least
  // 100 days apart, never before the donor's 18th birthday. Only donors with
  // no donations at all get one, so running the seed again adds nothing twice
  // and never touches a donor whose donations were recorded by hand.
  let donationCount = 0;
  {
    const places = ['PCBB Central Blood Bank', 'City General Hospital', 'Rehman Medical Centre', 'Seaview Teaching Hospital', 'University blood camp'];
    const donors = await prisma.donor.findMany({
      where: {
        cnicHash: { in: [...chosen, ...(demoCitizen ? [demoCitizen] : [])].map((c) => cnicFingerprint(c.cnic)) },
        donations: { none: {} },
      },
      select: { id: true, cnicHash: true },
    });
    const idByHash = new Map(donors.map((d) => [d.cnicHash, d.id]));
    const today = new Date(new Date().toISOString().slice(0, 10)).getTime();
    const donations: { donorId: string; donatedAt: Date; volumeMl: number; hemoglobin: number; location: string; recordedById: string }[] = [];
    const lastDonation = new Map<string, Date>();

    [...chosen, ...(demoCitizen ? [demoCitizen] : [])].forEach((citizen, i) => {
      const donorId = idByHash.get(cnicFingerprint(citizen.cnic));
      if (!donorId) return;
      const howMany = citizen === demoCitizen ? 3 : i % 5;
      let when = today - (20 + ((i * 13) % 380)) * DAY_MS;
      for (let k = 0; k < howMany; k++) {
        const date = new Date(when);
        if (ageOn(citizen.dateOfBirth, date) < DONOR_MIN_AGE) break;
        donations.push({
          donorId,
          donatedAt: date,
          volumeMl: [450, 450, 450, 500, 350][(i + k) % 5]!,
          hemoglobin: (125 + ((i * 7 + k * 3) % 45)) / 10,
          location: places[(i + k) % places.length]!,
          recordedById: bank.id,
        });
        if (k === 0) lastDonation.set(donorId, date);
        when -= (100 + ((i * 7 + k * 31) % 120)) * DAY_MS;
      }
    });
    // Oldest first, so the bag numbers rise with the dates.
    donations.sort((a, b) => a.donatedAt.getTime() - b.donatedAt.getTime());
    donationCount = (await prisma.donation.createMany({ data: donations })).count;
    await prisma.$transaction(
      [...lastDonation].map(([id, date]) => prisma.donor.update({ where: { id }, data: { lastDonationAt: date } })),
    );
  }

  // Blood stock and hospital requests, built on the donors above.
  const supply = await seedSupply(prisma, chosen);
  // Partner fruit shops, thank-you gifts and donor rides, built on the donations above.
  const care = await seedCare(prisma, { passwordHash });
  // Appointments, built on the donors and their donations.
  const diary = await seedVisits(prisma, chosen, demoCitizen);
  // Blood drives, four weeks of blood sent to hospitals, and a centre for every bag.
  const outreach = await seedOutreach(prisma, chosen);
  // Paid processing fees for the requests delivered so far, except the newest of each hospital.
  const fees = await seedPayments(prisma);
  // Universities, invited friends and "reached a hospital" updates, built on both.
  const community = await seedCommunity(prisma, chosen, demoCitizen);

  // Public appeals for donors, and accounts for a few donors so that there
  // are people to offer. After the requests: one appeal goes with a request.
  const appeals = await seedAppeals(prisma, chosen, passwordHash);
  // Regular donors, thalassaemia care plans, donor alerts and a family circle, built on both.
  const matching = await seedMatching(prisma, chosen);

  console.log(
    `Seeded ${hospitals.length} hospitals, ${users.length} users, ${result.count} new donors, ${donationCount} new donations, ` +
      `${supply.bags} new blood bags, ${supply.requests} new hospital requests, ${diary.visits} new appointments, ` +
      `${outreach.drives} new blood drives with ${outreach.signups} sign-ups, ` +
      `${outreach.history} bags of earlier use, ${outreach.moved} bags shared out to other centres, ${fees.payments} new payments, ` +
      `${community.members} donors in a university, ${community.friends} invited friends, ${community.reached} donations that reached a hospital, ` +
      `${appeals.people} demo people with an account, ${appeals.appeals} new public appeals, ` +
      `${care.shops} new partner shops, ${care.gifts} new gifts, ${care.rides} new rides, ` +
      `${matching.regularDonors} regular donors, ${matching.plans} care plans, ${matching.alerts} donor alerts, ${matching.family} family circle entries.`,
  );
}

main().finally(() => prisma.$disconnect());
