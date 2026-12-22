// Tests for the digital donor card: what is in the QR code, that a forged
// or replaced card is refused, that only the desk can turn a code into a
// person, and that every scan is logged. They need a throwaway PostgreSQL
// database in DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('./lib/nadra.js', async (original) => {
  const { withFakeNadra } = await import('./test-support/fakeNadra.js');
  return withFakeNadra(await original<typeof import('./lib/nadra.js')>());
});

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { cardCode, cardReference, newCardId, readCardCode } = await import('./lib/donorCard.js');
const { emptyDatabase, emptySupply } = await import('./test-support/db.js');
const { people } = await import('./test-support/fakeNadra.js');
const { freshAddress, makeStaff, sessions } = await import('./test-support/supply.js');
const { giveBlood, makeDonorAccount, makeVisit } = await import('./test-support/visits.js');
const app = createApp();
const signIn = sessions(app);

type Agent = Awaited<ReturnType<typeof signIn>>;
type Account = Awaited<ReturnType<typeof makeDonorAccount>>;
const CODE = /^PCBB1\.[0-9A-F]{24}\.[0-9A-F]{24}$/;

let sana: Account;
let bilal: Account;

const scan = (who: Agent, code: unknown) => who.post('/api/card/scan').set('X-Forwarded-For', freshAddress()).send({ code });
const replace = (who: Agent) => who.post('/api/card/replace').set('X-Forwarded-For', freshAddress()).send({});
const myCode = async (email: string) => (await (await signIn(email)).get('/api/card')).body.code as string;

beforeAll(async () => {
  await emptyDatabase();
  await makeStaff();
  sana = await makeDonorAccount(people.sana, { group: 'A-' });
  bilal = await makeDonorAccount(people.bilal, { group: 'B+' });
});

beforeEach(async () => {
  await emptySupply();
  await prisma.auditLog.deleteMany();
  await prisma.donor.updateMany({ data: { lastDonationAt: null } });
});

afterAll(async () => {
  await emptyDatabase();
  await prisma.$disconnect();
});

describe('the code inside the card', () => {
  it('is made of a random id and a signature, in capitals and digits only', () => {
    const id = newCardId();
    expect(id).toMatch(/^[0-9A-F]{24}$/);
    expect(newCardId()).not.toBe(id);
    expect(cardCode(id)).toMatch(CODE);
    expect(cardReference(id)).toBe(`${id.slice(0, 4)}-${id.slice(4, 8)}`);
  });

  it('is accepted back, also with stray spaces or in lower case', () => {
    const id = newCardId();
    const code = cardCode(id);
    expect(readCardCode(code)).toBe(id);
    expect(readCardCode(`  ${code}\n`)).toBe(id);
    expect(readCardCode(code.toLowerCase())).toBe(id);
  });

  it('is refused when a single character is changed, or the signature belongs to another card', () => {
    const id = newCardId();
    const code = cardCode(id);
    const flip = (text: string, at: number) => text.slice(0, at) + (text[at] === '0' ? '1' : '0') + text.slice(at + 1);
    expect(readCardCode(flip(code, 8))).toBeNull(); // in the id
    expect(readCardCode(flip(code, code.length - 1))).toBeNull(); // in the signature
    const other = cardCode(newCardId());
    expect(readCardCode(`PCBB1.${id}.${other.split('.')[2]}`)).toBeNull();
    for (const junk of ['', 'PCBB1', 'https://example.com/pay?id=1', `PCBB2.${id}.${code.split('.')[2]}`, `${code}.EXTRA`, 'PCBB1..']) {
      expect(readCardCode(junk), junk).toBeNull();
    }
  });
});

