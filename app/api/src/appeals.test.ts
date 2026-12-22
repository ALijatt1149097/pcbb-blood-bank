// Tests for the public board of blood appeals: what a stranger can read
// (and cannot), who may post, how a donor offers, when phone numbers are
// shared and when they stop being shared, and how the blood bank takes an
// appeal down. They need a throwaway PostgreSQL database in DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { addDays, bankToday, dayString } = await import('./lib/dates.js');
const rules = await import('./lib/rules.js');
const { emptyAppeals, emptyDatabase, emptySupply } = await import('./test-support/db.js');
const { makeAppeal, makePerson } = await import('./test-support/appeals.js');
const { freshAddress, makeStaff, sessions } = await import('./test-support/supply.js');
const { publicSummary } = await import('./routes/public.js');
const app = createApp();
const signIn = sessions(app);

type Person = Awaited<ReturnType<typeof makePerson>>;
const inDays = (days: number) => dayString(addDays(bankToday(), days))!;
let hospitals: Awaited<ReturnType<typeof makeStaff>>;
// The people in these tests. Asma posts appeals. The others are donors.
let asma: Person, omar: Person, bina: Person, abid: Person, recent: Person, unverified: Person;

// Every call comes from its own made-up address, so the per-address limits
// do not get in the way of what a test is checking.
const visitor = () => ({
  get: (path: string) => request(app).get(path).set('X-Forwarded-For', freshAddress()),
  post: (path: string, body: object = {}) => request(app).post(path).set('X-Forwarded-For', freshAddress()).send(body),
});
const as = async (email: string) => {
  const agent = await signIn(email);
  return {
    get: (path: string) => agent.get(path).set('X-Forwarded-For', freshAddress()),
    post: (path: string, body: object = {}) => agent.post(path).set('X-Forwarded-For', freshAddress()).send(body),
    patch: (path: string, body: object = {}) => agent.patch(path).set('X-Forwarded-For', freshAddress()).send(body),
  };
};

/** What a person types into the form. */
const form = (changes: object = {}) => ({
  bloodGroup: 'B+', unitsNeeded: 2, urgency: 'URGENT', reason: 'SURGERY', neededBy: inDays(2),
  hospitalName: 'Jinnah Hospital', city: 'Lahore', contactPhone: '0321-1234567', contactNote: 'Ward 4, ask at reception', confirm: true,
  ...changes,
});

/** Asma posts an appeal through the API. Returns its id. */
async function post(changes: object = {}, email = asma.email): Promise<string> {
  const res = await (await as(email)).post('/api/appeals', form(changes));
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.id;
}
const offer = async (id: string, email: string) => (await as(email)).post(`/api/appeals/${id}/offers`, { agree: true });
const see = async (id: string, email: string) => (await (await as(email)).get(`/api/appeals/${id}`)).body;

beforeAll(async () => {
  await emptyDatabase();
  hospitals = await makeStaff();
  asma = await makePerson('Asma Poster', { group: 'A+' });
  omar = await makePerson('Omar Donor', { group: 'O-' });
  bina = await makePerson('Bina Donor', { group: 'B+' });
  abid = await makePerson('Abid Donor', { group: 'AB+' });
  recent = await makePerson('Recent Donor', { group: 'O-', lastGaveDaysAgo: 10 });
  unverified = await makePerson('Not Verified', { verified: false, donorRecord: false });
});

beforeEach(async () => {
  await emptyAppeals();
  await prisma.auditLog.deleteMany();
});

afterAll(async () => {
  await emptySupply();
  await emptyDatabase();
  await prisma.$disconnect();
});

