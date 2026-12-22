// Tests for hospital blood requests: who may ask, decide, send and receive,
// that one hospital never sees another's requests, that the right bags are
// chosen, and that a request can only move one step at a time. They need a
// throwaway PostgreSQL database in DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { addDays, bankToday, dayString } = await import('./lib/dates.js');
const { MAX_DAYS_AHEAD, MAX_UNITS_PER_REQUEST, SHELF_LIFE_DAYS } = await import('./lib/rules.js');
const { emptyDatabase, emptySupply } = await import('./test-support/db.js');
const { freshAddress, makeBag, makeStaff, sessions } = await import('./test-support/supply.js');
const app = createApp();
const signIn = sessions(app);

type Agent = Awaited<ReturnType<typeof signIn>>;
const inDays = (days: number) => dayString(addDays(bankToday(), days))!;
let hospitals: Awaited<ReturnType<typeof makeStaff>>;
let patientCounter = 0;

/** What a ward types into the form. Each call is for a new patient unless told otherwise. */
const form = (changes: object = {}) => ({
  patientRef: `MR-2026-${String(++patientCounter).padStart(5, '0')}`,
  bloodGroup: 'O+',
  unitsRequested: 2,
  urgency: 'ROUTINE',
  reason: 'SURGERY',
  neededBy: inDays(1),
  ...changes,
});

const ask = (ward: Agent, changes: object = {}) => ward.post('/api/requests').set('X-Forwarded-For', freshAddress()).send(form(changes));

/** Files a request as a ward of hospital A and returns its id. */
async function newRequest(changes: object = {}, email = 'ward-a@test.local'): Promise<string> {
  const res = await ask(await signIn(email), changes);
  expect(res.status).toBe(201);
  return res.body.id;
}

const statusOf = async (id: string) => (await prisma.bloodRequest.findUniqueOrThrow({ where: { id } })).status;
const bagStatus = async (id: string) => (await prisma.bloodUnit.findUniqueOrThrow({ where: { id } })).status;

beforeAll(async () => {
  await emptyDatabase();
  hospitals = await makeStaff();
});

beforeEach(async () => {
  await emptySupply();
  await prisma.donor.deleteMany();
});

afterAll(async () => {
  await emptyDatabase();
  await prisma.$disconnect();
});

