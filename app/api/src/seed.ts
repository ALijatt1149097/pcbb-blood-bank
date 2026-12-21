// Fills an empty database with demo data: hospitals, one account per role,
// and donors taken from the simulated ID service's citizens. All of it is fake.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { PrismaClient, type Role } from '@prisma/client';

const prisma = new PrismaClient();
const here = dirname(fileURLToPath(import.meta.url));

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

  const passwordHash = await bcrypt.hash(password!, 12);
  const users: { email: string; fullName: string; role: Role; hospitalId?: string }[] = [
    { email: 'admin@pcbb.test', fullName: 'Demo Admin', role: 'SUPER_ADMIN' },
    { email: 'bank@pcbb.test', fullName: 'Demo Bank Staff', role: 'BANK_STAFF' },
    { email: 'lab@pcbb.test', fullName: 'Demo Lab Technician', role: 'LAB_TECH' },
    { email: 'hospital@pcbb.test', fullName: 'Demo Hospital Staff', role: 'HOSPITAL_STAFF', hospitalId: city.id },
    { email: 'donor@pcbb.test', fullName: 'Demo Donor', role: 'DONOR' },
    { email: 'auditor@pcbb.test', fullName: 'Demo Auditor', role: 'AUDITOR' },
  ];
  for (const u of users) {
    await prisma.user.upsert({ where: { email: u.email }, update: {}, create: { ...u, passwordHash } });
  }
  const bank = await prisma.user.findUniqueOrThrow({ where: { email: 'bank@pcbb.test' } });

  // Register the first 300 adult citizens as donors. The rest stay unregistered
  // so there are CNICs left to try the "register donor" screen with.
  const file = join(here, '..', '..', '..', 'services', 'fake-nadra', 'data', 'citizens.json');
  const citizens: any[] = JSON.parse(readFileSync(process.env.CITIZENS_FILE ?? file, 'utf8'));
  const now = Date.now();
  const adults = citizens.filter((c) => {
    const age = (now - Date.parse(c.dateOfBirth)) / (365.25 * 24 * 3600 * 1000);
    return age >= 18 && age <= 65;
  });
  const donors = adults.slice(0, 300).map((c, i) => ({
    cnic: c.cnic,
    fullName: c.fullName,
    fatherName: c.fatherName,
    gender: c.gender,
    dateOfBirth: new Date(c.dateOfBirth),
    city: c.city,
    address: c.address,
    bloodGroup: bloodGroupFor(i),
    phone: `03${String(10 + (i % 40)).padStart(2, '0')}-${String(1000000 + ((i * 7919) % 8999999)).padStart(7, '0')}`,
    nadraVerified: true,
    createdById: bank.id,
  }));
  const result = await prisma.donor.createMany({ data: donors, skipDuplicates: true });

  console.log(`Seeded ${hospitals.length} hospitals, ${users.length} users, ${result.count} new donors.`);
}

main().finally(() => prisma.$disconnect());
