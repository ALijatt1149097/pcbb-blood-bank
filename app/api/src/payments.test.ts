// Tests for the simulated payment. The gateway really runs here, on a port
// of its own, and its messages go to a really listening PCBB, so the whole
// round is tested: start, card page, signed message, receipt.
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const { createApp } = await import('./app.js');
const { config } = await import('./config.js');
const { createGateway } = await import('./gateway/app.js');
const { FEE_PER_BAG_RUPEES } = await import('./lib/payments.js');
const { signatureFor, signatureIsGood, SIGNATURE_SECONDS } = await import('./lib/payments-signature.js');
const { prisma } = await import('./lib/prisma.js');
const { bankToday } = await import('./lib/dates.js');
const { emptyDatabase, emptySupply } = await import('./test-support/db.js');
const { freshAddress, makeStaff, sessions } = await import('./test-support/supply.js');
const app = createApp();
const signIn = sessions(app);
const realFetch = globalThis.fetch;

let hospitals: Awaited<ReturnType<typeof makeStaff>>;
let pcbb: Server;
let gatewayServer: Server;
let gatewayUrl = '';
const secret = config.pay.webhookSecret;
const GOOD_CARD = { card: '4242 4242 4242 4242', expiry: '08/40', cvc: '123' };

beforeAll(async () => {
  await emptyDatabase();
  hospitals = await makeStaff();
  pcbb = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => pcbb.once('listening', resolve));
  const gateway = createGateway({
    apiKey: config.pay.apiKey, webhookSecret: secret, publicPath: '/fake-pay', retryDelays: [1],
    webhookUrl: `http://127.0.0.1:${(pcbb.address() as AddressInfo).port}/api/payments/webhook`,
  });
  gatewayServer = gateway.listen(0, '127.0.0.1');
  await new Promise((resolve) => gatewayServer.once('listening', resolve));
  gatewayUrl = `http://127.0.0.1:${(gatewayServer.address() as AddressInfo).port}`;
  // The API calls the address in its settings. Send that to the gateway above.
  vi.stubGlobal('fetch', (url: string | URL, init?: RequestInit) => realFetch(String(url).replace(config.pay.url, gatewayUrl), init));
});

beforeEach(async () => {
  await emptySupply();
  await prisma.auditLog.deleteMany();
});

afterAll(async () => {
  vi.unstubAllGlobals();
  pcbb.close();
  gatewayServer.close();
  await emptyDatabase();
  await prisma.$disconnect();
});

let counter = 0;
async function delivered({ hospital = 'a' as 'a' | 'b', bags = 2, status = 'DELIVERED' as 'DELIVERED' | 'DISPATCHED' } = {}) {
  const ward = await prisma.user.findUniqueOrThrow({ where: { email: `ward-${hospital}@test.local` } });
  return prisma.bloodRequest.create({
    data: {
      hospitalId: hospitals[hospital].id, requestedById: ward.id, patientRef: `MR-${++counter}`, bloodGroup: 'O+',
      unitsRequested: bags, unitsApproved: bags, urgency: 'ROUTINE', reason: 'SURGERY', neededBy: bankToday(), status,
    },
  });
}

const start = async (requestId: string, email = 'ward-a@test.local') =>
  (await signIn(email)).post('/api/payments').set('X-Forwarded-For', freshAddress()).send({ requestId });

const payPage = (checkoutPath: string) => checkoutPath.replace('/fake-pay', '');
const typeCard = (checkoutPath: string, card: object) => request(gatewayUrl).post(payPage(checkoutPath)).type('form').send(card);
const send = (body: string, signature: string) =>
  request(app).post('/api/payments/webhook').set('content-type', 'application/json').set('x-pay-signature', signature).send(body);
const paymentOf = (id: string) => prisma.payment.findUniqueOrThrow({ where: { id } });

