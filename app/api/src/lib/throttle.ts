// Slows down guessing of someone's card details.
//
// The limit per internet address (see the rate limiters in the routes) stops
// one computer from hammering the API. It does not stop an attacker who
// spreads the guesses over many addresses. So failed identity checks are
// also counted per CNIC, in the database: after 5 in an hour, checks for
// that CNIC are refused until the hour has passed.
//
// The price: someone could lock a person out for an hour on purpose by
// entering wrong details for their CNIC. That is the usual trade-off of any
// lockout, and an hour's delay is a far smaller harm than a stolen account.
import { prisma } from './prisma.js';

const WINDOW_MS = 60 * 60 * 1000;
export const MAX_FAILED_CHECKS = 5;

export async function tooManyFailedChecks(cnicHash: string): Promise<boolean> {
  const recent = await prisma.failedIdentityCheck.count({
    where: { cnicHash, createdAt: { gt: new Date(Date.now() - WINDOW_MS) } },
  });
  return recent >= MAX_FAILED_CHECKS;
}

export async function recordFailedCheck(cnicHash: string): Promise<void> {
  await prisma.failedIdentityCheck.create({ data: { cnicHash } });
  // Housekeeping: rows older than a day are of no use any more.
  await prisma.failedIdentityCheck.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 24 * WINDOW_MS) } } });
}

export async function clearFailedChecks(cnicHash: string): Promise<void> {
  await prisma.failedIdentityCheck.deleteMany({ where: { cnicHash } });
}
