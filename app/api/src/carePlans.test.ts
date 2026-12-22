// Tests for thalassaemia care plans: how many donors a patient needs, whose
// turn it is, which donors the blood bank is offered, and above all who
// sees what. The hospital must never learn who the donors are, and a donor
// must never learn who the patient is. They need a throwaway PostgreSQL
// database in DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { panelNeeded, rotation } = await import('./lib/carePlans.js');
const { addDays, bankToday, dayString } = await import('./lib/dates.js');
const { emptyDatabase, emptySupply } = await import('./test-support/db.js');
const { donorSession, emptyDonors, makeDonor } = await import('./test-support/matching.js');
const { freshAddress, makeStaff, sessions } = await import('./test-support/supply.js');
const app = createApp();
const signIn = sessions(app);

const today = bankToday();
const inDays = (days: number) => dayString(addDays(today, days))!;
let hospitals: Awaited<ReturnType<typeof makeStaff>>;
let patientCounter = 0;

const form = (changes: object = {}) => ({
  patientRef: `TH-${String(++patientCounter).padStart(4, '0')}`,
  bloodGroup: 'B+', unitsPerVisit: 1, intervalDays: 28, nextVisitOn: inDays(10), notes: 'Private note for the bank',
  ...changes,
});

const create = async (changes: object = {}, email = 'ward-a@test.local') =>
  (await signIn(email)).post('/api/care-plans').set('X-Forwarded-For', freshAddress()).send(form(changes));

async function newPlan(changes: object = {}, email = 'ward-a@test.local'): Promise<string> {
  const res = await create(changes, email);
  expect(res.status).toBe(201);
  return res.body.id;
}

const bank = () => signIn('bank@test.local');
const invite = async (planId: string, donorId: string) => (await bank()).post(`/api/care-plans/${planId}/panel`).send({ donorId });

/** Puts a donor on a panel as someone who has already said yes. */
async function onPanel(planId: string, donorId: string) {
  const invited = await invite(planId, donorId);
  expect(invited.status).toBe(201);
  const member = invited.body.members.find((m: { donorId: string }) => m.donorId === donorId);
  const res = await (await bank()).post(`/api/care-plans/${planId}/panel/${member.id}`).send({ status: 'ACTIVE' });
  expect(res.status).toBe(200);
  return member.id as string;
}

beforeAll(async () => {
  await emptyDatabase();
  hospitals = await makeStaff();
});

beforeEach(async () => {
  await emptySupply();
  await emptyDonors();
});

afterAll(async () => {
  await emptyDatabase();
  await prisma.$disconnect();
});