describe('a hospital asks for blood', () => {
  it('files the request under the hospital of the signed-in account', async () => {
    const ward = await signIn('ward-a@test.local');
    const res = await ask(ward, { patientRef: 'mr-2026-00042', ward: 'Ward 4', notes: 'Operation at 8 am' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      hospital: 'Hospital A', patientRef: 'MR-2026-00042', status: 'PENDING', unitsRequested: 2, unitsApproved: null,
      ward: 'Ward 4', requestedBy: 'ward-a',
    });
    expect(res.body.number).toMatch(/^REQ-\d{4}-\d{6}$/);
    expect(res.body.events.map((e: { kind: string }) => e.kind)).toEqual(['SUBMITTED']);
  });

  it("ignores a hospital named in the form: nobody can ask in another hospital's name", async () => {
    const res = await ask(await signIn('ward-a@test.local'), { hospitalId: hospitals.b.id, status: 'APPROVED', unitsApproved: 2 });
    expect(res.status).toBe(201);
    const saved = await prisma.bloodRequest.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(saved).toMatchObject({ hospitalId: hospitals.a.id, status: 'PENDING', unitsApproved: null });
  });

  it('checks what was typed and says what is wrong', async () => {
    const ward = await signIn('ward-a@test.local');
    const cases: [object, RegExp][] = [
      [{ patientRef: 'x' }, /patient's hospital number/],
      [{ patientRef: 'Ali Khan <script>' }, /patient's hospital number/],
      [{ bloodGroup: 'Z+' }, /blood group/],
      [{ unitsRequested: 0 }, /at least 1 bag/],
      [{ unitsRequested: MAX_UNITS_PER_REQUEST + 1 }, /up to 10 bags/],
      [{ unitsRequested: 1.5 }, /whole number/],
      [{ urgency: 'YESTERDAY' }, /how urgent/],
      [{ reason: 'BECAUSE' }, /needed for/],
      [{ neededBy: '2026-02-31' }, /not a real date/],
      [{ neededBy: inDays(-2) }, /in the past/],
      [{ neededBy: inDays(MAX_DAYS_AHEAD + 1) }, /days ahead/],
      [{ notes: 'x'.repeat(501) }, /under 500/],
    ];
    for (const [changes, message] of cases) {
      const res = await ask(ward, changes);
      expect(res.status, JSON.stringify(changes)).toBe(400);
      expect(res.body.error).toMatch(message);
    }
    expect(await prisma.bloodRequest.count()).toBe(0);
  });

  it('allows one open request per patient at a time', async () => {
    const ward = await signIn('ward-a@test.local');
    const first = await ask(ward, { patientRef: 'MR-7' });
    const second = await ask(ward, { patientRef: 'mr-7', unitsRequested: 4 });
    expect(second.status).toBe(409);
    expect(second.body.error).toContain(first.body.number);
    expect(second.body.requestId).toBe(first.body.id);
    // The same patient number at another hospital is another patient.
    expect((await ask(await signIn('ward-b@test.local'), { patientRef: 'MR-7' })).status).toBe(201);
    // Once the first one is finished, the patient can be asked for again.
    await ward.post(`/api/requests/${first.body.id}/cancel`).send({});
    expect((await ask(ward, { patientRef: 'MR-7' })).status).toBe(201);
  });

  it('is only for hospital staff, and only for an account linked to a hospital', async () => {
    for (const email of ['bank@test.local', 'admin@test.local', 'auditor@test.local', 'lab@test.local', 'donor@test.local']) {
      expect((await ask(await signIn(email))).status, email).toBe(403);
    }
    const unlinked = await ask(await signIn('ward-none@test.local'));
    expect(unlinked.status).toBe(403);
    expect(unlinked.body.error).toMatch(/not linked to a hospital/);
    expect((await request(app).post('/api/requests').send(form())).status).toBe(401);
  });

  it('slows down an address that files requests far too fast', async () => {
    const ward = await signIn('ward-a@test.local');
    let last = 0;
    for (let i = 0; i < 32; i++) last = (await ward.post('/api/requests').set('X-Forwarded-For', '10.250.0.1').send(form())).status;
    expect(last).toBe(429);
  });
});

describe('one hospital never sees another hospital', () => {
  it("leaves another hospital's requests out of the list and the counts", async () => {
    await newRequest({}, 'ward-a@test.local');
    await newRequest({ urgency: 'EMERGENCY' }, 'ward-b@test.local');
    const wardA = await signIn('ward-a@test.local');
    const list = await wardA.get('/api/requests');
    expect(list.body.total).toBe(1);
    expect(list.body.items.every((r: { hospital: string }) => r.hospital === 'Hospital A')).toBe(true);
    expect((await wardA.get('/api/requests/summary')).body).toEqual({ pending: 1, emergencies: 0, approved: 0, dispatched: 0 });
    // The blood bank and the auditor see both.
    expect((await (await signIn('bank@test.local')).get('/api/requests')).body.total).toBe(2);
    expect((await (await signIn('auditor@test.local')).get('/api/requests/summary')).body).toMatchObject({ pending: 2, emergencies: 1 });
  });

  it("answers 'not found' for another hospital's request, whatever is tried", async () => {
    const id = await newRequest({}, 'ward-b@test.local');
    const wardA = await signIn('ward-a@test.local');
    expect((await wardA.get(`/api/requests/${id}`)).status).toBe(404);
    expect((await wardA.post(`/api/requests/${id}/cancel`).send({})).status).toBe(404);
    expect((await wardA.post(`/api/requests/${id}/deliver`).send({})).status).toBe(404);
    // Exactly the answer a made-up address gets, so nothing is given away.
    expect((await wardA.get(`/api/requests/${id}`)).body).toEqual((await wardA.get('/api/requests/no-such-request')).body);
    expect(await statusOf(id)).toBe('PENDING');
  });

  it('keeps the lab, donors and visitors out of requests', async () => {
    const id = await newRequest();
    for (const email of ['lab@test.local', 'donor@test.local']) {
      const person = await signIn(email);
      expect((await person.get('/api/requests')).status, email).toBe(403);
      expect((await person.get(`/api/requests/${id}`)).status, email).toBe(403);
    }
    expect((await request(app).get('/api/requests')).status).toBe(401);
  });
});

describe('the list of requests', () => {
  it('puts the most urgent first, and among equals the one waiting longest', async () => {
    const routine = await newRequest({ urgency: 'ROUTINE' });
    const emergency = await newRequest({ urgency: 'EMERGENCY' });
    const urgentOld = await newRequest({ urgency: 'URGENT' });
    const urgentNew = await newRequest({ urgency: 'URGENT' });
    const list = await (await signIn('bank@test.local')).get('/api/requests').query({ view: 'waiting' });
    expect(list.body.items.map((r: { id: string }) => r.id)).toEqual([emergency, urgentOld, urgentNew, routine]);
  });

  it('separates work still open from work that is finished', async () => {
    const open = await newRequest();
    const closed = await newRequest();
    const bank = await signIn('bank@test.local');
    await bank.post(`/api/requests/${closed}/reject`).send({ reason: 'Duplicate of an earlier request' });
    expect((await bank.get('/api/requests').query({ view: 'open' })).body.items.map((r: { id: string }) => r.id)).toEqual([open]);
    expect((await bank.get('/api/requests').query({ view: 'closed' })).body.items.map((r: { id: string }) => r.id)).toEqual([closed]);
    expect((await bank.get('/api/requests').query({ view: 'all' })).body.total).toBe(2);
    expect((await bank.get('/api/requests').query({ view: 'mine' })).status).toBe(400);
  });
});

describe('the blood bank decides', () => {
  it('shows what is in stock for this patient before deciding', async () => {
    await makeBag({ group: 'A+' });
    await makeBag({ group: 'A+' });
    await makeBag({ group: 'O-' });
    await makeBag({ group: 'B+' }); // no use to an A+ patient
    const id = await newRequest({ bloodGroup: 'A+' });
    const res = await (await signIn('bank@test.local')).get(`/api/requests/${id}`);
    expect(res.body.stock).toEqual({ sameGroup: 2, compatible: 1, compatibleGroups: [{ bloodGroup: 'O-', available: 1 }] });
    expect(res.body.can).toMatchObject({ approve: true, reject: true, dispatch: false, cancel: false, deliver: false });
    // The hospital is not shown the blood bank's stock for the decision.
    expect((await (await signIn('ward-a@test.local')).get(`/api/requests/${id}`)).body.stock).toBeNull();
  });

  it('reserves the bags closest to their expiry date first', async () => {
    const fresh = await makeBag({ daysOld: 2 });
    const oldest = await makeBag({ daysOld: 30 });
    const middle = await makeBag({ daysOld: 12 });
    const id = await newRequest({ unitsRequested: 2 });
    const res = await (await signIn('bank@test.local')).post(`/api/requests/${id}/approve`).send({ units: 2 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'APPROVED', unitsApproved: 2 });
    expect(res.body.units.map((u: { bagNumber: string }) => u.bagNumber)).toEqual([oldest.bagNumber, middle.bagNumber]);
    expect(await bagStatus(oldest.id)).toBe('RESERVED');
    expect(await bagStatus(fresh.id)).toBe('AVAILABLE');
  });

  it('can approve fewer bags than were asked for, never more', async () => {
    await makeBag();
    await makeBag();
    const id = await newRequest({ unitsRequested: 2 });
    const bank = await signIn('bank@test.local');
    expect((await bank.post(`/api/requests/${id}/approve`).send({ units: 3 })).status).toBe(400);
    expect((await bank.post(`/api/requests/${id}/approve`).send({ units: 0 })).status).toBe(400);
    const res = await bank.post(`/api/requests/${id}/approve`).send({ units: 1, note: 'Second bag tomorrow' });
    expect(res.body).toMatchObject({ status: 'APPROVED', unitsApproved: 1, decisionNote: 'Second bag tomorrow' });
    expect(await prisma.bloodUnit.count({ where: { status: 'RESERVED' } })).toBe(1);
  });

  it('changes nothing at all when there is not enough blood', async () => {
    const only = await makeBag({ group: 'B-' });
    const id = await newRequest({ bloodGroup: 'B-', unitsRequested: 2 });
    const res = await (await signIn('bank@test.local')).post(`/api/requests/${id}/approve`).send({ units: 2 });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Only 1 bag of B- blood is in stock. Approve that many, or fewer');
    expect(await statusOf(id)).toBe('PENDING');
    expect(await bagStatus(only.id)).toBe('AVAILABLE');
    expect(await prisma.requestEvent.count({ where: { requestId: id } })).toBe(1);
  });

  it('uses another safe group only when told to, and O negative last of all', async () => {
    const own = await makeBag({ group: 'AB+', daysOld: 3 });
    const oNeg = await makeBag({ group: 'O-', daysOld: 30 });
    const aPos = await makeBag({ group: 'A+', daysOld: 3 });
    const id = await newRequest({ bloodGroup: 'AB+', unitsRequested: 2 });
    const bank = await signIn('bank@test.local');

    const strict = await bank.post(`/api/requests/${id}/approve`).send({ units: 2 });
    expect(strict.status).toBe(409);

    const res = await bank.post(`/api/requests/${id}/approve`).send({ units: 2, allowCompatible: true });
    expect(res.status).toBe(200);
    expect(res.body.units.map((u: { bagNumber: string }) => u.bagNumber).sort()).toEqual([own.bagNumber, aPos.bagNumber].sort());
    // O negative is the oldest bag here, and it is still kept back.
    expect(await bagStatus(oNeg.id)).toBe('AVAILABLE');
  });

  it('never gives a patient blood of a group that is not safe for them', async () => {
    await makeBag({ group: 'AB+' });
    await makeBag({ group: 'A+' });
    await makeBag({ group: 'B+' });
    const id = await newRequest({ bloodGroup: 'O+', unitsRequested: 1 });
    const res = await (await signIn('bank@test.local')).post(`/api/requests/${id}/approve`).send({ units: 1, allowCompatible: true });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/no suitable blood in stock/);
  });

  it('skips bags that will be out of date on the day the blood is needed', async () => {
    const expiresTomorrow = await makeBag({ daysOld: SHELF_LIFE_DAYS - 1 });
    const lasts = await makeBag({ daysOld: 5 });
    const id = await newRequest({ unitsRequested: 1, neededBy: inDays(3) });
    const res = await (await signIn('bank@test.local')).post(`/api/requests/${id}/approve`).send({ units: 1 });
    expect(res.body.units.map((u: { bagNumber: string }) => u.bagNumber)).toEqual([lasts.bagNumber]);
    expect(await bagStatus(expiresTomorrow.id)).toBe('AVAILABLE');
  });

  it('never promises the same bag to two requests decided at the same moment', async () => {
    await makeBag();
    const [first, second] = [await newRequest({ unitsRequested: 1 }), await newRequest({ unitsRequested: 1 })];
    const [bank, bank2] = [await signIn('bank@test.local'), await signIn('bank2@test.local')];
    const answers = await Promise.all([
      bank.post(`/api/requests/${first}/approve`).send({ units: 1 }),
      bank2.post(`/api/requests/${second}/approve`).send({ units: 1 }),
    ]);
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await prisma.bloodUnit.count({ where: { status: 'RESERVED' } })).toBe(1);
    expect([await statusOf(first), await statusOf(second)].sort()).toEqual(['APPROVED', 'PENDING']);
  });

  it('lets a request be approved once, even when two people press the button together', async () => {
    await makeBag();
    await makeBag();
    const id = await newRequest({ unitsRequested: 1 });
    const [bank, bank2] = [await signIn('bank@test.local'), await signIn('bank2@test.local')];
    const answers = await Promise.all([
      bank.post(`/api/requests/${id}/approve`).send({ units: 1 }),
      bank2.post(`/api/requests/${id}/approve`).send({ units: 1 }),
    ]);
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await prisma.bloodUnit.count({ where: { status: 'RESERVED' } })).toBe(1);
  });

  it('needs a reason to reject, and a rejected request stays rejected', async () => {
    await makeBag();
    const id = await newRequest({ unitsRequested: 1 });
    const bank = await signIn('bank@test.local');
    expect((await bank.post(`/api/requests/${id}/reject`).send({})).status).toBe(400);
    expect((await bank.post(`/api/requests/${id}/reject`).send({ reason: 'no' })).status).toBe(400);
    const res = await bank.post(`/api/requests/${id}/reject`).send({ reason: 'Patient was moved to another hospital' });
    expect(res.body).toMatchObject({ status: 'REJECTED', decisionNote: 'Patient was moved to another hospital' });
    expect(res.body.can).toEqual({ approve: false, reject: false, release: false, dispatch: false, cancel: false, pay: false, deliver: false, appeal: false });

    const late = await bank.post(`/api/requests/${id}/approve`).send({ units: 1 });
    expect(late.status).toBe(409);
    expect(late.body.error).toMatch(/moved on/);
    expect(await prisma.bloodUnit.count({ where: { status: 'RESERVED' } })).toBe(0);
  });

  it('can take an approval back: the bags return to stock and the request waits again', async () => {
    const bag = await makeBag();
    const id = await newRequest({ unitsRequested: 1 });
    const bank = await signIn('bank@test.local');
    await bank.post(`/api/requests/${id}/approve`).send({ units: 1 });
    expect((await bank.post(`/api/requests/${id}/release`).send({})).status).toBe(400);
    const res = await bank.post(`/api/requests/${id}/release`).send({ reason: 'Bag found damaged at packing' });
    expect(res.body).toMatchObject({ status: 'PENDING', unitsApproved: null, units: [] });
    // The answer already counts the returned bag, so the screen can show the decision form again.
    expect(res.body.stock).toMatchObject({ sameGroup: 1 });
    expect(await prisma.bloodUnit.findUniqueOrThrow({ where: { id: bag.id } })).toMatchObject({ status: 'AVAILABLE', requestId: null });
    expect(res.body.events.map((e: { kind: string }) => e.kind)).toEqual(['SUBMITTED', 'APPROVED', 'RELEASED']);
  });

  it('is not for hospitals, auditors or the lab to decide', async () => {
    await makeBag();
    const id = await newRequest({ unitsRequested: 1 });
    for (const email of ['ward-a@test.local', 'auditor@test.local', 'lab@test.local', 'donor@test.local']) {
      const person = await signIn(email);
      for (const [step, body] of [['approve', { units: 1 }], ['reject', { reason: 'Because I can' }], ['dispatch', {}], ['release', { reason: 'Because I can' }]] as const) {
        expect((await person.post(`/api/requests/${id}/${step}`).send(body)).status, `${email} ${step}`).toBe(403);
      }
    }
    expect(await statusOf(id)).toBe('PENDING');
  });
});