describe('paying the fee of a delivered request', () => {
  it('goes from the bill to a receipt', async () => {
    const order = await delivered({ bags: 3 });
    const ward = await signIn('ward-a@test.local');
    const before = await ward.get('/api/payments');
    expect(before.body).toMatchObject({ dueCount: 1, dueRupees: 3 * FEE_PER_BAG_RUPEES, canPay: true, paidRupees: 0 });

    const started = await start(order.id);
    expect(started.status).toBe(201);
    const shown = await request(gatewayUrl).get(payPage(started.body.checkoutPath));
    expect(shown.text).toContain('Rs 4,500');
    expect(shown.text).toContain('No real money moves');

    const typed = await typeCard(started.body.checkoutPath, GOOD_CARD);
    expect(typed.status).toBe(303);
    expect(typed.headers.location).toBe(`/payments/${started.body.paymentId}`);

    const receipt = await ward.get(`/api/payments/${started.body.paymentId}`);
    expect(receipt.body).toMatchObject({ status: 'PAID', amountRupees: 4500, cardLast4: '4242', startedBy: 'ward-a' });
    expect(receipt.body.receiptNumber).toMatch(/^RCT-\d{4}-\d{6}$/);
    const after = await ward.get('/api/payments');
    expect(after.body).toMatchObject({ dueCount: 0, dueRupees: 0, paidRupees: 4500 });
    expect(after.body.receipts.items).toHaveLength(1);

    const asked = await ward.get(`/api/requests/${order.id}`);
    expect(asked.body.fee).toEqual({ amountRupees: 4500, paymentId: started.body.paymentId });
    expect(asked.body.can.pay).toBe(false);
  });

  it('keeps no card number, in the payment or in the activity log', async () => {
    const started = await start((await delivered()).id);
    await typeCard(started.body.checkoutPath, GOOD_CARD);
    const everything = JSON.stringify([await prisma.payment.findMany(), await prisma.auditLog.findMany()]);
    expect(everything).toContain('4242');
    expect(everything).not.toContain('42424242');
  });

  it('records a declined card and lets the hospital try again', async () => {
    const order = await delivered();
    const first = await start(order.id);
    await typeCard(first.body.checkoutPath, { ...GOOD_CARD, card: '4000 0000 0000 0002' });
    expect(await paymentOf(first.body.paymentId)).toMatchObject({ status: 'FAILED', paidFor: null, cardLast4: '0002' });
    const second = await start(order.id);
    await typeCard(second.body.checkoutPath, GOOD_CARD);
    expect((await paymentOf(second.body.paymentId)).status).toBe('PAID');
  });

  it('works out the amount itself, whatever the browser sends', async () => {
    const order = await delivered({ bags: 2 });
    const ward = await signIn('ward-a@test.local');
    const res = await ward.post('/api/payments').set('X-Forwarded-For', freshAddress()).send({ requestId: order.id, amountRupees: 1 });
    expect((await paymentOf(res.body.paymentId)).amountRupees).toBe(2 * FEE_PER_BAG_RUPEES);
  });

  it('asks for nothing before the blood has arrived', async () => {
    const order = await delivered({ status: 'DISPATCHED' });
    const res = await start(order.id);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/after the blood has been delivered/);
    expect((await (await signIn('ward-a@test.local')).get(`/api/requests/${order.id}`)).body).toMatchObject({ fee: null, can: { pay: false } });
  });

  it('refuses to take the money twice', async () => {
    const order = await delivered();
    const started = await start(order.id);
    await typeCard(started.body.checkoutPath, GOOD_CARD);
    expect((await start(order.id)).status).toBe(409);
    expect((await typeCard(started.body.checkoutPath, GOOD_CARD)).status).toBe(410);
    // Straight into the database: the unique rule holds there too.
    const { serial: _serial, id: _id, session: _session, ...copy } = await paymentOf(started.body.paymentId);
    await expect(prisma.payment.create({ data: copy })).rejects.toThrow();
  });

  it('lets only the newest payment page of a request count', async () => {
    const order = await delivered();
    const old = await start(order.id);
    const fresh = await start(order.id);
    await typeCard(old.body.checkoutPath, GOOD_CARD);
    expect((await paymentOf(old.body.paymentId)).status).toBe('CANCELLED');
    await typeCard(fresh.body.checkoutPath, GOOD_CARD);
    expect((await paymentOf(fresh.body.paymentId)).status).toBe('PAID');
  });

  it('says so when the gateway does not answer, and leaves nothing pending', async () => {
    const order = await delivered();
    const kept = gatewayUrl;
    gatewayUrl = 'http://127.0.0.1:1';
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await start(order.id);
    quiet.mockRestore();
    gatewayUrl = kept;
    expect(res.status).toBe(502);
    expect(await prisma.payment.count({ where: { status: 'PENDING' } })).toBe(0);
  });
});

describe('who may do what', () => {
  it('lets only the hospital itself pay', async () => {
    const order = await delivered({ hospital: 'a' });
    expect((await start(order.id, 'ward-b@test.local')).status).toBe(404);
    for (const email of ['bank@test.local', 'admin@test.local', 'auditor@test.local', 'lab@test.local', 'donor@test.local']) {
      expect((await start(order.id, email)).status, email).toBe(403);
    }
    expect((await request(app).post('/api/payments').send({ requestId: order.id })).status).toBe(401);
    expect(await prisma.payment.count()).toBe(0);
  });

  it("never shows one hospital another hospital's bills or receipts", async () => {
    const order = await delivered({ hospital: 'a' });
    const unpaid = await delivered({ hospital: 'a' });
    const started = await start(order.id);
    await typeCard(started.body.checkoutPath, GOOD_CARD);
    const other = await signIn('ward-b@test.local');
    expect((await other.get(`/api/payments/${started.body.paymentId}`)).status).toBe(404);
    const list = (await other.get('/api/payments')).body;
    expect(list).toMatchObject({ dueCount: 0, due: [], paidRupees: 0 });
    expect(list.receipts.total).toBe(0);
    const bank = (await (await signIn('bank@test.local')).get('/api/payments')).body;
    expect(bank).toMatchObject({ canPay: false, dueCount: 1, receipts: { total: 1 } });
    expect(bank.due[0].requestId).toBe(unpaid.id);
  });

  it('is closed to donors and the lab', async () => {
    for (const email of ['donor@test.local', 'lab@test.local']) {
      expect((await (await signIn(email)).get('/api/payments')).status, email).toBe(403);
    }
  });
});