describe('the sums behind a panel', () => {
  it('needs enough donors for everyone to rest 12 weeks, plus one in reserve', () => {
    expect(panelNeeded({ intervalDays: 28, unitsPerVisit: 1 })).toBe(4); // 3 take turns + 1
    expect(panelNeeded({ intervalDays: 21, unitsPerVisit: 2 })).toBe(9); // 4 turns x 2 bags + 1
    expect(panelNeeded({ intervalDays: 42, unitsPerVisit: 1 })).toBe(3);
    expect(panelNeeded({ intervalDays: 14, unitsPerVisit: 3 })).toBe(19);
  });

  const donor = (id: string, freeInDays?: number) => ({
    id, donorId: `donor-${id}`, fullName: id, nextEligibleOn: freeInDays === undefined ? null : addDays(today, freeInDays),
  });
  const plan = { nextVisitOn: addDays(today, 10), intervalDays: 28, unitsPerVisit: 1 };

  it('gives three donors a turn each, and then starts again with the first', () => {
    const visits = rotation(plan, [donor('a'), donor('b'), donor('c')], today, 5);
    expect(visits.map((v) => v.state)).toEqual(['COVERED', 'COVERED', 'COVERED', 'COVERED', 'COVERED']);
    expect(visits.map((v) => v.turns[0]!.fullName)).toEqual(['a', 'b', 'c', 'a', 'b']);
    // Blood is given 7 to 2 days before the transfusion.
    expect(visits[0]!.turns[0]).toMatchObject({ giveFrom: addDays(today, 3), giveTo: addDays(today, 8) });
    expect(visits.map((v) => dayString(v.date))).toEqual([10, 38, 66, 94, 122].map(inDays));
  });

  it('shows the gap when the panel is too small', () => {
    const visits = rotation(plan, [donor('a'), donor('b')], today, 4);
    expect(visits.map((v) => v.state)).toEqual(['COVERED', 'COVERED', 'SHORT', 'COVERED']);
    expect(visits[2]).toMatchObject({ turns: [], missing: 1 });
  });

  it('skips a donor who is not yet free, and never asks anyone within 12 weeks', () => {
    const visits = rotation(plan, [donor('rested'), donor('resting', 30)], today, 3);
    expect(visits.map((v) => v.turns[0]?.fullName)).toEqual(['rested', 'resting', undefined]);
    // "resting" is free from day 30, which is inside the second window (days 31 to 36).
    expect(visits[1]!.turns[0]!.giveFrom).toEqual(addDays(today, 31));
  });

  it('asks for two donors when the transfusion needs two bags', () => {
    const visits = rotation({ ...plan, unitsPerVisit: 2 }, [donor('a'), donor('b'), donor('c')], today, 2);
    expect(visits[0]!.turns.map((t) => t.fullName)).toEqual(['a', 'b']);
    expect(visits[1]).toMatchObject({ state: 'SHORT', missing: 1 });
  });

  it('leaves a transfusion that is too close for a donation to the blood bank’s shelf', () => {
    const visits = rotation({ ...plan, nextVisitOn: addDays(today, 1) }, [donor('a')], today, 2);
    expect(visits[0]).toMatchObject({ state: 'FROM_STOCK', turns: [] });
    expect(visits[1]).toMatchObject({ state: 'COVERED' });
  });
});

describe('a hospital registers a patient', () => {
  it('files the plan under the hospital of the signed-in account', async () => {
    const res = await create({ patientRef: 'th-0042', hospitalId: hospitals.b.id, status: 'ENDED', visitsDone: 9 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      hospital: 'Hospital A', hospitalCity: 'Lahore', patientRef: 'TH-0042', bloodGroup: 'B+', unitsPerVisit: 1, intervalDays: 28,
      nextVisitOn: inDays(10), lastVisitOn: null, visitsDone: 0, status: 'ACTIVE', overdue: false, createdBy: 'ward-a',
      panel: { needed: 4, active: 0, invited: 0, short: 4 }, nextVisitState: 'SHORT',
    });
    expect(res.body.number).toMatch(/^PLAN-\d{4}-\d{6}$/);
    expect(res.body.can).toEqual({ edit: true, recordVisit: true, pause: true, resume: false, end: true, invite: false });
    expect(res.body.schedule).toHaveLength(6);
  });

  it('keeps one plan per patient', async () => {
    const first = await create({ patientRef: 'TH-SAME' });
    const second = await create({ patientRef: 'TH-SAME' });
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ planId: first.body.id });
    expect(second.body.error).toContain(first.body.number);
    // Another hospital may well use the same number for a patient of its own.
    expect((await create({ patientRef: 'TH-SAME' }, 'ward-b@test.local')).status).toBe(201);
  });

  it('refuses details that are not filled in properly', async () => {
    for (const [changes, message] of [
      [{ patientRef: 'x' }, /hospital number/],
      [{ bloodGroup: 'B' }, /blood group/],
      [{ unitsPerVisit: 0 }, /at least 1 bag/],
      [{ unitsPerVisit: 4 }, /up to 3 bags/],
      [{ intervalDays: 7 }, /14 to 42 days/],
      [{ intervalDays: 90 }, /14 to 42 days/],
      [{ nextVisitOn: '2026-02-31' }, /not a real date/],
      [{ nextVisitOn: inDays(-5) }, /in the past/],
      [{ nextVisitOn: inDays(200) }, /at most 84 days ahead/],
      [{ notes: 'x'.repeat(301) }, /under 300/],
    ] as const) {
      const res = await create(changes);
      expect(res.status, JSON.stringify(changes)).toBe(400);
      expect(res.body.error).toMatch(message);
    }
    expect(await prisma.carePlan.count()).toBe(0);
  });

  it('lets only hospital staff register and change a plan', async () => {
    for (const email of ['admin@test.local', 'bank@test.local', 'lab@test.local', 'auditor@test.local', 'donor@test.local']) {
      expect((await create({}, email)).status, email).toBe(403);
    }
    expect((await create({}, 'ward-none@test.local')).status).toBe(403);
    expect((await request(app).post('/api/care-plans').send(form())).status).toBe(401);
    const id = await newPlan();
    const admin = await signIn('admin@test.local');
    expect((await admin.put(`/api/care-plans/${id}`).send(form())).status).toBe(403);
    expect((await admin.post(`/api/care-plans/${id}/visit`).send({ givenOn: inDays(0) })).status).toBe(403);
    expect((await admin.post(`/api/care-plans/${id}/status`).send({ status: 'ENDED' })).status).toBe(403);
  });

  it('shows a hospital its own plans and no others', async () => {
    const mine = await newPlan();
    const theirs = await newPlan({}, 'ward-b@test.local');
    const wardA = await signIn('ward-a@test.local');
    const list = await wardA.get('/api/care-plans');
    expect(list.body.items.map((p: { id: string }) => p.id)).toEqual([mine]);
    expect((await wardA.get(`/api/care-plans/${theirs}`)).status).toBe(404);
    expect((await wardA.put(`/api/care-plans/${theirs}`).send(form())).status).toBe(404);
    expect((await wardA.post(`/api/care-plans/${theirs}/visit`).send({ givenOn: inDays(0) })).status).toBe(404);
    expect((await wardA.post(`/api/care-plans/${theirs}/status`).send({ status: 'ENDED' })).status).toBe(404);
    // The blood bank and the auditor see every hospital's.
    for (const email of ['bank@test.local', 'auditor@test.local']) expect((await (await signIn(email)).get('/api/care-plans')).body.total).toBe(2);
    for (const email of ['lab@test.local', 'donor@test.local']) expect((await (await signIn(email)).get('/api/care-plans')).status).toBe(403);
  });
});