describe("a donor's own card", () => {
  it('is made the first time it is opened and stays the same after that', async () => {
    const donor = await signIn(sana.email);
    const first = await donor.get('/api/card');
    expect(first.status).toBe(200);
    expect(first.body.code).toMatch(CODE);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.body.lastScannedAt).toBeNull();
    expect(first.body.holder).toEqual({
      fullName: 'Sana Tester', bloodGroup: 'A-', city: 'Lahore', donorSince: new Date().getUTCFullYear(), donations: 0, level: 'New donor',
    });
    const again = await donor.get('/api/card');
    expect(again.body.code).toBe(first.body.code);
    expect(await prisma.donorCard.count({ where: { donorId: sana.donor.id } })).toBe(1);
  });

  it('makes one card when two tabs open it at the same moment', async () => {
    const donor = await signIn(bilal.email);
    const [a, b] = await Promise.all([donor.get('/api/card'), donor.get('/api/card')]);
    expect(a.body.code).toBe(b.body.code);
    expect(await prisma.donorCard.count({ where: { donorId: bilal.donor.id } })).toBe(1);
  });

  it('carries nothing personal, in the code or beside it', async () => {
    const res = await (await signIn(sana.email)).get('/api/card');
    const sent = JSON.stringify(res.body);
    for (const secret of [people.sana.cnic, people.sana.cnic.replace(/-/g, ''), people.sana.dateOfBirth, '0300-1234567', people.sana.address, sana.donor.id]) {
      expect(sent).not.toContain(secret);
    }
    // The database keeps no copy of the code either: only the id it is made from.
    const row = await prisma.donorCard.findFirstOrThrow({ where: { donorId: sana.donor.id } });
    expect(JSON.stringify(row)).not.toContain(res.body.code.split('.')[2]);
  });

  it('counts donations and shows the level on the card', async () => {
    await giveBlood(sana.donor.id, 200);
    await giveBlood(sana.donor.id, 100);
    const res = await (await signIn(sana.email)).get('/api/card');
    expect(res.body.holder).toMatchObject({ donations: 2, level: 'Bronze donor' });
  });

  it('is for donors with a donor record only', async () => {
    expect((await request(app).get('/api/card')).status).toBe(401);
    expect((await (await signIn('donor@test.local')).get('/api/card')).status).toBe(404);
    for (const email of ['bank@test.local', 'admin@test.local', 'auditor@test.local', 'ward-a@test.local']) {
      const who = await signIn(email);
      expect((await who.get('/api/card')).status).toBe(403);
      expect((await replace(who)).status).toBe(403);
    }
  });
});