describe('the public board', () => {
  it('can be read without signing in, and holds nothing personal', async () => {
    await post();
    const res = await visitor().get('/api/appeals');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 1, open: 1, cities: [{ city: 'Lahore', open: 1 }] });
    const [appeal] = res.body.items;
    // The complete list of what a stranger is sent. A new field must be added here on purpose.
    expect(Object.keys(appeal).sort()).toEqual([
      'bloodGroup', 'checkedByBank', 'city', 'donorsOffered', 'hospitalName', 'id', 'neededBy', 'number', 'postedAt', 'postedBy', 'reason', 'state',
      'takingOffers', 'unitsDonated', 'unitsNeeded', 'unitsStillNeeded', 'urgency',
    ]);
    expect(appeal).toMatchObject({ bloodGroup: 'B+', unitsNeeded: 2, unitsStillNeeded: 2, hospitalName: 'Jinnah Hospital', postedBy: 'PERSON', state: 'OPEN' });
    expect(appeal.number).toMatch(/^APL-\d{4}-\d{6}$/);
    const everything = JSON.stringify(res.body);
    for (const secret of ['0321', 'Asma', 'Ward 4', asma.userId]) expect(everything).not.toContain(secret);
  });

  it('gives one appeal to a visitor with no viewer part, and the same public fields', async () => {
    const id = await post();
    const res = await visitor().get(`/api/appeals/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.viewer).toBeNull();
    expect(res.headers['cache-control']).toBe('no-store');
    expect(JSON.stringify(res.body)).not.toMatch(/0321|Asma|Ward 4/);
    expect((await visitor().get('/api/appeals/no-such-appeal')).status).toBe(404);
  });

  it('puts the most urgent first, then the one needed soonest', async () => {
    await makeAppeal(asma.userId, { group: 'A+', urgency: 'ROUTINE', inDays: 1 });
    await makeAppeal(asma.userId, { group: 'B-', urgency: 'EMERGENCY', inDays: 3 });
    await makeAppeal(asma.userId, { group: 'O+', urgency: 'EMERGENCY', inDays: 0 });
    await makeAppeal(asma.userId, { group: 'AB+', urgency: 'URGENT', inDays: 0 });
    const res = await visitor().get('/api/appeals');
    expect(res.body.items.map((a: { bloodGroup: string }) => a.bloodGroup)).toEqual(['O+', 'B-', 'AB+', 'A+']);
  });

  it('filters by the patient\'s group, by what a donor can give, by city and by urgency', async () => {
    await makeAppeal(asma.userId, { group: 'AB+', city: 'Karachi', urgency: 'EMERGENCY' });
    await makeAppeal(asma.userId, { group: 'O-', city: 'Lahore' });
    await makeAppeal(asma.userId, { group: 'B+', city: 'Lahore' });
    const groups = async (query: string) => (await visitor().get(`/api/appeals?${query}`)).body.items.map((a: { bloodGroup: string }) => a.bloodGroup).sort();
    expect(await groups('bloodGroup=B%2B')).toEqual(['B+']);
    // An O negative donor can give to everyone. An AB positive donor only to AB positive.
    expect(await groups('donorGroup=O-')).toEqual(['AB+', 'B+', 'O-']);
    expect(await groups('donorGroup=AB%2B')).toEqual(['AB+']);
    expect(await groups('donorGroup=B%2B')).toEqual(['AB+', 'B+']);
    expect(await groups('city=Karachi')).toEqual(['AB+']);
    expect(await groups('urgency=EMERGENCY')).toEqual(['AB+']);
    expect((await visitor().get('/api/appeals?bloodGroup=Z')).status).toBe(400);
    expect((await visitor().get('/api/appeals?pageSize=500')).status).toBe(400);
  });

  it('drops an appeal by itself a few days after its date, and when it is closed or taken down', async () => {
    const lastDay = -rules.APPEAL_DAYS_SHOWN_AFTER;
    await makeAppeal(asma.userId, { group: 'A+', inDays: lastDay });
    const stale = await makeAppeal(asma.userId, { group: 'A-', inDays: lastDay - 1 });
    await makeAppeal(asma.userId, { group: 'B+', status: 'FULFILLED' });
    await makeAppeal(asma.userId, { group: 'B-', status: 'CLOSED' });
    const removed = await makeAppeal(asma.userId, { group: 'O+', status: 'REMOVED' });
    const res = await visitor().get('/api/appeals');
    expect(res.body.items.map((a: { bloodGroup: string }) => a.bloodGroup)).toEqual(['A+']);
    expect(res.body.open).toBe(1);
    // A link someone shared still opens and says the appeal has ended. One that was taken down does not.
    expect((await visitor().get(`/api/appeals/${stale.id}`)).body.state).toBe('EXPIRED');
    expect((await visitor().get(`/api/appeals/${removed.id}`)).status).toBe(404);
    expect((await (await as(omar.email)).get(`/api/appeals/${removed.id}`)).status).toBe(404);
  });

  it('adds the number of open appeals to the public totals', async () => {
    await post();
    await makeAppeal(asma.userId, { status: 'CLOSED' });
    publicSummary.forget();
    expect((await visitor().get('/api/public/summary')).body.openAppeals).toBe(1);
  });
});

describe('posting an appeal', () => {
  it('needs an account whose identity was checked', async () => {
    expect((await visitor().post('/api/appeals', form())).status).toBe(401);
    for (const email of ['bank@test.local', 'admin@test.local', 'lab@test.local', 'auditor@test.local', 'ward-none@test.local', unverified.email]) {
      const res = await (await as(email)).post('/api/appeals', form());
      expect(res.status, email).toBe(403);
    }
    expect(await prisma.appeal.count()).toBe(0);
  });

  it('keeps the phone number and the note encrypted, and takes the name from the account', async () => {
    const id = await post({ contactName: 'Someone Else', postedById: omar.userId, status: 'FULFILLED', hospitalId: null });
    const saved = await prisma.appeal.findUniqueOrThrow({ where: { id } });
    expect(saved).toMatchObject({ postedById: asma.userId, status: 'OPEN', hospitalId: null, hospitalName: 'Jinnah Hospital', city: 'Lahore' });
    expect(JSON.stringify(saved)).not.toMatch(/0321|Ward 4|Asma/);
    // The owner reads it back, with the name on her CNIC, not the one typed.
    const mine = await see(id, asma.email);
    expect(mine.viewer.contact).toEqual({ name: 'Asma Poster', phone: '0321-1234567', note: 'Ward 4, ask at reception' });
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'CREATE', entity: 'Appeal' } });
    expect(log.detail).toBe('2 x B+, URGENT, Lahore');
  });

  it('takes the name and city of a PCBB hospital from the list, and still says a person posted it', async () => {
    const id = await post({ hospitalId: hospitals.b.id, hospitalName: 'Ignored', city: 'Lahore' });
    const res = await visitor().get(`/api/appeals/${id}`);
    expect(res.body).toMatchObject({ hospitalName: 'Hospital B', city: 'Karachi', postedBy: 'PERSON' });
  });

  it('checks what was typed and says what is wrong', async () => {
    const asker = await as(asma.email);
    const wrong: [object, RegExp][] = [
      [{ bloodGroup: 'C+' }, /blood group/],
      [{ unitsNeeded: 0 }, /at least 1/],
      [{ unitsNeeded: rules.MAX_UNITS_PER_APPEAL + 1 }, /up to/],
      [{ urgency: 'NOW' }, /urgent/],
      [{ reason: 'BECAUSE' }, /needed for/],
      [{ neededBy: inDays(-3) }, /in the past/],
      [{ neededBy: inDays(rules.APPEAL_MAX_DAYS_AHEAD + 1) }, /days ahead/],
      [{ neededBy: '2026-02-31' }, /real date/],
      [{ hospitalName: 'Call 0321-1234567' }, /phone number/],
      [{ hospitalName: '<script>alert(1)</script>' }, /letters, digits/],
      [{ hospitalName: null }, /name of the hospital/],
      [{ city: 'Atlantis' }, /city/],
      [{ hospitalId: 'no-such-hospital' }, /from the list/],
      [{ contactPhone: '12345' }, /Phone/],
      [{ contactNote: 'x'.repeat(201) }, /under 200/],
      [{ confirm: false }, /Tick the box/],
    ];
    for (const [changes, message] of wrong) {
      const res = await asker.post('/api/appeals', form(changes));
      expect(res.status, JSON.stringify(changes)).toBe(400);
      expect(res.body.error).toMatch(message);
    }
    expect(await prisma.appeal.count()).toBe(0);
  });

  it('stops one person from filling the board', async () => {
    const first = await post();
    const again = await (await as(asma.email)).post('/api/appeals', form());
    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({ appealId: first });
    await post({ bloodGroup: 'O-' });
    const third = await (await as(asma.email)).post('/api/appeals', form({ bloodGroup: 'A-' }));
    expect(third.status).toBe(409);
    expect(third.body.error).toMatch(/already have 2 open appeals/);
    // Closing one makes room again.
    await (await as(asma.email)).post(`/api/appeals/${first}/close`, { outcome: 'CLOSED' });
    await post({ bloodGroup: 'A-' });
  });

  it('lets hospital staff post for their own hospital only', async () => {
    const ward = await as('ward-a@test.local');
    const res = await ward.post('/api/appeals', form({ hospitalName: 'Hospital B', city: 'Karachi', hospitalId: hospitals.b.id, contactName: 'Blood desk, Ward 4' }));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ hospitalName: 'Hospital A', city: 'Lahore', postedBy: 'HOSPITAL' });
    expect(res.body.viewer.contact.name).toBe('Blood desk, Ward 4');
    const saved = await prisma.appeal.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(saved.hospitalId).toBe(hospitals.a.id);
    // A colleague at the same hospital manages it too. Another hospital cannot.
    expect((await see(res.body.id, 'ward-a@test.local')).viewer.isOwner).toBe(true);
    expect((await see(res.body.id, 'ward-b@test.local')).viewer).toMatchObject({ isOwner: false, contact: null, offers: null });
    expect((await (await as('ward-b@test.local')).post(`/api/appeals/${res.body.id}/close`, { outcome: 'CLOSED' })).status).toBe(404);
  });

  it('ties a hospital appeal to one of its own open requests', async () => {
    const ward = await as('ward-a@test.local');
    const ask = (body: object) => ward.post('/api/requests', { patientRef: 'MR-2026-00001', bloodGroup: 'B-', unitsRequested: 3, urgency: 'URGENT', reason: 'SURGERY', neededBy: inDays(1), ...body });
    const mine = (await ask({})).body;
    expect(mine.can.appeal).toBe(true);
    const theirs = (await (await as('ward-b@test.local')).post('/api/requests', { patientRef: 'MR-2026-00002', bloodGroup: 'B-', unitsRequested: 1, urgency: 'URGENT', reason: 'SURGERY', neededBy: inDays(1) })).body;

    expect((await ward.get('/api/appeals/options')).body.requests.map((r: { id: string }) => r.id)).toEqual([mine.id]);
    expect((await ward.post('/api/appeals', form({ bloodGroup: 'B-', requestId: theirs.id }))).status).toBe(404);
    expect((await ward.post('/api/appeals', form({ bloodGroup: 'O+', requestId: mine.id }))).body.error).toMatch(/same blood group/);
    const made = await ward.post('/api/appeals', form({ bloodGroup: 'B-', requestId: mine.id }));
    expect(made.status).toBe(201);
    expect(made.body.viewer.request).toEqual({ id: mine.id, number: mine.number });
    const twice = await ward.post('/api/appeals', form({ bloodGroup: 'B-', requestId: mine.id }));
    expect(twice.status).toBe(409);
    expect(twice.body.appealId).toBe(made.body.id);

    // The request screen now shows its appeal, and offers no second one.
    const shown = (await ward.get(`/api/requests/${mine.id}`)).body;
    expect(shown.appeal).toEqual({ id: made.body.id, number: made.body.number, state: 'OPEN' });
    expect(shown.can.appeal).toBe(false);
    expect((await ward.get('/api/appeals/options')).body.requests).toEqual([]);
  });

  it('tells the form what this account may do', async () => {
    const person = (await (await as(asma.email)).get('/api/appeals/options')).body;
    expect(person).toMatchObject({ canPost: true, kind: 'PERSON', name: 'Asma Poster', phone: asma.phone, ownHospital: null, requests: [] });
    expect(person.hospitals.map((h: { name: string }) => h.name)).toEqual(['Hospital A', 'Hospital B']);
    expect(person.cities).toContain('Lahore');
    const ward = (await (await as('ward-a@test.local')).get('/api/appeals/options')).body;
    expect(ward).toMatchObject({ canPost: true, kind: 'HOSPITAL', phone: null, ownHospital: { name: 'Hospital A', city: 'Lahore' } });
    expect((await (await as('bank@test.local')).get('/api/appeals/options')).body).toMatchObject({ canPost: false, kind: null });
    expect((await visitor().get('/api/appeals/options')).status).toBe(401);
  });
});

describe('a donor offers to give blood', () => {
  it('needs a donor account, and a tick to share the phone number', async () => {
    const id = await post();
    expect((await visitor().post(`/api/appeals/${id}/offers`, { agree: true })).status).toBe(401);
    for (const email of ['ward-a@test.local', 'bank@test.local', 'auditor@test.local']) {
      expect((await offer(id, email)).status, email).toBe(403);
    }
    expect((await offer(id, unverified.email)).body.error).toMatch(/no donor record/);
    const noTick = await (await as(omar.email)).post(`/api/appeals/${id}/offers`, {});
    expect(noTick.status).toBe(400);
    expect(noTick.body.error).toMatch(/Tick the box/);
    expect(await prisma.appealOffer.count()).toBe(0);
  });

  it('shows each side the other\'s number once the offer is made, and nobody else', async () => {
    const id = await post();
    // Before: the donor is told he can offer, and gets no contact.
    expect((await see(id, omar.email)).viewer).toMatchObject({ canOffer: true, whyNot: null, contact: null, offer: null, offers: null, moderation: null });

    const res = await offer(id, omar.email);
    expect(res.status).toBe(201);
    expect(res.body.viewer).toMatchObject({
      canOffer: false, offer: { status: 'OFFERED' }, offers: null,
      contact: { name: 'Asma Poster', phone: '0321-1234567', note: 'Ward 4, ask at reception' },
    });
    expect(res.body.viewer.can.withdraw).toBe(true);
    expect(res.body.donorsOffered).toBe(1);

    // The person who posted the appeal sees who came forward.
    expect((await see(id, asma.email)).viewer.offers).toEqual([
      expect.objectContaining({ name: 'Omar Donor', bloodGroup: 'O-', city: 'Lahore', phone: omar.phone, status: 'OFFERED' }),
    ]);
    // Another donor, and a visitor, see a count and nothing more.
    const other = await see(id, bina.email);
    expect(other.viewer).toMatchObject({ contact: null, offers: null });
    const publicPage = await visitor().get(`/api/appeals/${id}`);
    expect(publicPage.body.donorsOffered).toBe(1);
    expect(JSON.stringify([other, publicPage.body])).not.toMatch(/Omar|0321|0300/);

    // The log says that numbers were shared, and holds no number itself.
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'OFFER' } });
    expect(log).toMatchObject({ userId: omar.userId, entity: 'Appeal', entityId: id, detail: 'contact details shared both ways' });
  });

  it('refuses a donor whose blood would not suit, who gave too recently, or who posted the appeal', async () => {
    const id = await post({ bloodGroup: 'B+' });
    // AB positive cannot be given to a B positive patient.
    const unsuited = await see(id, abid.email);
    expect(unsuited.viewer).toMatchObject({ canOffer: false, whyNot: expect.stringMatching(/AB\+.*cannot be given.*B\+/) });
    expect((await offer(id, abid.email)).status).toBe(409);
    // Ten days after a donation is far too soon.
    expect((await offer(id, recent.email)).body.error).toMatch(/Too soon after the last donation/);
    expect((await offer(id, asma.email)).body.error).toMatch(/your own appeal/);
    expect((await see(id, 'ward-a@test.local')).viewer.whyNot).toMatch(/donor account/);
    expect(await prisma.appealOffer.count()).toBe(0);
  });

  it('accepts an offer only once, and lets the donor take it back and offer again', async () => {
    const id = await post();
    await offer(id, omar.email);
    expect((await offer(id, omar.email)).body.error).toMatch(/already offered/);

    const back = await (await as(omar.email)).post(`/api/appeals/${id}/offers/withdraw`);
    expect(back.status).toBe(200);
    // The numbers stop being sent, both ways.
    expect(back.body.viewer).toMatchObject({ contact: null, offer: { status: 'WITHDRAWN' }, canOffer: true });
    expect((await see(id, asma.email)).viewer.offers).toEqual([expect.objectContaining({ name: 'Omar Donor', status: 'WITHDRAWN', phone: null })]);
    expect((await (await as(omar.email)).post(`/api/appeals/${id}/offers/withdraw`)).status).toBe(409);

    expect((await offer(id, omar.email)).status).toBe(201);
    expect(await prisma.appealOffer.count()).toBe(1);
  });

  it('stops taking offers when there are enough donors to phone', async () => {
    const id = await post({ unitsNeeded: 1, bloodGroup: 'AB+' });
    const extra = await Promise.all(Array.from({ length: rules.OFFERS_PER_BAG }, (_, n) => makePerson(`Extra Donor ${n}`, { group: 'O-' })));
    for (const donor of extra) expect((await offer(id, donor.email)).status).toBe(201);
    const full = await visitor().get(`/api/appeals/${id}`);
    expect(full.body).toMatchObject({ donorsOffered: rules.OFFERS_PER_BAG, takingOffers: false });
    expect((await offer(id, omar.email)).body.error).toMatch(/Enough donors have offered/);
    // One steps back, and there is room for another.
    await (await as(extra[0]!.email)).post(`/api/appeals/${id}/offers/withdraw`);
    expect((await offer(id, omar.email)).status).toBe(201);
  });

  it('limits how many offers one donor can have open, so nobody collects phone numbers', async () => {
    const posters = await Promise.all(Array.from({ length: rules.MAX_OPEN_OFFERS_PER_DONOR + 1 }, (_, n) => makePerson(`Other Poster ${n}`)));
    const appeals = await Promise.all(posters.map((p) => makeAppeal(p.userId, { group: 'AB+' })));
    for (const appeal of appeals.slice(0, -1)) expect((await offer(appeal.id, omar.email)).status).toBe(201);
    const last = appeals.at(-1)!;
    const refused = await offer(last.id, omar.email);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatch(/offered on 3 appeals already/);
    expect((await see(last.id, omar.email)).viewer.contact).toBeNull();
    // An offer on an appeal that has ended no longer counts.
    await prisma.appeal.update({ where: { id: appeals[0]!.id }, data: { status: 'FULFILLED' } });
    expect((await offer(last.id, omar.email)).status).toBe(201);
  });

  it('stops sending phone numbers when the appeal ends', async () => {
    const id = await post();
    await offer(id, omar.email);
    await (await as(asma.email)).post(`/api/appeals/${id}/close`, { outcome: 'CLOSED' });
    const donorView = await see(id, omar.email);
    expect(donorView.state).toBe('CLOSED');
    expect(donorView.viewer).toMatchObject({ contact: null, canOffer: false, whyNot: 'This appeal has ended' });
    expect((await see(id, asma.email)).viewer.offers[0]).toMatchObject({ name: 'Omar Donor', phone: null });
    expect((await offer(id, bina.email)).status).toBe(409);
  });
});

describe('the person who posted the appeal', () => {
  it('records who gave blood, and the appeal closes itself with the last bag', async () => {
    const id = await post({ unitsNeeded: 2 });
    await offer(id, omar.email);
    await offer(id, bina.email);
    const owner = await as(asma.email);
    const offers = (await see(id, asma.email)).viewer.offers as { id: string; name: string }[];
    const idOf = (name: string) => offers.find((o) => o.name === name)!.id;
    const mark = (name: string, status: string) => owner.post(`/api/appeals/${id}/offers/${idOf(name)}/mark`, { status });

    const first = await mark('Omar Donor', 'DONATED');
    expect(first.body).toMatchObject({ unitsDonated: 1, unitsStillNeeded: 1, state: 'OPEN', donorsOffered: 1 });
    // A wrong click can be undone.
    expect((await mark('Omar Donor', 'OFFERED')).body.unitsDonated).toBe(0);
    expect((await mark('Omar Donor', 'NOT_NEEDED')).body.donorsOffered).toBe(1);
    expect((await offer(id, omar.email)).body.error).toMatch(/has enough donors/);
    expect((await mark('Omar Donor', 'OFFERED')).status).toBe(200);
    expect((await mark('Omar Donor', 'EATEN')).status).toBe(400);

    await mark('Omar Donor', 'DONATED');
    const last = await mark('Bina Donor', 'DONATED');
    expect(last.body).toMatchObject({ unitsDonated: 2, unitsStillNeeded: 0, state: 'FULFILLED' });
    expect((await visitor().get('/api/appeals')).body.total).toBe(0);
    expect((await mark('Bina Donor', 'OFFERED')).body.error).toMatch(/has ended/);
  });

  it('cannot speak for a donor who took the offer back, and nobody else can mark offers', async () => {
    const id = await post();
    await offer(id, omar.email);
    const offerId = (await see(id, asma.email)).viewer.offers[0].id;
    const path = `/api/appeals/${id}/offers/${offerId}/mark`;
    for (const email of [omar.email, bina.email, 'bank@test.local']) {
      expect((await (await as(email)).post(path, { status: 'DONATED' })).status, email).toBe(404);
    }
    expect((await visitor().post(path, { status: 'DONATED' })).status).toBe(401);
    await (await as(omar.email)).post(`/api/appeals/${id}/offers/withdraw`);
    expect((await (await as(asma.email)).post(path, { status: 'DONATED' })).status).toBe(409);
    expect((await (await as(asma.email)).post(`/api/appeals/${id}/offers/nope/mark`, { status: 'DONATED' })).status).toBe(404);
  });

  it('changes the number of bags, the urgency and the date, within the rules', async () => {
    const id = await post({ unitsNeeded: 3 });
    const owner = await as(asma.email);
    const changed = await owner.patch(`/api/appeals/${id}`, { unitsNeeded: 4, urgency: 'EMERGENCY', neededBy: inDays(5) });
    expect(changed.body).toMatchObject({ unitsNeeded: 4, urgency: 'EMERGENCY', neededBy: inDays(5) });
    expect((await owner.patch(`/api/appeals/${id}`, { unitsNeeded: 4, urgency: 'EMERGENCY', neededBy: inDays(-4) })).status).toBe(400);
    expect((await owner.patch(`/api/appeals/${id}`, { unitsNeeded: 99, urgency: 'EMERGENCY', neededBy: inDays(1) })).status).toBe(400);
    // Not below what was already given.
    await offer(id, omar.email);
    const offerId = (await see(id, asma.email)).viewer.offers[0].id;
    await owner.post(`/api/appeals/${id}/offers/${offerId}/mark`, { status: 'DONATED' });
    expect((await owner.patch(`/api/appeals/${id}`, { unitsNeeded: 1, urgency: 'URGENT', neededBy: inDays(1) })).body.error).toMatch(/already been given/);
    // To everyone else the appeal cannot be changed, as if it were not there.
    expect((await (await as(omar.email)).patch(`/api/appeals/${id}`, { unitsNeeded: 1, urgency: 'ROUTINE', neededBy: inDays(1) })).status).toBe(404);
    expect((await visitor().post(`/api/appeals/${id}/close`, { outcome: 'CLOSED' })).status).toBe(401);
  });

  it('brings an appeal that ran out of time back by giving it a new date', async () => {
    const old = await makeAppeal(asma.userId, { inDays: -5 });
    expect((await see(old.id, asma.email)).state).toBe('EXPIRED');
    const again = await (await as(asma.email)).patch(`/api/appeals/${old.id}`, { unitsNeeded: 2, urgency: 'URGENT', neededBy: inDays(1) });
    expect(again.body.state).toBe('OPEN');
    expect((await visitor().get('/api/appeals')).body.total).toBe(1);
  });

  it('closes an appeal once: found, or no longer needed', async () => {
    const id = await post();
    const owner = await as(asma.email);
    expect((await owner.post(`/api/appeals/${id}/close`, { outcome: 'MAYBE' })).status).toBe(400);
    const closed = await owner.post(`/api/appeals/${id}/close`, { outcome: 'FULFILLED' });
    expect(closed.body.state).toBe('FULFILLED');
    expect(closed.body.viewer.can).toMatchObject({ edit: false, close: false });
    expect((await owner.post(`/api/appeals/${id}/close`, { outcome: 'CLOSED' })).status).toBe(409);
    expect((await owner.patch(`/api/appeals/${id}`, { unitsNeeded: 2, urgency: 'URGENT', neededBy: inDays(1) })).status).toBe(409);
  });

  it('finds their appeals and offers in one place', async () => {
    const id = await post();
    const other = await makeAppeal(omar.userId, { group: 'A+' });
    await offer(other.id, asma.email);
    const mine = (await (await as(asma.email)).get('/api/appeals/mine')).body;
    expect(mine.canPost).toBe(true);
    expect(mine.posted.map((a: { id: string }) => a.id)).toEqual([id]);
    expect(mine.offers).toEqual([expect.objectContaining({ status: 'OFFERED', appeal: expect.objectContaining({ id: other.id }) })]);
    expect(JSON.stringify(mine)).not.toMatch(/0321|0300/);
    expect((await visitor().get('/api/appeals/mine')).status).toBe(401);

    const summary = (await (await as(asma.email)).get('/api/appeals/summary')).body;
    // Asma is A positive. Omar's appeal is for an A positive patient, and her own does not count.
    expect(summary).toMatchObject({ open: 2, emergencies: 0, forYou: { bloodGroup: 'A+', canHelp: 1 }, mine: { open: 1, offersWaiting: 0 } });
    expect((await visitor().get('/api/appeals/summary')).body).toEqual({ open: 2, emergencies: 0 });
  });
});

describe('direct requests to donors', () => {
  const listed = async (id: string, email = asma.email, query = '') => (await (await as(email)).get(`/api/appeals/${id}/donors${query}`)).body;
  const allow = async (email: string, open = true) => (await as(email)).post('/api/appeals/availability', { open });
  const ask = async (id: string, handle: string, email = asma.email) => (await as(email)).post(`/api/appeals/${id}/donors/ask`, { handle });

  beforeEach(async () => {
    await prisma.donor.updateMany({ data: { openToRequests: false } });
  });

  it('shows only donors who switched it on, and nothing that says who they are', async () => {
    const id = await post({ bloodGroup: 'B+' });
    expect(await listed(id)).toMatchObject({ canAsk: true, total: 0, donors: [] });

    // The switch is the donor's own. An account without a donor record has none.
    expect((await allow(omar.email)).body).toEqual({ openToRequests: true });
    expect((await allow(unverified.email)).status).toBe(403);
    expect((await allow('bank@test.local')).status).toBe(403);
    expect((await (await as(omar.email)).post('/api/appeals/availability', { open: 'yes' })).status).toBe(400);
    expect((await (await as(omar.email)).get('/api/appeals/mine')).body.openToRequests).toBe(true);
    expect((await prisma.auditLog.findFirstOrThrow({ where: { action: 'DIRECT_REQUESTS_ON' } })).userId).toBe(omar.userId);

    const list = await listed(id);
    expect(list.total).toBe(1);
    expect(Object.keys(list.donors[0]).sort()).toEqual(['bloodGroup', 'city', 'experience', 'handle', 'sameCity', 'sameGroup']);
    expect(list.donors[0]).toMatchObject({ bloodGroup: 'O-', city: 'Lahore', sameCity: true, sameGroup: false, experience: 'NEW' });
    expect(JSON.stringify(list)).not.toMatch(new RegExp(`Omar|0300|${omar.donorId}|${omar.userId}`));

    // Switched off again, the donor is gone from the list.
    await allow(omar.email, false);
    expect((await listed(id)).total).toBe(0);
  });

  it('lists only donors who could really give, best match first, and never the owner', async () => {
    for (const person of [asma, omar, bina, abid, recent]) await allow(person.email);
    const far = await makePerson('Far Donor', { group: 'B+' });
    await prisma.donor.update({ where: { id: far.donorId! }, data: { city: 'Karachi', openToRequests: true } });
    const tooOld = await makePerson('Senior Donor', { group: 'B+', born: '1950-01-01' });
    await prisma.donor.update({ where: { id: tooOld.donorId! }, data: { openToRequests: true } });

    const id = await post({ bloodGroup: 'B+' });
    // Bina (B+, Lahore), Omar (O-, Lahore), then the donor in Karachi. Not Abid (AB+ does not suit),
    // not the one who gave ten days ago, not the one over the age limit, and not Asma herself (A+ anyway).
    const list = await listed(id);
    expect(list.donors.map((d: { bloodGroup: string; city: string }) => `${d.bloodGroup} ${d.city}`)).toEqual(['B+ Lahore', 'O- Lahore', 'B+ Karachi']);
    expect((await listed(id, asma.email, '?city=Karachi')).donors).toHaveLength(1);

    // Only the owner may look. To anyone else the appeal's donor list does not exist.
    expect((await (await as(omar.email)).get(`/api/appeals/${id}/donors`)).status).toBe(404);
    expect((await (await as('bank@test.local')).get(`/api/appeals/${id}/donors`)).status).toBe(404);
    expect((await visitor().get(`/api/appeals/${id}/donors`)).status).toBe(401);
  });

  it('delivers the request to the donor, who says yes, and only then are numbers shared', async () => {
    await allow(omar.email);
    const id = await post({ bloodGroup: 'B+' });
    const { handle } = (await listed(id)).donors[0];
    const sent = await ask(id, handle);
    expect(sent.status).toBe(201);
    // The owner sees that a donor was asked: blood group and city, no name, no number.
    expect(sent.body.viewer.offers).toEqual([expect.objectContaining({ status: 'INVITED', direct: true, name: null, phone: null, bloodGroup: 'O-', city: 'Lahore' })]);
    expect(sent.body.donorsOffered).toBe(0);
    // Asked once: the donor is no longer in the list, and the same handle does not work twice.
    expect((await listed(id)).total).toBe(0);
    expect((await ask(id, handle)).status).toBe(409);

    // The donor finds it in their account.
    const inbox = (await (await as(omar.email)).get('/api/appeals/mine')).body.offers;
    expect(inbox).toEqual([expect.objectContaining({ status: 'INVITED', direct: true, appeal: expect.objectContaining({ id }) })]);
    expect((await (await as(omar.email)).get('/api/appeals/summary')).body.forYou.requests).toBe(1);
    const before = await see(id, omar.email);
    expect(before.viewer).toMatchObject({ offer: { status: 'INVITED', direct: true }, canOffer: true, contact: null, can: { decline: true, withdraw: false } });

    const yes = await offer(id, omar.email);
    expect(yes.status).toBe(201);
    expect(yes.body.viewer).toMatchObject({ offer: { status: 'OFFERED', direct: true }, contact: { name: 'Asma Poster', phone: '0321-1234567' } });
    expect((await see(id, asma.email)).viewer.offers[0]).toMatchObject({ status: 'OFFERED', name: 'Omar Donor', phone: omar.phone });
    const actions = (await prisma.auditLog.findMany({ where: { entity: 'Appeal', entityId: id }, orderBy: { createdAt: 'asc' } })).map((l) => l.action);
    expect(actions).toEqual(['CREATE', 'DIRECT_REQUEST', 'DIRECT_REQUEST_ACCEPTED']);
  });

  it('lets the donor say no, without the person who asked learning who it was', async () => {
    await allow(bina.email);
    const id = await post({ bloodGroup: 'B+' });
    await ask(id, (await listed(id)).donors[0].handle);
    const no = await (await as(bina.email)).post(`/api/appeals/${id}/offers/decline`);
    expect(no.status).toBe(200);
    expect(no.body.viewer).toMatchObject({ offer: { status: 'DECLINED' }, contact: null });
    expect((await (await as(bina.email)).post(`/api/appeals/${id}/offers/decline`)).status).toBe(409);

    const owner = await see(id, asma.email);
    expect(owner.viewer.offers[0]).toMatchObject({ status: 'DECLINED', name: null, phone: null });
    expect(JSON.stringify(owner)).not.toMatch(/Bina|0300/);
    // The owner cannot turn a "no" into anything else, and the donor is not offered again.
    const mark = await (await as(asma.email)).post(`/api/appeals/${id}/offers/${owner.viewer.offers[0].id}/mark`, { status: 'DONATED' });
    expect(mark.status).toBe(409);
    expect((await listed(id)).total).toBe(0);
    // Changing their mind is the donor's to do.
    expect((await offer(id, bina.email)).status).toBe(201);
  });

  it('refuses a made-up handle, a handle from another appeal, and anyone who is not the owner', async () => {
    await allow(omar.email);
    const id = await post({ bloodGroup: 'B+' });
    const other = await post({ bloodGroup: 'AB+' });
    const { handle } = (await listed(id)).donors[0];
    const otherHandle = (await listed(other)).donors[0].handle;
    expect(otherHandle).not.toBe(handle);
    expect((await ask(id, otherHandle)).status).toBe(409);
    expect((await ask(id, omar.donorId!)).status).toBe(409);
    expect((await ask(id, '')).status).toBe(400);
    expect((await ask(id, handle, bina.email)).status).toBe(404);
    expect((await visitor().post(`/api/appeals/${id}/donors/ask`, { handle })).status).toBe(401);
    // The donor switches it off between the list and the click.
    await allow(omar.email, false);
    expect((await ask(id, handle)).body.error).toMatch(/no longer available/);
    expect(await prisma.appealOffer.count()).toBe(0);
  });

  it('caps direct requests per appeal, and leaves a donor alone who has several unanswered', async () => {
    const many = await Promise.all(Array.from({ length: rules.DIRECT_REQUESTS_PER_BAG + 1 }, (_, n) => makePerson(`Listed Donor ${n}`, { group: 'O-' })));
    await prisma.donor.updateMany({ where: { id: { in: many.map((m) => m.donorId!) } }, data: { openToRequests: true } });
    const id = await post({ bloodGroup: 'B+', unitsNeeded: 1 });
    for (let n = 0; n < rules.DIRECT_REQUESTS_PER_BAG; n++) {
      const res = await ask(id, (await listed(id)).donors[0].handle);
      expect(res.status, `request ${n + 1}`).toBe(201);
      expect(res.body.viewer.directRequestsLeft).toBe(rules.DIRECT_REQUESTS_PER_BAG - n - 1);
    }
    const full = await listed(id);
    expect(full).toMatchObject({ canAsk: false, donors: [], whyNot: expect.stringMatching(/asked 5 donors directly/) });

    // One donor, asked under three appeals, is not shown under a fourth until they answer.
    await emptyAppeals();
    await prisma.donor.updateMany({ data: { openToRequests: false } });
    await allow(omar.email);
    const posters = await Promise.all(Array.from({ length: rules.MAX_WAITING_REQUESTS_PER_DONOR + 1 }, (_, n) => makePerson(`Asking Poster ${n}`)));
    const appeals = await Promise.all(posters.map((p) => makeAppeal(p.userId, { group: 'AB+' })));
    for (let n = 0; n < rules.MAX_WAITING_REQUESTS_PER_DONOR; n++) {
      const email = posters[n]!.email;
      expect((await ask(appeals[n]!.id, (await listed(appeals[n]!.id, email)).donors[0].handle, email)).status).toBe(201);
    }
    const last = posters.at(-1)!;
    expect((await listed(appeals.at(-1)!.id, last.email)).total).toBe(0);
    await (await as(omar.email)).post(`/api/appeals/${appeals[0]!.id}/offers/decline`);
    expect((await listed(appeals.at(-1)!.id, last.email)).total).toBe(1);
  });

  it('stops when the appeal has ended or has enough donors to phone', async () => {
    await allow(omar.email);
    const id = await post({ bloodGroup: 'AB+', unitsNeeded: 1 });
    const { handle } = (await listed(id)).donors[0];
    const extra = await Promise.all(Array.from({ length: rules.OFFERS_PER_BAG }, (_, n) => makePerson(`Keen Donor ${n}`, { group: 'O-' })));
    for (const donor of extra) await offer(id, donor.email);
    expect(await listed(id)).toMatchObject({ canAsk: false, whyNot: expect.stringMatching(/enough donors to phone/) });
    expect((await ask(id, handle)).status).toBe(409);
    await (await as(asma.email)).post(`/api/appeals/${id}/close`, { outcome: 'FULFILLED' });
    expect((await listed(id)).whyNot).toBe('This appeal has ended');
  });
});

describe('reports and the blood bank', () => {
  it('takes a report from a signed-in person, once, and not from the owner', async () => {
    const id = await post();
    expect((await visitor().post(`/api/appeals/${id}/report`, { reason: 'FAKE' })).status).toBe(401);
    expect((await (await as(asma.email)).post(`/api/appeals/${id}/report`, { reason: 'FAKE' })).status).toBe(403);
    expect((await (await as(omar.email)).post(`/api/appeals/${id}/report`, { reason: 'NONSENSE' })).status).toBe(400);
    const sent = await (await as(omar.email)).post(`/api/appeals/${id}/report`, { reason: 'ASKS_FOR_MONEY', note: 'Asked me to pay for a taxi first' });
    expect(sent.status).toBe(201);
    expect(sent.body.viewer).toMatchObject({ reported: true, moderation: null });
    expect((await (await as(omar.email)).post(`/api/appeals/${id}/report`, { reason: 'FAKE' })).status).toBe(409);
    // The person who posted it is not told about the report.
    expect(JSON.stringify(await see(id, asma.email))).not.toMatch(/ASKS_FOR_MONEY|taxi/);
  });

  it('shows the blood bank and the auditor every appeal, and the reports first', async () => {
    const reported = await post();
    await makeAppeal(omar.userId, { group: 'A+' });
    await makeAppeal(omar.userId, { group: 'A-', status: 'REMOVED' });
    await makeAppeal(omar.userId, { group: 'B-', inDays: -9 });
    await (await as(bina.email)).post(`/api/appeals/${reported}/report`, { reason: 'FAKE' });

    for (const email of [asma.email, 'ward-a@test.local', 'lab@test.local']) {
      expect((await (await as(email)).get('/api/appeals/manage')).status, email).toBe(403);
    }
    expect((await visitor().get('/api/appeals/manage')).status).toBe(401);

    const bank = await as('bank@test.local');
    const count = async (view: string) => (await bank.get(`/api/appeals/manage?view=${view}`)).body.total;
    expect([await count('open'), await count('reported'), await count('ended'), await count('removed'), await count('all')]).toEqual([2, 1, 1, 1, 4]);
    const list = (await bank.get('/api/appeals/manage?view=reported')).body;
    expect(list.items[0]).toMatchObject({ id: reported, postedByName: 'Asma Poster', reports: 1 });
    expect(list.reported).toBe(1);
    expect((await (await as('auditor@test.local')).get('/api/appeals/manage')).status).toBe(200);
    expect((await bank.get('/api/appeals/summary')).body.reported).toBe(1);

    // On the appeal itself: who posted it, the reports, and the phone number masked.
    const detail = await see(reported, 'bank@test.local');
    expect(detail.viewer.moderation).toMatchObject({ postedByName: 'Asma Poster', contactPhone: '0321-*****67', reports: [{ reason: 'FAKE', note: null }] });
    expect(detail.viewer).toMatchObject({ contact: null, offers: null, can: { remove: true, restore: false, edit: false } });
    expect(JSON.stringify(detail)).not.toContain('0321-1234567');
  });

  it('lets the blood bank take an appeal down with a reason, and put it back', async () => {
    const id = await post();
    await offer(id, omar.email);
    const path = `/api/appeals/${id}/remove`;
    for (const email of ['auditor@test.local', 'ward-a@test.local', 'lab@test.local', asma.email]) {
      expect((await (await as(email)).post(path, { reason: 'Looks made up' })).status, email).toBe(403);
    }
    const bank = await as('bank@test.local');
    expect((await bank.post(path, { reason: 'no' })).status).toBe(400);
    const gone = await bank.post(path, { reason: 'The hospital says it has no such patient' });
    expect(gone.body.state).toBe('REMOVED');
    expect(gone.body.viewer.moderation.removedBy).toBe('bank');
    expect((await bank.post(path, { reason: 'Again, to be sure' })).status).toBe(409);

    // Off the board, gone for the public and for the donor who offered. The owner is told why.
    expect((await visitor().get('/api/appeals')).body.total).toBe(0);
    expect((await visitor().get(`/api/appeals/${id}`)).status).toBe(404);
    expect((await (await as(omar.email)).get(`/api/appeals/${id}`)).status).toBe(404);
    expect((await offer(id, bina.email)).status).toBe(404);
    const owner = await see(id, asma.email);
    expect(owner.viewer).toMatchObject({ removeNote: 'The hospital says it has no such patient', can: { edit: false, close: false } });
    expect(owner.viewer.offers[0].phone).toBeNull();
    expect((await prisma.auditLog.findFirstOrThrow({ where: { action: 'REMOVE' } })).detail).toBe('The hospital says it has no such patient');

    expect((await (await as('auditor@test.local')).post(`/api/appeals/${id}/restore`)).status).toBe(403);
    const back = await bank.post(`/api/appeals/${id}/restore`);
    expect(back.body.state).toBe('OPEN');
    expect((await visitor().get('/api/appeals')).body.total).toBe(1);
    expect((await bank.post(`/api/appeals/${id}/restore`)).status).toBe(409);
  });
});