describe('the life of a plan', () => {
  it('moves on by one interval when a transfusion is recorded, and counts a double click once', async () => {
    const id = await newPlan({ nextVisitOn: inDays(0) });
    const ward = await signIn('ward-a@test.local');
    const done = await ward.post(`/api/care-plans/${id}/visit`).send({ givenOn: inDays(0) });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ lastVisitOn: inDays(0), nextVisitOn: inDays(28), visitsDone: 1 });
    const again = await ward.post(`/api/care-plans/${id}/visit`).send({ givenOn: inDays(0) });
    expect(again.status).toBe(409);
    expect(again.body.error).toMatch(/already recorded/);
    expect((await ward.post(`/api/care-plans/${id}/visit`).send({ givenOn: inDays(5) })).status).toBe(400);
    expect((await prisma.carePlan.findUniqueOrThrow({ where: { id } })).visitsDone).toBe(1);
  });

  it('flags a plan whose date went by without a word', async () => {
    const id = await newPlan();
    await prisma.carePlan.update({ where: { id }, data: { nextVisitOn: addDays(today, -3) } });
    const res = await (await signIn('ward-a@test.local')).get(`/api/care-plans/${id}`);
    expect(res.body).toMatchObject({ overdue: true, nextVisitState: 'FROM_STOCK' });
  });

  it('lets the hospital change the schedule', async () => {
    const id = await newPlan();
    const res = await (await signIn('ward-a@test.local')).put(`/api/care-plans/${id}`).send({ unitsPerVisit: 2, intervalDays: 21, nextVisitOn: inDays(4), notes: '' });
    expect(res.body).toMatchObject({ unitsPerVisit: 2, intervalDays: 21, nextVisitOn: inDays(4), notes: null, panel: { needed: 9 } });
  });

  it('pauses, resumes and ends, and an ended plan sets its donors free', async () => {
    const id = await newPlan({ bloodGroup: 'O+' });
    const donor = await makeDonor({ regular: true });
    await onPanel(id, donor.id);
    const ward = await signIn('ward-a@test.local');

    const paused = await ward.post(`/api/care-plans/${id}/status`).send({ status: 'PAUSED' });
    expect(paused.body).toMatchObject({ status: 'PAUSED', schedule: [], can: { recordVisit: false, pause: false, resume: true, end: true } });
    expect((await ward.post(`/api/care-plans/${id}/status`).send({ status: 'PAUSED' })).status).toBe(409);
    expect((await ward.post(`/api/care-plans/${id}/visit`).send({ givenOn: inDays(0) })).status).toBe(409);
    expect((await invite(id, donor.id)).status).toBe(409);

    expect((await ward.post(`/api/care-plans/${id}/status`).send({ status: 'ACTIVE' })).body.status).toBe('ACTIVE');
    const ended = await ward.post(`/api/care-plans/${id}/status`).send({ status: 'ENDED' });
    expect(ended.body).toMatchObject({ status: 'ENDED', panel: { active: 0 }, can: { edit: false, resume: true, end: false } });
    expect((await prisma.carePlanDonor.findFirstOrThrow({ where: { planId: id } })).status).toBe('REMOVED');
    expect((await ward.put(`/api/care-plans/${id}`).send(form())).status).toBe(409);

    // Free again: the donor can be matched with another patient.
    const other = await newPlan({ bloodGroup: 'O+' });
    expect((await invite(other, donor.id)).status).toBe(201);
    // "Active" lists leave ended plans out. "All" keeps them.
    expect((await ward.get('/api/care-plans')).body.total).toBe(1);
    expect((await ward.get('/api/care-plans?view=all')).body.total).toBe(2);
  });

  it('counts the plans for the dashboard', async () => {
    await newPlan({ nextVisitOn: inDays(3) });
    await newPlan({ nextVisitOn: inDays(20) });
    await newPlan({ nextVisitOn: inDays(2) }, 'ward-b@test.local');
    expect((await (await signIn('ward-a@test.local')).get('/api/care-plans/summary')).body).toEqual({ active: 2, dueSoon: 1, shortOfDonors: 2 });
    expect((await (await bank()).get('/api/care-plans/summary')).body).toEqual({ active: 3, dueSoon: 2, shortOfDonors: 3 });
  });
});