describe('from the blood bank to the ward', () => {
  /** A request for one bag, already approved. */
  async function approved() {
    const bag = await makeBag();
    const id = await newRequest({ unitsRequested: 1 });
    const bank = await signIn('bank@test.local');
    expect((await bank.post(`/api/requests/${id}/approve`).send({ units: 1 })).status).toBe(200);
    return { id, bag, bank, ward: await signIn('ward-a@test.local') };
  }

  it('follows a request all the way, one step at a time, with who did what', async () => {
    const { id, bag, bank, ward } = await approved();

    const sent = await bank.post(`/api/requests/${id}/dispatch`).send({});
    expect(sent.body.status).toBe('DISPATCHED');
    expect(await prisma.bloodUnit.findUniqueOrThrow({ where: { id: bag.id } })).toMatchObject({ status: 'ISSUED', requestId: id });

    const received = await ward.post(`/api/requests/${id}/deliver`).send({ note: 'Received at ward 4, cold box intact' });
    expect(received.body.status).toBe('DELIVERED');
    expect(received.body.events.map((e: { kind: string; by: string }) => `${e.kind} ${e.by}`)).toEqual([
      'SUBMITTED ward-a', 'APPROVED bank', 'DISPATCHED bank', 'DELIVERED ward-a',
    ]);
    expect(received.body.events.at(-1).note).toBe('Received at ward 4, cold box intact');

    for (const action of ['CREATE', 'APPROVE', 'DISPATCH', 'DELIVER']) {
      expect(await prisma.auditLog.count({ where: { action, entity: 'BloodRequest', entityId: id } }), action).toBe(1);
    }
  });

  it('cannot skip a step or repeat one', async () => {
    await makeBag();
    const id = await newRequest({ unitsRequested: 1 });
    const [bank, ward] = [await signIn('bank@test.local'), await signIn('ward-a@test.local')];
    expect((await bank.post(`/api/requests/${id}/dispatch`).send({})).status).toBe(409); // not approved yet
    expect((await ward.post(`/api/requests/${id}/deliver`).send({})).status).toBe(409); // not sent yet
    await bank.post(`/api/requests/${id}/approve`).send({ units: 1 });
    expect((await ward.post(`/api/requests/${id}/deliver`).send({})).status).toBe(409);
    await bank.post(`/api/requests/${id}/dispatch`).send({});
    expect((await bank.post(`/api/requests/${id}/dispatch`).send({})).status).toBe(409);
    expect((await bank.post(`/api/requests/${id}/release`).send({ reason: 'Changed my mind' })).status).toBe(409);
    expect((await ward.post(`/api/requests/${id}/cancel`).send({})).status).toBe(409); // too late, it is on its way
    await ward.post(`/api/requests/${id}/deliver`).send({});
    expect((await ward.post(`/api/requests/${id}/deliver`).send({})).status).toBe(409);
    expect(await statusOf(id)).toBe('DELIVERED');
  });

  it('keeps sending and receiving in different hands', async () => {
    const { id, bank, ward } = await approved();
    expect((await ward.post(`/api/requests/${id}/dispatch`).send({})).status).toBe(403);
    await bank.post(`/api/requests/${id}/dispatch`).send({});
    // The side that sent the blood cannot also say that it arrived.
    for (const email of ['bank@test.local', 'admin@test.local']) {
      expect((await (await signIn(email)).post(`/api/requests/${id}/deliver`).send({})).status, email).toBe(403);
    }
    expect((await bank.post(`/api/requests/${id}/cancel`).send({})).status).toBe(403);
    expect(await statusOf(id)).toBe('DISPATCHED');
  });

  it('will not send out a bag that ran out of date on the reserved shelf', async () => {
    const { id, bag, bank } = await approved();
    await prisma.bloodUnit.update({ where: { id: bag.id }, data: { expiresOn: addDays(bankToday(), -1) } });
    const res = await bank.post(`/api/requests/${id}/dispatch`).send({});
    expect(res.status).toBe(409);
    expect(res.body.error).toContain(bag.bagNumber);
    expect(await statusOf(id)).toBe('APPROVED');
    expect(await bagStatus(bag.id)).toBe('RESERVED');
  });

  it('returns the bags to stock when the hospital cancels after approval', async () => {
    const { id, bag, ward } = await approved();
    const res = await ward.post(`/api/requests/${id}/cancel`).send({ note: 'Operation postponed' });
    expect(res.body).toMatchObject({ status: 'CANCELLED', units: [] });
    expect(await prisma.bloodUnit.findUniqueOrThrow({ where: { id: bag.id } })).toMatchObject({ status: 'AVAILABLE', requestId: null });
  });

  it('shows the hospital its bags by number, without the donor and without a way into stock', async () => {
    const { id, bag, ward, bank } = await approved();
    const seenByWard = await ward.get(`/api/requests/${id}`);
    expect(seenByWard.body.units).toEqual([
      { id: null, bagNumber: bag.bagNumber, bloodGroup: 'O+', expiresOn: dayString(bag.expiresOn), status: 'RESERVED' },
    ]);
    expect(JSON.stringify(seenByWard.body)).not.toContain('Donor Number');
    expect(seenByWard.body.can).toMatchObject({ cancel: true, deliver: false, approve: false, dispatch: false });
    // The blood bank gets the link to the bag.
    expect((await bank.get(`/api/requests/${id}`)).body.units[0].id).toBe(bag.id);
    // And the bag's own page says which request and hospital it is for.
    expect((await bank.get(`/api/stock/units/${bag.id}`)).body.request).toMatchObject({ id, hospital: 'Hospital A' });
  });
});
