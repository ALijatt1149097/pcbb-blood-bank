// The SIMULATED payment of the processing fee for a delivered request.
//
//   1. The hospital presses "Pay". We work out the amount, note a PENDING
//      payment and ask the gateway for a payment page.
//   2. The browser goes to that page. The test card is typed there, not here:
//      PCBB never receives a card number.
//   3. The gateway tells us the outcome in a signed message (the webhook).
//      Only that message can mark a payment as paid. What the browser says,
//      or which address it opens, proves nothing.
//   4. The browser comes back and reads the payment, with its receipt.
import { Router, type Request } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { config } from '../config.js';
import { audit } from '../lib/audit.js';
import { firstProblem, handle, limiter, Refusal } from '../lib/http.js';
import { FEE_PER_BAG_RUPEES, feeFor, receiptNumberOf } from '../lib/payments.js';
import { openSession } from '../lib/payments-client.js';
import { signatureIsGood } from '../lib/payments-signature.js';
import { prisma } from '../lib/prisma.js';
import { requestNumberOf } from '../lib/stock.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const paymentsRouter = Router();
paymentsRouter.use(requireAuth);

const canSee = requireRole('SUPER_ADMIN', 'BANK_STAFF', 'AUDITOR', 'HOSPITAL_STAFF');

function ownHospital(req: Request): string {
  if (!req.user!.hospitalId) throw new Refusal(403, 'Your account is not linked to a hospital. Ask the administrator');
  return req.user!.hospitalId;
}

/** Hospital staff reach the requests, and so the payments, of their own hospital only. */
const requestsOf = (req: Request): Prisma.BloodRequestWhereInput =>
  req.user!.role === 'HOSPITAL_STAFF' ? { hospitalId: ownHospital(req) } : {};

const include = {
  startedBy: { select: { fullName: true } },
  request: { include: { hospital: { select: { name: true, city: true } } } },
} satisfies Prisma.PaymentInclude;

type Row = Prisma.PaymentGetPayload<{ include: typeof include }>;

const paymentView = (row: Row) => ({
  id: row.id,
  status: row.status,
  amountRupees: row.amountRupees,
  // Only money that arrived gets a receipt number.
  receiptNumber: row.status === 'PAID' ? receiptNumberOf(row) : null,
  cardLast4: row.cardLast4,
  createdAt: row.createdAt,
  settledAt: row.settledAt,
  startedBy: row.startedBy.fullName,
  request: {
    id: row.request.id,
    number: requestNumberOf(row.request),
    hospital: row.request.hospital.name,
    hospitalCity: row.request.hospital.city,
    bloodGroup: row.request.bloodGroup,
    bags: row.request.unitsApproved ?? 0,
  },
});

const PAGE_SIZE = 20;
const listSchema = z.object({ page: z.coerce.number().int().min(1).default(1) });

// What is still to be paid, and the payments made. The due list is the work
// to do, so it is sent whole (up to a sensible number); receipts come in pages.
paymentsRouter.get('/', canSee, handle(async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid list options' });
    return;
  }
  const { page } = parsed.data;
  const scope = requestsOf(req);
  const unpaid: Prisma.BloodRequestWhereInput = { ...scope, status: 'DELIVERED', payments: { none: { status: 'PAID' } } };
  const paid: Prisma.PaymentWhereInput = { status: 'PAID', request: scope };
  const [due, dueSums, rows, paidSums] = await Promise.all([
    prisma.bloodRequest.findMany({
      where: unpaid, orderBy: { createdAt: 'asc' }, take: 100, include: { hospital: { select: { name: true, city: true } } },
    }),
    prisma.bloodRequest.aggregate({ where: unpaid, _sum: { unitsApproved: true }, _count: true }),
    prisma.payment.findMany({ where: paid, orderBy: [{ settledAt: 'desc' }, { serial: 'desc' }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, include }),
    prisma.payment.aggregate({ where: paid, _sum: { amountRupees: true }, _count: true }),
  ]);
  res.json({
    feePerBagRupees: FEE_PER_BAG_RUPEES,
    canPay: req.user!.role === 'HOSPITAL_STAFF',
    due: due.map((row) => ({
      requestId: row.id, number: requestNumberOf(row), hospital: row.hospital.name, hospitalCity: row.hospital.city,
      bloodGroup: row.bloodGroup, bags: row.unitsApproved ?? 0, amountRupees: feeFor(row),
    })),
    dueCount: dueSums._count,
    dueRupees: feeFor(dueSums._sum),
    paidRupees: paidSums._sum.amountRupees ?? 0,
    receipts: { total: paidSums._count, page, pageSize: PAGE_SIZE, items: rows.map(paymentView) },
  });
}));