describe('the message from the gateway', () => {
  const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);

  async function pending() {
    const started = await start((await delivered()).id);
    const payment = await paymentOf(started.body.paymentId);
    const message = { type: 'payment.paid', session: payment.session, reference: payment.id, amountRupees: payment.amountRupees, cardLast4: '4242' };
    return { id: payment.id, message };
  }

  it('is refused without a good signature', async () => {
    const { id, message } = await pending();
    const body = JSON.stringify(message);
    const now = Math.floor(Date.now() / 1000);
    const good = signatureFor(secret, body);
    const bad = [
      '', 'nonsense', signatureFor('another-secret', body), good.replace(/.$/, (c) => (c === '0' ? '1' : '0')),
      signatureFor(secret, body, now - SIGNATURE_SECONDS - 5), signatureFor(secret, body, now + SIGNATURE_SECONDS + 5),
      // The right signature with the time changed afterwards.
      good.replace(/^t=\d+/, `t=${now - 10}`),
    ];
    for (const signature of bad) expect((await send(body, signature)).status, signature).toBe(401);
    // Signed for one body, sent with another.
    expect((await send(JSON.stringify({ ...message, amountRupees: 1 }), good)).status).toBe(401);
    expect((await paymentOf(id)).status).toBe('PENDING');
    expect(await prisma.auditLog.count({ where: { action: 'PAYMENT_MESSAGE_REFUSED' } })).toBe(bad.length + 1);
  });

  it('must match the payment, even when it is signed', async () => {
    const { id, message } = await pending();
    for (const wrong of [{ amountRupees: 1 }, { session: 'ps_other' }, { reference: 'nobody' }]) {
      const body = JSON.stringify({ ...message, ...wrong });
      expect((await send(body, signatureFor(secret, body))).status).toBe(409);
    }
    for (const body of ['[]', '{', JSON.stringify({ ...message, type: 'payment.refunded' })]) {
      expect((await send(body, signatureFor(secret, body))).status).toBe(400);
    }
    expect((await paymentOf(id)).status).toBe('PENDING');
  });

  it('changes a payment once, however often it is sent', async () => {
    const { id, message } = await pending();
    const body = JSON.stringify(message);
    const answers = await Promise.all([1, 2, 3].map(() => send(body, signatureFor(secret, body))));
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200]);
    const failed = JSON.stringify({ ...message, type: 'payment.failed' });
    expect((await send(failed, signatureFor(secret, failed))).status).toBe(200);
    expect((await paymentOf(id)).status).toBe('PAID');
    expect(await prisma.auditLog.count({ where: { action: 'PAYMENT_PAID' } })).toBe(1);
  });

  it('checks signatures the same way on both sides', () => {
    expect(signatureIsGood('s', 'body', signatureFor('s', 'body'))).toBe(true);
    expect(signatureIsGood('s', 'body', undefined)).toBe(false);
    quiet().mockRestore();
  });
});

describe('the gateway itself', () => {
  it('opens payment pages for PCBB only', async () => {
    const order = { reference: 'abcdefghij0123', amountRupees: 100, description: 'Test' };
    expect((await request(gatewayUrl).post('/sessions').send(order)).status).toBe(401);
    expect((await request(gatewayUrl).post('/sessions').set('x-api-key', 'wrong').send(order)).status).toBe(401);
    expect((await request(gatewayUrl).post('/sessions').set('x-api-key', config.pay.apiKey).send({ ...order, amountRupees: -5 })).status).toBe(400);
    expect((await request(gatewayUrl).get('/pay/ps_made_up')).status).toBe(410);
  });

  it('refuses every card but the test cards, and does not repeat what was typed', async () => {
    const started = await start((await delivered()).id);
    const cases = [
      { ...GOOD_CARD, card: '5555 5555 5555 4444' }, { ...GOOD_CARD, expiry: '01/20' }, { ...GOOD_CARD, expiry: '13/40' },
      { ...GOOD_CARD, cvc: 'x' }, {},
    ];
    for (const card of cases) {
      const res = await typeCard(started.body.checkoutPath, card);
      expect(res.status, JSON.stringify(card)).toBe(400);
      expect(res.text).not.toContain('5555');
    }
    expect((await paymentOf(started.body.paymentId)).status).toBe('PENDING');
  });

  it('shows words from outside as words, never as page code', async () => {
    const opened = await request(gatewayUrl).post('/sessions').set('x-api-key', config.pay.apiKey)
      .send({ reference: 'abcdefghij0123', amountRupees: 100, description: '<script>alert(1)</script>' });
    const shown = await request(gatewayUrl).get(payPage(opened.body.checkoutPath));
    expect(shown.text).not.toContain('<script>');
    expect(shown.headers['content-security-policy']).toContain("default-src 'none'");
  });
});
