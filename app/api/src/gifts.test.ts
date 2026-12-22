// Tests for thank-you gifts: that a donation earns one, who sees a gift and
// who sees its code, and that the partner shop's till hands each gift over
// exactly once and cannot be used to guess codes. They need a throwaway
// PostgreSQL database in DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { addDays, bankToday, dayString } = await import('./lib/dates.js');
const { GIFT, GIFT_FOR_DONATIONS_WITHIN_DAYS, GIFT_VALID_DAYS, giftFingerprint, giftState, looksLikeGiftCode, newGiftCode } = await import('./lib/gifts.js');
const { decrypt } = await import('./lib/pii.js');
const { emptyCare, emptyDatabase } = await import('./test-support/db.js');
const { makeCareAccounts, makeDonor } = await import('./test-support/care.js');
const { freshAddress, makeStaff, sessions } = await import('./test-support/supply.js');
const app = createApp();
const signIn = sessions(app);

type Agent = Awaited<ReturnType<typeof signIn>>;
const CODE = /^FRUIT-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/;
const daysAgo = (days: number) => dayString(addDays(bankToday(), -days))!;

let shops: Awaited<ReturnType<typeof makeCareAccounts>>;
let me: Awaited<ReturnType<typeof makeDonor>>;
let walkIn: Awaited<ReturnType<typeof makeDonor>>;

/** Records a donation at the counter, as blood bank staff, and returns what the API answered. */
async function donate(donorId: string, donatedAt = daysAgo(0)) {
  const bank = await signIn('bank@test.local');
  return bank.post(`/api/donors/${donorId}/donations`).send({ donatedAt, volumeMl: 450, hemoglobin: 13.6, location: 'PCBB Lahore Centre' });
}

/** A donation today by the donor who has an account. Returns the code as that donor sees it. */
async function myGift(): Promise<{ id: string; code: string }> {
  expect((await donate(me.id)).status).toBe(201);
  const list = await (await signIn('donor@test.local')).get('/api/gifts');
  return list.body.items[0];
}

const till = (shop: Agent, path: 'check' | 'redeem', code: string) => shop.post(`/api/gifts/${path}`).set('X-Forwarded-For', freshAddress()).send({ code });

beforeAll(async () => {
  await emptyDatabase();
  await makeStaff();
  shops = await makeCareAccounts();
});

beforeEach(async () => {
  await emptyCare();
  await prisma.auditLog.deleteMany();
  await prisma.bloodUnit.deleteMany();
  await prisma.donation.deleteMany();
  await prisma.donor.deleteMany();
  me = await makeDonor({ account: 'donor@test.local' });
  walkIn = await makeDonor();
});

afterAll(async () => {
  await emptyDatabase();
  await prisma.$disconnect();
});

describe('gift codes', () => {
  it('are random, readable and recognised however they are typed', () => {
    const codes = new Set(Array.from({ length: 200 }, newGiftCode));
    expect(codes.size).toBe(200);
    for (const code of codes) expect(code).toMatch(CODE);
    const [code] = codes;
    const bare = code!.replace(/^FRUIT-/, '').replace(/-/g, '');
    for (const typed of [code!.toLowerCase(), ` ${code} `, bare, bare.toLowerCase(), code!.replace(/-/g, ' ')]) {
      expect(looksLikeGiftCode(typed), typed).toBe(true);
      expect(giftFingerprint(typed), typed).toBe(giftFingerprint(code!));
    }
    expect(looksLikeGiftCode('FRUIT-1234')).toBe(false);
    expect(looksLikeGiftCode("' OR 1=1 --")).toBe(false);
  });

  it('count as expired from the day after their last day', () => {
    const today = bankToday();
    expect(giftState({ status: 'ISSUED', expiresOn: today }, today)).toBe('READY');
    expect(giftState({ status: 'ISSUED', expiresOn: addDays(today, -1) }, today)).toBe('EXPIRED');
    expect(giftState({ status: 'REDEEMED', expiresOn: addDays(today, -1) }, today)).toBe('COLLECTED');
  });
});

