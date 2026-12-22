// Shared set-up for the tests of alerts, the family circle and care plans:
// a quick way to make a real donor (with the personal details encrypted as
// in real use, because matching reads the date of birth), optionally with a
// sign-in of their own.
import bcrypt from 'bcryptjs';
import { addDays, bankToday } from '../lib/dates.js';
import { newDonorData } from '../lib/donorRecord.js';
import type { Citizen } from '../lib/nadra.js';
import { cnicFingerprint, encrypt } from '../lib/pii.js';
import { prisma } from '../lib/prisma.js';
import { PASSWORD } from './supply.js';

export const DONOR_PHONE = '0301-7654321';

let counter = 0;
let passwordHash: string | null = null;

export interface DonorOptions {
  name?: string;
  group?: string | null;
  city?: string;
  age?: number;
  /** How long ago the donor last gave blood. Leave out for someone who never has. */
  gaveDaysAgo?: number;
  /** Gives the donor a sign-in with this email and the shared test password. */
  email?: string;
  alerts?: boolean;
  regular?: boolean;
}

/** Makes one donor. Without options: a 30-year-old O+ donor in Lahore who has never given and has no account. */
export async function makeDonor(options: DonorOptions = {}) {
  const n = ++counter;
  const { group = 'O+', city = 'Lahore', age = 30 } = options;
  const citizen: Citizen = {
    cnic: `35201-${String(1000000 + n)}-${n % 10}`,
    fullName: options.name ?? `Donor ${n}`,
    fatherName: 'Test Father',
    gender: n % 2 ? 'F' : 'M',
    dateOfBirth: `${new Date().getUTCFullYear() - age}-01-15`,
    city,
    address: `House ${n}, Street 1, ${city}`,
  };
  let userId: string | undefined;
  if (options.email) {
    passwordHash ??= await bcrypt.hash(PASSWORD, 4);
    const user = await prisma.user.create({
      data: {
        email: options.email, fullName: citizen.fullName, role: 'DONOR', passwordHash,
        cnicHash: cnicFingerprint(citizen.cnic), cnicEnc: encrypt(citizen.cnic, 'user.cnic'), nadraVerifiedAt: new Date(),
      },
    });
    userId = user.id;
  }
  const donor = await prisma.donor.create({
    data: {
      ...newDonorData(citizen, DONOR_PHONE, group),
      userId,
      lastDonationAt: options.gaveDaysAgo === undefined ? null : addDays(bankToday(), -options.gaveDaysAgo),
    },
  });
  if (options.alerts !== undefined || options.regular !== undefined) {
    await prisma.donorPreference.create({
      data: { donorId: donor.id, emergencyAlerts: options.alerts ?? true, regularDonor: options.regular ?? false },
    });
  }
  return { ...donor, cnic: citizen.cnic };
}

/** Removes the donors and donor accounts a test made, and leaves staff and hospitals alone. */
export async function emptyDonors(): Promise<void> {
  await prisma.auditLog.deleteMany();
  await prisma.donor.deleteMany();
  await prisma.user.deleteMany({ where: { role: 'DONOR', email: { not: 'donor@test.local' } } });
}

/**
 * Signs a donor in and returns a client that keeps the session. Unlike
 * sessions() in supply.ts nothing is kept between tests, because these
 * tests make their donor accounts anew each time.
 */
export async function donorSession(app: import('express').Express, email: string) {
  const { default: request } = await import('supertest');
  const { freshAddress } = await import('./supply.js');
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').set('X-Forwarded-For', freshAddress()).send({ email, password: PASSWORD });
  if (res.status !== 200) throw new Error(`Could not sign in as ${email}: ${res.status}`);
  return agent;
}