describe('scanning at the desk', () => {
  it('brings up the donor with masked details, and the visit they have booked', async () => {
    const code = await myCode(sana.email);
    const visit = await makeVisit(sana.donor.id);
    const res = await scan(await signIn('bank@test.local'), code);
    expect(res.status).toBe(200);
    expect(res.body.donor).toMatchObject({
      id: sana.donor.id, fullName: 'Sana Tester', bloodGroup: 'A-', cnic: '35202-*******-3', phone: '0300-*****67',
      dateOfBirth: null, address: null, fatherName: null, eligibility: { eligible: true },
    });
    expect(res.body).toMatchObject({ donations: 0, level: 'New donor', visit: { id: visit.id, status: 'BOOKED', can: { arrive: true } } });
    expect(JSON.stringify(res.body)).not.toContain(people.sana.cnic);
  });

  it('says so when the donor has nothing booked', async () => {
    const res = await scan(await signIn('admin@test.local'), await myCode(bilal.email));
    expect(res.status).toBe(200);
    expect(res.body.visit).toBeNull();
  });

  it('writes every scan to the audit log, and tells the donor when their card was last scanned', async () => {
    const code = await myCode(sana.email);
    await scan(await signIn('bank@test.local'), code);
    const bank = await prisma.user.findUniqueOrThrow({ where: { email: 'bank@test.local' } });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'CARD_SCAN' } });
    expect(log).toMatchObject({ userId: bank.id, entity: 'Donor', entityId: sana.donor.id, detail: 'accepted' });
    const card = await (await signIn(sana.email)).get('/api/card');
    expect(card.body.lastScannedAt).toBeTruthy();
  });

  it('refuses a made-up code, and keeps what was scanned out of the log', async () => {
    const bank = await signIn('bank@test.local');
    const forged = `PCBB1.${newCardId()}.${'A'.repeat(24)}`;
    const other = 'https://example.com/private?token=abc123';
    for (const code of [forged, other]) {
      const res = await scan(bank, code);
      expect(res.status).toBe(422);
      expect(res.body.error).toMatch(/not a PCBB donor card/);
    }
    const logs = await prisma.auditLog.findMany({ where: { action: 'CARD_SCAN' } });
    expect(logs).toHaveLength(2);
    for (const log of logs) {
      expect(log.detail).toBe('refused: not a PCBB donor card');
      expect(log.entityId).toBeNull();
    }
    expect((await scan(bank, '')).status).toBe(400);
    expect((await scan(bank, 12345)).status).toBe(400);
  });

  it('refuses a card whose id was signed correctly but never issued', async () => {
    // Only someone holding the server's key could make this. Even then there is no donor behind it.
    const res = await scan(await signIn('bank@test.local'), cardCode(newCardId()));
    expect(res.status).toBe(422);
  });

  it('stops accepting a card the moment the donor replaces it', async () => {
    const donor = await signIn(sana.email);
    const old = await myCode(sana.email);
    const replaced = await replace(donor);
    expect(replaced.status).toBe(201);
    expect(replaced.body.code).toMatch(CODE);
    expect(replaced.body.code).not.toBe(old);
    expect((await donor.get('/api/card')).body.code).toBe(replaced.body.code);

    const bank = await signIn('bank@test.local');
    const refused = await scan(bank, old);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatch(/was replaced/);
    expect(refused.body.donor).toBeUndefined();
    expect((await scan(bank, replaced.body.code)).status).toBe(200);

    const logs = await prisma.auditLog.findMany({ where: { action: { in: ['CARD_REPLACED', 'CARD_SCAN'] } }, orderBy: { createdAt: 'asc' } });
    expect(logs.map((l) => l.detail ?? l.action)).toEqual(['CARD_REPLACED', 'refused: the card was replaced', 'accepted']);
    // The donor still has exactly one working card.
    expect(await prisma.donorCard.count({ where: { donorId: sana.donor.id, replacedAt: null } })).toBe(1);
  });

  it('is for blood bank staff only', async () => {
    const code = await myCode(sana.email);
    expect((await request(app).post('/api/card/scan').send({ code })).status).toBe(401);
    for (const email of [sana.email, bilal.email, 'auditor@test.local', 'lab@test.local', 'ward-a@test.local']) {
      expect((await scan(await signIn(email), code)).status, email).toBe(403);
    }
    expect(await prisma.auditLog.count({ where: { action: 'CARD_SCAN' } })).toBe(0);
  });

  it('records a check-in as "by card" only for the card of the donor who is booked', async () => {
    const bank = await signIn('bank@test.local');
    const sanaCode = await myCode(sana.email);
    const bilalCode = await myCode(bilal.email);
    const visit = await makeVisit(sana.donor.id);
    const arrive = (code: string) => bank.post(`/api/appointments/${visit.id}/arrive`).send({ code });

    const wrongPerson = await arrive(bilalCode);
    expect(wrongPerson.status).toBe(422);
    expect(wrongPerson.body.error).toMatch(/different donor/);
    expect((await arrive(`PCBB1.${newCardId()}.${'0'.repeat(24)}`)).status).toBe(422);

    const old = sanaCode;
    const fresh = (await replace(await signIn(sana.email))).body.code as string;
    expect((await arrive(old)).status).toBe(422);
    const ok = await arrive(fresh);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ status: 'ARRIVED', checkedInWith: 'CARD' });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'CHECK_IN' } });
    expect(log.detail).toBe('donor card scanned');
  });
});