describe('a donation earns a gift', () => {
  it('issues one gift with the donation, valid for 30 days', async () => {
    const res = await donate(walkIn.id);
    expect(res.status).toBe(201);
    expect(res.body.gift).toMatchObject({
      label: GIFT.label, valueRupees: GIFT.valueRupees, expiresOn: dayString(addDays(bankToday(), GIFT_VALID_DAYS)),
      number: expect.stringMatching(/^GIFT-\d{4}-\d{6}$/),
    });
    const rows = await prisma.giftVoucher.findMany({ where: { donorId: walkIn.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'ISSUED', donationId: res.body.id, shopId: null });
    expect(await prisma.auditLog.count({ where: { action: 'GIFT_ISSUED', entityId: rows[0]!.id } })).toBe(1);
  });

  it('shows staff the code once for a donor without an account, and never for one with an account', async () => {
    const counter = await donate(walkIn.id);
    expect(counter.body.gift.code).toMatch(CODE);
    const online = await donate(me.id);
    expect(online.body.gift).toMatchObject({ code: null, label: GIFT.label });
  });

  it('keeps the code out of the database in readable form', async () => {
    const { code } = (await donate(walkIn.id)).body.gift;
    const row = await prisma.giftVoucher.findFirstOrThrow({ where: { donorId: walkIn.id } });
    expect(JSON.stringify(row)).not.toContain(code);
    expect(JSON.stringify(row)).not.toContain(code.replace(/^FRUIT-/, '').replace(/-/g, ''));
    expect(row.codeHash).toBe(giftFingerprint(code));
    expect(decrypt(row.codeEnc, 'gift.code')).toBe(code);
    // The audit log names the gift by its number, never by its code.
    const logs = await prisma.auditLog.findMany();
    expect(JSON.stringify(logs)).not.toContain(code);
  });

  it('gives no gift for a donation typed in from an old record', async () => {
    const old = await donate(walkIn.id, daysAgo(GIFT_FOR_DONATIONS_WITHIN_DAYS + 1));
    expect(old.status).toBe(201);
    expect(old.body.gift).toBeNull();
    expect(await prisma.giftVoucher.count()).toBe(0);
    const recent = await donate(me.id, daysAgo(GIFT_FOR_DONATIONS_WITHIN_DAYS));
    expect(recent.body.gift).not.toBeNull();
  });
});

describe('who sees gifts and codes', () => {
  it('shows a donor their own gift with its code and the shops in their city', async () => {
    await donate(me.id);
    await donate(walkIn.id);
    const donor = await signIn('donor@test.local');
    const res = await donor.get('/api/gifts');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0]).toMatchObject({ state: 'READY', label: GIFT.label, daysLeft: GIFT_VALID_DAYS, code: expect.stringMatching(CODE), collectedAt: null });
    expect(res.body.items[0].donor).toBeUndefined();
    expect(res.body.shops.map((s: { name: string }) => s.name)).toEqual(['Shop A', 'Shop B']);
    expect(res.body.gift).toEqual({ ...GIFT, validDays: GIFT_VALID_DAYS });
    expect(res.headers['cache-control']).toBe('no-store');
    // Naming another donor changes nothing.
    expect((await donor.get(`/api/gifts?donorId=${walkIn.id}`)).body.total).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: 'GIFT_CODES_SHOWN' } })).toBe(2);
  });

  it('shows another donor nothing of it', async () => {
    await donate(me.id);
    const stranger = await signIn('donor2@test.local');
    expect((await stranger.get('/api/gifts')).body).toMatchObject({ total: 0, items: [] });
    expect((await (await signIn('donor-none@test.local')).get('/api/gifts')).body).toMatchObject({ total: 0, items: [], shops: [] });
  });

  it('shows staff and auditors every gift, and never a code', async () => {
    await donate(me.id);
    await donate(walkIn.id);
    for (const email of ['bank@test.local', 'admin@test.local', 'auditor@test.local']) {
      const res = await (await signIn(email)).get('/api/gifts?view=ready');
      expect(res.body.total, email).toBe(2);
      expect(res.body.items[0].donor.fullName).toMatch(/Rider Number/);
      expect(JSON.stringify(res.body), email).not.toMatch(/FRUIT-/);
      expect(res.body.items.every((g: { code?: string }) => g.code === undefined)).toBe(true);
    }
    const one = await (await signIn('bank@test.local')).get(`/api/gifts?donorId=${walkIn.id}`);
    expect(one.body.total).toBe(1);
  });

  it('counts gifts by state for staff', async () => {
    const { code } = (await donate(walkIn.id)).body.gift;
    await donate(me.id);
    await prisma.giftVoucher.updateMany({ where: { donorId: me.id }, data: { expiresOn: addDays(bankToday(), -1) } });
    expect((await till(await signIn('shop-a@test.local'), 'redeem', code)).status).toBe(200);
    const bank = await signIn('bank@test.local');
    expect((await bank.get('/api/gifts/summary')).body).toEqual({
      ready: 0, expired: 1, collected: 1, collectedThisMonth: 1, valueThisMonthRupees: GIFT.valueRupees, shops: 3,
    });
    expect((await bank.get('/api/gifts?view=expired')).body.items[0]).toMatchObject({ state: 'EXPIRED', daysLeft: null });
    expect((await bank.get('/api/gifts?view=collected')).body.items[0]).toMatchObject({ state: 'COLLECTED', collectedAtShop: 'Shop A, Gulberg' });
    expect((await (await signIn('donor@test.local')).get('/api/gifts/summary')).status).toBe(403);
  });

  it('keeps everyone else out', async () => {
    for (const email of ['lab@test.local', 'ward-a@test.local', 'shop-a@test.local']) {
      expect((await (await signIn(email)).get('/api/gifts')).status, email).toBe(403);
    }
    expect((await request(app).get('/api/gifts')).status).toBe(401);
    expect((await request(app).post('/api/gifts/redeem').send({ code: 'x' })).status).toBe(401);
  });
});