describe('the blood bank matches donors to a patient', () => {
  it('suggests regular donors only, with a safe group, from the patient’s city or near it', async () => {
    const planId = await newPlan({ bloodGroup: 'B+' }, 'ward-b@test.local'); // Hospital B is in Karachi
    await makeDonor({ name: 'Regular Same Group', group: 'B+', city: 'Karachi', regular: true, gaveDaysAgo: 100 });
    await makeDonor({ name: 'Regular Safe Group', group: 'O+', city: 'Karachi', regular: true });
    await makeDonor({ name: 'Regular Hyderabad', group: 'B+', city: 'Hyderabad', regular: true });
    await makeDonor({ name: 'Not In The Programme', group: 'B+', city: 'Karachi' });
    await makeDonor({ name: 'Unsafe Group', group: 'A+', city: 'Karachi', regular: true });
    await makeDonor({ name: 'Far Away', group: 'B+', city: 'Lahore', regular: true });
    await makeDonor({ name: 'Too Old', group: 'B+', city: 'Karachi', regular: true, age: 70 });
    // Someone who gave last week still counts: a panel is for the months ahead.
    await makeDonor({ name: 'Gave Last Week', group: 'B+', city: 'Karachi', regular: true, gaveDaysAgo: 7 });

    const res = await (await bank()).get(`/api/care-plans/${planId}/candidates`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 3, stillNeeded: 4 });
    // The patient's own group first, and among those whoever has rested longest.
    expect(res.body.items.map((d: { fullName: string }) => d.fullName)).toEqual(['Regular Same Group', 'Gave Last Week', 'Regular Safe Group']);
    expect(res.body.items[0]).toMatchObject({ bloodGroup: 'B+', sameGroup: true, city: 'Karachi', km: 0, donations: 0, hasAccount: false, nextEligibleOn: inDays(-16) });
    expect(res.body.items[2]).toMatchObject({ sameGroup: false });
  });

  it('invites a suggested donor, and nobody else', async () => {
    const planId = await newPlan({ bloodGroup: 'O+' });
    const good = await makeDonor({ regular: true });
    const notRegular = await makeDonor();
    const invited = await invite(planId, good.id);
    expect(invited.status).toBe(201);
    expect(invited.body.panel).toMatchObject({ needed: 4, active: 0, invited: 1, short: 4 });
    expect(invited.body.members).toHaveLength(1);
    expect(invited.body.members[0]).toMatchObject({ donorId: good.id, status: 'INVITED', sameGroup: true, byStaff: false });

    expect((await invite(planId, notRegular.id)).status).toBe(422);
    expect((await invite(planId, good.id)).status).toBe(422); // already asked
    expect((await invite(planId, 'no-such-donor')).status).toBe(422);
    expect((await invite('no-such-plan', good.id)).status).toBe(404);
    expect(await prisma.carePlanDonor.count()).toBe(1);
  });

  it('promises a donor to one patient at a time', async () => {
    const first = await newPlan({ bloodGroup: 'O+' });
    const second = await newPlan({ bloodGroup: 'O+' });
    const donor = await makeDonor({ regular: true });
    expect((await invite(first, donor.id)).status).toBe(201);
    expect((await (await bank()).get(`/api/care-plans/${second}/candidates`)).body.total).toBe(0);
    expect((await invite(second, donor.id)).status).toBe(422);
  });

  it('takes a donor’s answer by phone and can take a donor off the panel', async () => {
    const planId = await newPlan({ bloodGroup: 'O+' });
    const yes = await makeDonor({ name: 'Says Yes', regular: true });
    const no = await makeDonor({ name: 'Says No', regular: true });
    const memberYes = await onPanel(planId, yes.id);
    const invited = await invite(planId, no.id);
    const memberNo = invited.body.members.find((m: { donorId: string }) => m.donorId === no.id).id;
    const staff = await bank();

    const declined = await staff.post(`/api/care-plans/${planId}/panel/${memberNo}`).send({ status: 'DECLINED' });
    expect(declined.body.panel).toMatchObject({ active: 1, invited: 0, short: 3 });
    expect(declined.body.members.find((m: { id: string }) => m.id === memberYes)).toMatchObject({ status: 'ACTIVE', byStaff: true });
    // An answer is recorded once. A second entry is refused.
    expect((await staff.post(`/api/care-plans/${planId}/panel/${memberNo}`).send({ status: 'ACTIVE' })).status).toBe(409);

    const removed = await staff.post(`/api/care-plans/${planId}/panel/${memberYes}`).send({ status: 'REMOVED' });
    expect(removed.body.panel.active).toBe(0);
    expect((await staff.post(`/api/care-plans/${planId}/panel/nobody`).send({ status: 'REMOVED' })).status).toBe(404);
    expect((await staff.post(`/api/care-plans/${planId}/panel/${memberYes}`).send({ status: 'GONE' })).status).toBe(400);
  });

  it('keeps the panel in the blood bank’s hands', async () => {
    const planId = await newPlan({ bloodGroup: 'O+' });
    const donor = await makeDonor({ regular: true });
    const memberId = await onPanel(planId, donor.id);
    for (const email of ['ward-a@test.local', 'lab@test.local', 'auditor@test.local', 'donor@test.local']) {
      const agent = await signIn(email);
      expect((await agent.get(`/api/care-plans/${planId}/candidates`)).status, email).toBe(403);
      expect((await agent.post(`/api/care-plans/${planId}/panel`).send({ donorId: donor.id })).status, email).toBe(403);
      expect((await agent.post(`/api/care-plans/${planId}/panel/${memberId}`).send({ status: 'REMOVED' })).status, email).toBe(403);
    }
  });
});