paymentsRouter.get('/:id', canSee, handle(async (req, res) => {
  const row = await prisma.payment.findFirst({ where: { id: req.params.id, request: requestsOf(req) }, include });
  if (!row) throw new Refusal(404, 'Payment not found');
  res.json(paymentView(row));
}));

// ------------------------------------------------------------------ Paying

const startSchema = z.object({ requestId: z.string({ message: 'Choose the request to pay for' }).min(1).max(40) });
const startLimiter = limiter(20, 15, 'Too many payments started. Try again in a few minutes');

paymentsRouter.post('/', requireRole('HOSPITAL_STAFF'), startLimiter, handle(async (req, res) => {
  const parsed = startSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: firstProblem(parsed.error, 'Choose the request to pay for') });
    return;
  }
  const request = await prisma.bloodRequest.findFirst({
    where: { id: parsed.data.requestId, ...requestsOf(req) },
    include: { payments: { where: { status: 'PAID' }, select: { id: true } } },
  });
  if (!request) throw new Refusal(404, 'Request not found');
  if (request.status !== 'DELIVERED') throw new Refusal(409, 'The fee is due after the blood has been delivered');
  if (request.payments.length > 0) throw new Refusal(409, 'This request has already been paid for');

  // An attempt left open in another tab stops counting, so one request
  // never has two payment pages that both work.
  const payment = await prisma.$transaction(async (tx) => {
    await tx.payment.updateMany({ where: { requestId: request.id, status: 'PENDING' }, data: { status: 'CANCELLED', settledAt: new Date() } });
    return tx.payment.create({ data: { requestId: request.id, startedById: req.user!.id, amountRupees: feeFor(request) } });
  });

  let session;
  try {
    session = await openSession({
      reference: payment.id,
      amountRupees: payment.amountRupees,
      description: `Processing fee for ${requestNumberOf(request)}`,
    });
  } catch (error) {
    console.error(error);
    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'CANCELLED', settledAt: new Date() } });
    throw new Refusal(502, 'The payment service is not answering. Try again shortly');
  }
  await prisma.payment.update({ where: { id: payment.id }, data: { session: session.id } });
  await audit(req, 'PAYMENT_STARTED', 'Payment', payment.id, `Rs ${payment.amountRupees}`);
  res.status(201).json({ paymentId: payment.id, checkoutPath: session.checkoutPath });
}));

// ------------------------------------------------ The gateway's message to us

const messageSchema = z.object({
  type: z.enum(['payment.paid', 'payment.failed']),
  session: z.string().min(1).max(100),
  reference: z.string().min(1).max(40),
  amountRupees: z.number().int().positive(),
  cardLast4: z.string().regex(/^\d{4}$/),
});

/**
 * Called by the gateway, not by a person, so there is no sign-in. The
 * signature takes its place: without the shared secret nobody can write one,
 * and changing a single character of the body breaks it.
 *
 * Sending the same message twice changes nothing: only a PENDING payment can
 * move, and it moves once. The answer is still "fine", so the gateway stops
 * repeating itself.
 */
export const paymentWebhook = handle(async (req, res) => {
  const body = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  if (!signatureIsGood(config.pay.webhookSecret, body, req.get('x-pay-signature'))) {
    await audit(req, 'PAYMENT_MESSAGE_REFUSED', 'Payment', undefined, 'bad or old signature');
    throw new Refusal(401, 'Bad signature');
  }
  let content: unknown;
  try {
    content = JSON.parse(body);
  } catch {
    throw new Refusal(400, 'Not a message we understand');
  }
  const parsed = messageSchema.safeParse(content);
  if (!parsed.success) throw new Refusal(400, 'Not a message we understand');
  const message = parsed.data;

  const payment = await prisma.payment.findUnique({ where: { id: message.reference } });
  // Even a signed message must match what we asked for: this attempt, this amount.
  if (!payment || payment.session !== message.session || payment.amountRupees !== message.amountRupees) {
    await audit(req, 'PAYMENT_MESSAGE_REFUSED', 'Payment', payment?.id, 'does not match the payment');
    throw new Refusal(409, 'This message does not match a payment');
  }

  const paid = message.type === 'payment.paid';
  let moved = 0;
  try {
    const result = await prisma.payment.updateMany({
      where: { id: payment.id, status: 'PENDING' },
      data: {
        status: paid ? 'PAID' : 'FAILED', cardLast4: message.cardLast4, settledAt: new Date(),
        ...(paid ? { paidFor: payment.requestId } : {}),
      },
    });
    moved = result.count;
  } catch (error) {
    // The unique rule on paidFor: another attempt already paid for this request.
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
  }
  if (moved === 1) {
    await audit(req, paid ? 'PAYMENT_PAID' : 'PAYMENT_FAILED', 'Payment', payment.id, `Rs ${payment.amountRupees}, card ending ${message.cardLast4}`);
  }
  res.json({ received: true });
});