describe('the partner shop\'s till', () => {
  it('checks a code without using it, then hands the gift over exactly once', async () => {
    const gift = await myGift();
    const shop = await signIn('shop-a@test.local');

    const checked = await till(shop, 'check', gift.code);
    expect(checked.status).toBe(200);
    // What the shop learns: which gift, and until when. Nothing about the donor.
    expect(Object.keys(checked.body).sort()).toEqual(['expiresOn', 'label', 'number', 'valueRupees']);
    expect((await prisma.giftVoucher.findUniqueOrThrow({ where: { id: gift.id } })).status).toBe('ISSUED');

    const done = await till(shop, 'redeem', gift.code.toLowerCase().replace(/-/g, ' '));
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ label: GIFT.label, valueRupees: GIFT.valueRupees, collectedAt: expect.any(String) });
    const row = await prisma.giftVoucher.findUniqueOrThrow({ where: { id: gift.id } });
    expect(row).toMatchObject({ status: 'REDEEMED', shopId: shops.a.id });
    expect(row.redeemedAt).toBeInstanceOf(Date);

    const again = await till(shop, 'redeem', gift.code);
    expect(again.status).toBe(409);
    expect(again.body.error).toMatch(/already collected on \d{4}-\d{2}-\d{2}/);
    expect((await till(await signIn('shop-b@test.local'), 'check', gift.code)).status).toBe(409);
  });

  it('tells the donor where and when the gift was collected, and stops sending the code', async () => {
    const gift = await myGift();
    await till(await signIn('shop-b@test.local'), 'redeem', gift.code);
    const mine = (await (await signIn('donor@test.local')).get('/api/gifts')).body.items[0];
    expect(mine).toMatchObject({ state: 'COLLECTED', collectedAtShop: 'Shop B, Model Town', collectedAt: expect.any(String), daysLeft: null });
    expect(mine.code).toBeUndefined();
  });

  it('hands a gift over once when two tills send the code at the same moment', async () => {
    const gift = await myGift();
    const [a, b] = await Promise.all([signIn('shop-a@test.local'), signIn('shop-b@test.local')]);
    const answers = await Promise.all([till(a, 'redeem', gift.code), till(b, 'redeem', gift.code), till(a, 'redeem', gift.code)]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(await prisma.auditLog.count({ where: { action: 'GIFT_REDEEMED' } })).toBe(1);
  });

  it('refuses a code that is unknown, and one that has run out', async () => {
    const gift = await myGift();
    const shop = await signIn('shop-a@test.local');
    const unknown = await till(shop, 'redeem', newGiftCode());
    expect(unknown.status).toBe(404);
    expect(unknown.body.error).toMatch(/not a PCBB gift code/);
    expect((await till(shop, 'check', 'hello')).status).toBe(404);
    expect((await till(shop, 'check', '')).status).toBe(400);
    expect((await till(shop, 'check', 'x'.repeat(41))).status).toBe(400);

    await prisma.giftVoucher.update({ where: { id: gift.id }, data: { expiresOn: addDays(bankToday(), -1) } });
    const late = await till(shop, 'redeem', gift.code);
    expect(late.status).toBe(410);
    expect(late.body.error).toMatch(/ran out on/);
    expect((await prisma.giftVoucher.findUniqueOrThrow({ where: { id: gift.id } })).status).toBe('ISSUED');
    // On its last day it still works.
    await prisma.giftVoucher.update({ where: { id: gift.id }, data: { expiresOn: bankToday() } });
    expect((await till(shop, 'redeem', gift.code)).status).toBe(200);
  });

  it('stops a shop account after ten codes that did not work, even for a good code', async () => {
    const gift = await myGift();
    const shop = await signIn('shop-a@test.local');
    for (let n = 0; n < 10; n++) expect((await till(shop, 'check', newGiftCode())).status).toBe(404);
    const blocked = await till(shop, 'redeem', gift.code);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatch(/Wait 15 minutes/);
    expect((await prisma.giftVoucher.findUniqueOrThrow({ where: { id: gift.id } })).status).toBe('ISSUED');
    // The limit is per shop account: another shop is not held up by it.
    expect((await till(await signIn('shop-b@test.local'), 'check', gift.code)).status).toBe(200);
    // And it passes: the same account works again once the wrong tries are 15 minutes old.
    await prisma.auditLog.updateMany({ where: { action: 'GIFT_CODE_REFUSED' }, data: { createdAt: new Date(Date.now() - 16 * 60 * 1000) } });
    expect((await till(shop, 'redeem', gift.code)).status).toBe(200);
  });

  it('limits how many codes one internet address may try', async () => {
    const shop = await signIn('shop-b@test.local');
    let last = 0;
    for (let n = 0; n < 41; n++) last = (await shop.post('/api/gifts/check').set('X-Forwarded-For', '10.77.0.1').send({ code: '' })).status;
    expect(last).toBe(429);
  });

  it('lets nobody but a partner shop redeem, not even the administrator', async () => {
    const gift = await myGift();
    for (const email of ['admin@test.local', 'bank@test.local', 'auditor@test.local', 'donor@test.local', 'lab@test.local', 'ward-a@test.local']) {
      const who = await signIn(email);
      expect((await till(who, 'check', gift.code)).status, email).toBe(403);
      expect((await till(who, 'redeem', gift.code)).status, email).toBe(403);
      expect((await who.get('/api/gifts/till')).status, email).toBe(403);
    }
    // A shop login that was never linked to a shop can do nothing either.
    const loose = await signIn('shop-none@test.local');
    expect((await till(loose, 'redeem', gift.code)).status).toBe(403);
    expect((await loose.get('/api/gifts/till')).status).toBe(403);
    expect((await prisma.giftVoucher.findUniqueOrThrow({ where: { id: gift.id } })).status).toBe('ISSUED');
  });

  it('shows a shop its own till and nothing of another shop or of the donor', async () => {
    const first = await myGift();
    const second = (await donate(walkIn.id)).body.gift.code;
    const [a, b] = await Promise.all([signIn('shop-a@test.local'), signIn('shop-b@test.local')]);
    await till(a, 'redeem', first.code);
    await till(b, 'redeem', second);

    const mine = await a.get('/api/gifts/till');
    expect(mine.status).toBe(200);
    expect(mine.body).toMatchObject({ shop: { name: 'Shop A', area: 'Gulberg' }, handedOverToday: 1, gift: GIFT });
    expect(mine.body.recent).toHaveLength(1);
    expect(Object.keys(mine.body.recent[0]).sort()).toEqual(['at', 'number']);
    const text = JSON.stringify(mine.body);
    expect(text).not.toMatch(/Rider Number/);
    expect(text).not.toMatch(/FRUIT-/);
    expect((await b.get('/api/gifts/till')).body.shop.name).toBe('Shop B');
  });
});