describe('who sees what', () => {
  it('tells the hospital how many donors stand behind its patient, and never who', async () => {
    const planId = await newPlan({ bloodGroup: 'O+' });
    for (const name of ['Hidden Alpha', 'Hidden Beta', 'Hidden Gamma']) await onPanel(planId, (await makeDonor({ name, regular: true })).id);

    const ward = await (await signIn('ward-a@test.local')).get(`/api/care-plans/${planId}`);
    expect(ward.body).toMatchObject({ panel: { needed: 4, active: 3, invited: 0, short: 1 }, nextVisitState: 'COVERED', members: null });
    expect(ward.body.schedule[0]).toEqual({ date: inDays(10), state: 'COVERED', missing: 0, donors: 1, turns: null });
    expect(JSON.stringify(ward.body)).not.toContain('Hidden');
    const list = await (await signIn('ward-a@test.local')).get('/api/care-plans');
    expect(JSON.stringify(list.body)).not.toContain('Hidden');

    // The blood bank sees the names, and whose turn each transfusion is.
    const staff = await (await bank()).get(`/api/care-plans/${planId}`);
    expect(staff.body.members.map((m: { fullName: string }) => m.fullName)).toEqual(['Hidden Alpha', 'Hidden Beta', 'Hidden Gamma']);
    expect(staff.body.schedule.map((v: { turns: { fullName: string }[] }) => v.turns[0]?.fullName)).toEqual([
      'Hidden Alpha', 'Hidden Beta', 'Hidden Gamma', 'Hidden Alpha', 'Hidden Beta', 'Hidden Gamma',
    ]);
    expect(staff.body.can).toMatchObject({ edit: false, recordVisit: false, invite: true });
    // The auditor reads the same, and can change nothing.
    const auditor = await (await signIn('auditor@test.local')).get(`/api/care-plans/${planId}`);
    expect(auditor.body.members).toHaveLength(3);
    expect(Object.values(auditor.body.can)).toEqual([false, false, false, false, false, false]);
  });

  it('tells a donor the hospital and the blood group, and nothing that could name the patient', async () => {
    const planId = await newPlan({ patientRef: 'TH-SECRET-1', bloodGroup: 'O+', notes: 'Child, six years old' });
    const donor = await makeDonor({ name: 'Matched Donor', email: 'matched@donors.test', regular: true });
    await makeDonor({ name: 'Other Panel Donor', email: 'other@donors.test', regular: true });
    const invited = await invite(planId, donor.id);
    const memberId = invited.body.members[0].id;

    const me = await donorSession(app, 'matched@donors.test');
    const mine = await me.get('/api/care-plans/mine');
    expect(mine.status).toBe(200);
    expect(mine.body).toMatchObject({ hasDonorRecord: true, regularDonor: true, bloodGroup: 'O+' });
    expect(mine.body.memberships).toEqual([
      { id: memberId, status: 'INVITED', hospital: 'Hospital A', city: 'Lahore', patientGroup: 'O+', intervalDays: 28, paused: false, invitedAt: expect.any(String), respondedAt: null, nextTurn: null },
    ]);
    for (const secret of ['TH-SECRET-1', 'Child', 'six years', planId, 'Other Panel']) expect(JSON.stringify(mine.body)).not.toContain(secret);
    expect((await me.get('/api/alerts/mine/count')).body).toEqual({ alerts: 0, invitations: 1 });
    // The plan itself is not a donor's to open.
    expect((await me.get(`/api/care-plans/${planId}`)).status).toBe(403);
  });
});

