// Shared set-up for the stock and hospital request tests: one account per
// role, two hospitals, and a quick way to put a bag of blood on the shelf.
import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import type { Role, UnitStatus } from '@prisma/client';
import request from 'supertest';
import { addDays, bankToday } from '../lib/dates.js';
import { prisma } from '../lib/prisma.js';
import { newUnitData, sealScreening } from '../lib/stock.js';

export const PASSWORD = 'Correct-Horse-42';

const ACCOUNTS: { email: string; role: Role; hospital?: 'A' | 'B' }[] = [
  { email: 'admin@test.local', role: 'SUPER_ADMIN' },
  { email: 'bank@test.local', role: 'BANK_STAFF' },
  { email: 'bank2@test.local', role: 'BANK_STAFF' },
  { email: 'lab@test.local', role: 'LAB_TECH' },
  { email: 'auditor@test.local', role: 'AUDITOR' },
  { email: 'donor@test.local', role: 'DONOR' },
  { email: 'ward-a@test.local', role: 'HOSPITAL_STAFF', hospital: 'A' },
  { email: 'ward-b@test.local', role: 'HOSPITAL_STAFF', hospital: 'B' },
  // A hospital account that was never linked to a hospital.
  { email: 'ward-none@test.local', role: 'HOSPITAL_STAFF' },
];

/** Creates the two hospitals and one account per role. Call it on an empty database. */
export async function makeStaff() {
  const a = await prisma.hospital.create({ data: { name: 'Hospital A', city: 'Lahore' } });
  const b = await prisma.hospital.create({ data: { name: 'Hospital B', city: 'Karachi' } });
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  await prisma.user.createMany({
    data: ACCOUNTS.map(({ email, role, hospital }) => ({
      email, role, passwordHash, fullName: email.split('@')[0]!,
      hospitalId: hospital === 'A' ? a.id : hospital === 'B' ? b.id : null,
    })),
  });
  return { a, b };
}

// Each call arrives from its own made-up address (as our proxy would report
// it), so the per-address limits on signing in and on new requests do not
// get in the way of what a test is checking.
let addressCounter = 0;
export const freshAddress = () => `10.9.${(addressCounter >> 8) & 255}.${addressCounter++ & 255}`;

/** Returns a function that signs an account in once and then reuses that session. */
export function sessions(app: Express) {
  const kept = new Map<string, ReturnType<typeof request.agent>>();
  return async (email: string) => {
    const existing = kept.get(email);
    if (existing) return existing;
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/login').set('X-Forwarded-For', freshAddress()).send({ email, password: PASSWORD });
    if (res.status !== 200) throw new Error(`Could not sign in as ${email}: ${res.status}`);
    kept.set(email, agent);
    return agent;
  };
}

let donorCounter = 0;

/**
 * Puts one bag on the shelf, with the donor and donation behind it.
 * `daysOld` is how long ago the blood was given. The personal details that
 * would be encrypted in real use are placeholders: these tests never read them.
 */
export async function makeBag({ group = 'O+', daysOld = 1, status = 'AVAILABLE' as UnitStatus } = {}) {
  const n = ++donorCounter;
  const donor = await prisma.donor.create({
    data: {
      cnicHash: `supply-test-${n}`, cnicEnc: 'x', fullName: `Donor Number ${n}`, fatherNameEnc: 'x', dateOfBirthEnc: 'x',
      gender: 'F', bloodGroup: group, phoneEnc: 'x', city: 'Lahore', addressEnc: 'x',
    },
  });
  const donation = await prisma.donation.create({
    data: { donorId: donor.id, donatedAt: addDays(bankToday(), -daysOld), volumeMl: 450, location: 'Test' },
  });
  const tested = status === 'QUARANTINE' ? {} : { testedAt: new Date(), screeningEnc: sealScreening([]) };
  return prisma.bloodUnit.create({ data: { ...newUnitData(donation, group), status, ...tested } });
}

/** Results for the five tests, all clear unless a test is named as having reacted. */
export const results = (...reactive: string[]) =>
  Object.fromEntries(['HIV', 'HBV', 'HCV', 'SYPHILIS', 'MALARIA'].map((test) => [test, reactive.includes(test) ? 'REACTIVE' : 'NON_REACTIVE']));
