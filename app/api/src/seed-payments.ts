// Demo data for the simulated payments: most delivered requests are already
// paid for, and the newest one of each hospital is still due, so that the
// demo has something to pay.
import type { PrismaClient } from '@prisma/client';
import { feeFor } from './lib/payments.js';
import { TEST_CARDS } from './gateway/cards.js';

const HOUR_MS = 60 * 60 * 1000;

export async function seedPayments(prisma: PrismaClient): Promise<{ payments: number }> {
  // Added once. Any payment means the demo has them already, or is in use.
  if ((await prisma.payment.count()) > 0) return { payments: 0 };
  const delivered = await prisma.bloodRequest.findMany({
    where: { status: 'DELIVERED', unitsApproved: { gt: 0 } },
    orderBy: { createdAt: 'desc' },
    include: { events: { where: { kind: 'DELIVERED' }, orderBy: { createdAt: 'desc' }, take: 1 } },
  });
  const stillDue = new Set<string>();
  const paid = delivered.filter((request) => {
    if (stillDue.has(request.hospitalId)) return true;
    stillDue.add(request.hospitalId);
    return false;
  });
  // Oldest first, so that the receipt numbers follow the dates.
  const { count } = await prisma.payment.createMany({
    data: paid.reverse().map((request) => {
      const arrived = request.events[0]?.createdAt ?? request.createdAt;
      const at = new Date(Math.min(arrived.getTime() + 3 * HOUR_MS, Date.now()));
      return {
        requestId: request.id, startedById: request.requestedById, amountRupees: feeFor(request), status: 'PAID' as const,
        paidFor: request.id, cardLast4: TEST_CARDS.accepted.slice(-4), createdAt: at, settledAt: at,
      };
    }),
  });
  return { payments: count };
}