describe('a donor in the regular donor programme', () => {
  it('joins by their own choice, and is only then offered to the blood bank', async () => {
    const planId = await newPlan({ bloodGroup: 'O+' });
    await makeDonor({ name: 'Joining Donor', email: 'joining@donors.test' });
    const me = await donorSession(app, 'joining@donors.test');
    expect((await me.get('/api/care-plans/mine')).body.regularDonor).toBe(false);
    expect((await (await bank()).get(`/api/care-plans/${planId}/candidates`)).body.total).toBe(0);

    expect((await me.put('/api/care-plans/programme').send({ regularDonor: true })).body).toEqual({ regularDonor: true });
    expect((await (await bank()).get(`/api/care-plans/${planId}/candidates`)).body.total).toBe(1);
    expect((await me.put('/api/care-plans/programme').send({ regularDonor: 'yes' })).status).toBe(400);
    // Nobody can join on a donor's behalf.
    expect((await (await bank()).put('/api/care-plans/programme').send({ regularDonor: true })).status).toBe(403);
  });

  it('cannot join when too old to donate', async () => {
    await makeDonor({ email: 'elder@donors.test', age: 68 });
    const res = await (await donorSession(app, 'elder@donors.test')).put('/api/care-plans/programme').send({ regularDonor: true });
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/18 and 65/);
  });

  it('accepts an invitation and is told when their turn is', async () => {
    const planId = await newPlan({ bloodGroup: 'O+' });
    const donor = await makeDonor({ email: 'yes@donors.test', regular: true });
    const memberId = (await invite(planId, donor.id)).body.members[0].id;
    const me = await donorSession(app, 'yes@donors.test');

    expect((await me.post(`/api/care-plans/mine/${memberId}/respond`).send({ accept: true })).status).toBe(204);
    const mine = await me.get('/api/care-plans/mine');
    expect(mine.body.memberships[0]).toMatchObject({
      status: 'ACTIVE',
      nextTurn: { giveFrom: inDays(3), giveTo: inDays(8), transfusionOn: inDays(10) },
    });
    expect((await (await bank()).get(`/api/care-plans/${planId}`)).body.members[0]).toMatchObject({ status: 'ACTIVE', byStaff: false });
    // An answer is given once.
    expect((await me.post(`/api/care-plans/mine/${memberId}/respond`).send({ accept: false })).status).toBe(404);
  });

  it('declines an invitation, and is not suggested for that patient again', async () => {
    const planId = await newPlan({ bloodGroup: 'O+' });
    const donor = await makeDonor({ email: 'no@donors.test', regular: true });
    const memberId = (await invite(planId, donor.id)).body.members[0].id;
    const me = await donorSession(app, 'no@donors.test');
    expect((await me.post(`/api/care-plans/mine/${memberId}/respond`).send({ accept: false })).status).toBe(204);
    expect((await me.get('/api/care-plans/mine')).body.memberships).toEqual([]);
    expect((await (await bank()).get(`/api/care-plans/${planId}/candidates`)).body.total).toBe(0);
    expect((await me.post(`/api/care-plans/mine/${memberId}/respond`).send({})).status).toBe(400);
  });

  it('cannot answer an invitation that was sent to someone else', async () => {
    const planId = await newPlan({ bloodGroup: 'O+' });
    const invitedDonor = await makeDonor({ email: 'invited@donors.test', regular: true });
    await makeDonor({ email: 'nosy@donors.test', regular: true });
    const memberId = (await invite(planId, invitedDonor.id)).body.members[0].id;
    const nosy = await donorSession(app, 'nosy@donors.test');
    expect((await nosy.post(`/api/care-plans/mine/${memberId}/respond`).send({ accept: true })).status).toBe(404);
    expect((await nosy.post(`/api/care-plans/mine/${memberId}/leave`).send({})).status).toBe(404);
    expect((await prisma.carePlanDonor.findUniqueOrThrow({ where: { id: memberId } })).status).toBe('INVITED');
  });

  it('can step down from a panel, and leaving the programme gives up every place', async () => {
    const first = await newPlan({ bloodGroup: 'O+' });
    const donor = await makeDonor({ email: 'leaver@donors.test', regular: true });
    const memberId = await onPanel(first, donor.id);
    const me = await donorSession(app, 'leaver@donors.test');
    expect((await me.post(`/api/care-plans/mine/${memberId}/leave`).send({})).status).toBe(204);
    expect((await prisma.carePlanDonor.findUniqueOrThrow({ where: { id: memberId } })).status).toBe('LEFT');

    const second = await newPlan({ bloodGroup: 'O+' });
    const third = await newPlan({ bloodGroup: 'O+' });
    await onPanel(second, donor.id);
    await prisma.carePlanDonor.create({ data: { planId: third, donorId: donor.id, invitedById: (await prisma.user.findFirstOrThrow({ where: { email: 'bank@test.local' } })).id } });
    expect((await me.put('/api/care-plans/programme').send({ regularDonor: false })).body).toEqual({ regularDonor: false });
    const rows = await prisma.carePlanDonor.findMany({ where: { donorId: donor.id }, orderBy: { createdAt: 'asc' } });
    expect(rows.map((row) => row.status)).toEqual(['LEFT', 'LEFT', 'DECLINED']);
    expect((await me.get('/api/care-plans/mine')).body).toMatchObject({ regularDonor: false, memberships: [] });
  });
});
