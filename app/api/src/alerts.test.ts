// Tests for emergency alerts: which donors are matched and which are left
// in peace, who may send, read and answer an alert, that an alert says
// nothing about the patient, and that a hospital learns numbers, never
// names. They need a throwaway PostgreSQL database in DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { distanceKm, nearbyCities } = await import('./lib/cities.js');
const { addDays, bankToday, dayString } = await import('./lib/dates.js');
const { ALERT_MAX_DONORS, ALERT_QUIET_HOURS, NEARBY_KM } = await import('./lib/matchRules.js');
const { sealScreening } = await import('./lib/stock.js');
const { emptyDatabase, emptySupply } = await import('./test-support/db.js');
const { DONOR_PHONE, donorSession, emptyDonors, makeDonor } = await import('./test-support/matching.js');
const { freshAddress, makeBag, makeStaff, sessions } = await import('./test-support/supply.js');
const app = createApp();
const signIn = sessions(app);

type Agent = Awaited<ReturnType<typeof signIn>>;
let hospitals: Awaited<ReturnType<typeof makeStaff>>;
let patientCounter = 0;

/** A need typed in by the blood bank itself, not tied to a hospital request. */
const need = (changes: object = {}) => ({ bloodGroup: 'O+', city: 'Lahore', place: 'Hospital A', urgency: 'URGENT', unitsNeeded: 2, ...changes });

const send = async (body: object, email = 'bank@test.local') =>
  (await signIn(email)).post('/api/alerts').set('X-Forwarded-For', freshAddress()).send(body);
const preview = async (body: object) => (await signIn('bank@test.local')).post('/api/alerts/preview').send(body);

/** Files a hospital request as a ward of hospital A (Lahore) and returns its id. */
async function newRequest(changes: object = {}, email = 'ward-a@test.local'): Promise<string> {
  const ward = await signIn(email);
  const res = await ward.post('/api/requests').set('X-Forwarded-For', freshAddress()).send({
    patientRef: `MR-ALERT-${String(++patientCounter).padStart(4, '0')}`,
    bloodGroup: 'O+', unitsRequested: 2, urgency: 'URGENT', reason: 'TRAUMA', neededBy: dayString(bankToday()),
    ward: 'Secret Ward 9', notes: 'Hush-hush note',
    ...changes,
  });
  expect(res.status).toBe(201);
  return res.body.id;
}

/** The names of the donors an alert went to, in the order the database gives. */
async function reached(alertId: string): Promise<string[]> {
  const rows = await prisma.alertDelivery.findMany({ where: { alertId }, include: { donor: { select: { fullName: true } } } });
  return rows.map((row) => row.donor.fullName).sort();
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

describe('which cities are nearby', () => {
  it('measures the distance between two cities', () => {
    expect(distanceKm('Islamabad', 'Rawalpindi')).toBeGreaterThan(8);
    expect(distanceKm('Islamabad', 'Rawalpindi')).toBeLessThan(20);
    expect(Math.round(distanceKm('Lahore', 'Karachi')! / 100)).toBe(10); // about 1,030 km
    expect(distanceKm('lahore', 'LAHORE')).toBe(0);
    expect(distanceKm('Lahore', 'Atlantis')).toBeNull();
  });

  it('counts Rawalpindi as near Islamabad, and nothing as near Lahore', () => {
    expect(nearbyCities('Islamabad', NEARBY_KM).map((c) => c.city)).toEqual(['Islamabad', 'Rawalpindi']);
    expect(nearbyCities('Lahore', NEARBY_KM)).toEqual([{ city: 'Lahore', km: 0 }]);
    // A city we have no position for is near itself and nothing else.
    expect(nearbyCities('Gwadar', NEARBY_KM)).toEqual([{ city: 'Gwadar', km: 0 }]);
  });
});

describe('who an alert reaches', () => {
  it('reaches donors with a safe blood group in the same city', async () => {
    await makeDonor({ name: 'Same Group', group: 'A+' });
    await makeDonor({ name: 'Safe Group', group: 'O-' });
    await makeDonor({ name: 'Unsafe Group', group: 'B+' });
    await makeDonor({ name: 'Too Positive', group: 'AB+' });
    await makeDonor({ name: 'No Group Yet', group: null });
    const res = await send(need({ bloodGroup: 'A+' }));
    expect(res.status).toBe(201);
    expect(await reached(res.body.id)).toEqual(['Safe Group', 'Same Group']);
    expect(res.body.counts).toMatchObject({ alerted: 2, coming: 0, declined: 0, waiting: 2, donated: 0 });
  });

  it('reaches a nearby city, and not one that is far away', async () => {
    await makeDonor({ name: 'In Islamabad', city: 'Islamabad' });
    await makeDonor({ name: 'In Rawalpindi', city: 'Rawalpindi' });
    await makeDonor({ name: 'In Lahore', city: 'Lahore' });
    await makeDonor({ name: 'In Karachi', city: 'Karachi' });
    const res = await send(need({ city: 'Islamabad', place: 'Rehman Medical Centre' }));
    expect(await reached(res.body.id)).toEqual(['In Islamabad', 'In Rawalpindi']);
  });

  it('leaves out donors who may not give blood today', async () => {
    await makeDonor({ name: 'Free', gaveDaysAgo: 84 });
    await makeDonor({ name: 'Never Gave' });
    await makeDonor({ name: 'Gave Last Month', gaveDaysAgo: 30 });
    await makeDonor({ name: 'One Day Short', gaveDaysAgo: 83 });
    await makeDonor({ name: 'Too Old', age: 67 });
    await makeDonor({ name: 'Too Young', age: 16 });
    const res = await send(need());
    expect(await reached(res.body.id)).toEqual(['Free', 'Never Gave']);
  });

  it('never asks a donor whose blood failed a screening test', async () => {
    await makeDonor({ name: 'Clear' });
    const deferred = await makeDonor({ name: 'Deferred', gaveDaysAgo: 200 });
    const donation = await prisma.donation.create({ data: { donorId: deferred.id, donatedAt: addDays(bankToday(), -200), volumeMl: 450, location: 'Test' } });
    await prisma.bloodUnit.create({
      data: {
        donationId: donation.id, bagNumber: 'PCBB-TEST-DEFER', bloodGroup: 'O+', collectedOn: donation.donatedAt, expiresOn: addDays(donation.donatedAt, 35),
        status: 'DISCARDED', discardReason: 'FAILED_SCREENING', testedAt: new Date(), screeningEnc: sealScreening(['HBV']),
      },
    });
    const res = await send(need());
    expect(await reached(res.body.id)).toEqual(['Clear']);
  });

  it('leaves out donors who switched alerts off', async () => {
    await makeDonor({ name: 'Alerts On', alerts: true });
    await makeDonor({ name: 'Alerts Off', alerts: false });
    await makeDonor({ name: 'Never Chose' });
    const res = await send(need());
    expect(await reached(res.body.id)).toEqual(['Alerts On', 'Never Chose']);
  });

  it(`leaves a donor in peace for ${ALERT_QUIET_HOURS} hours after an alert`, async () => {
    await makeDonor({ name: 'Asked Once' });
    const first = await send(need());
    expect(first.status).toBe(201);

    // A second alert a moment later finds nobody left to ask.
    const second = await send(need({ place: 'Hospital B' }));
    expect(second.status).toBe(409);
    expect(second.body.error).toMatch(/No donor can be alerted/);
    expect(await prisma.donorAlert.count()).toBe(1);

    // Once the quiet hours are over, the donor can be asked again.
    await prisma.alertDelivery.updateMany({ data: { createdAt: new Date(Date.now() - (ALERT_QUIET_HOURS + 1) * 3600 * 1000) } });
    expect((await send(need({ place: 'Hospital B' }))).status).toBe(201);
  });

  it(`asks the patient's own group first and stops at ${ALERT_MAX_DONORS} donors`, async () => {
    for (let i = 0; i < 4; i++) await makeDonor({ name: `Universal ${i}`, group: 'O-' });
    for (let i = 0; i < ALERT_MAX_DONORS - 2; i++) await makeDonor({ name: `Own ${i}`, group: 'A-' });
    const shown = await preview(need({ bloodGroup: 'A-' }));
    expect(shown.body).toMatchObject({
      donors: ALERT_MAX_DONORS,
      overLimit: 2,
      byGroup: [{ bloodGroup: 'A-', donors: ALERT_MAX_DONORS - 2 }, { bloodGroup: 'O-', donors: 2 }],
    });
    const res = await send(need({ bloodGroup: 'A-' }));
    const names = await reached(res.body.id);
    expect(names).toHaveLength(ALERT_MAX_DONORS);
    // Every donor of the patient's own group is on the list. O negative fills what is left.
    expect(names.filter((name) => name.startsWith('Own'))).toHaveLength(ALERT_MAX_DONORS - 2);
  });
});

describe('the preview', () => {
  it('gives numbers and the words of the message, sends nothing and names nobody', async () => {
    await makeDonor({ name: 'Zainab Preview', email: 'zainab@donors.test' });
    await makeDonor({ name: 'Yasir Preview', gaveDaysAgo: 10 });
    const res = await preview(need({ urgency: 'EMERGENCY' }));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ donors: 1, withAccount: 1, resting: 0, overLimit: 0, openHours: 12, cities: [{ city: 'Lahore', km: 0, donors: 1 }] });
    expect(res.body.message).toBe(
      'PCBB: O+ blood is needed now for an emergency at Hospital A, Lahore. Your blood group can help. ' +
        'If you are well and can give blood today, please answer in your PCBB account or come to the blood bank. Thank you.',
    );
    expect(JSON.stringify(res.body)).not.toContain('Preview');
    expect(await prisma.donorAlert.count()).toBe(0);
    expect(await prisma.alertDelivery.count()).toBe(0);
  });

  it('says how many matching donors are resting after an earlier alert', async () => {
    await makeDonor();
    await makeDonor();
    await send(need());
    await makeDonor();
    expect((await preview(need())).body).toMatchObject({ donors: 1, resting: 2 });
  });

  it('refuses a need that is not filled in properly', async () => {
    for (const [changes, message] of [
      [{ bloodGroup: 'C+' }, /blood group/],
      [{ place: '' }, /where donors should come/],
      [{ urgency: 'ROUTINE' }, /how urgent/],
      [{ unitsNeeded: 0 }, /at least 1 bag/],
      [{ unitsNeeded: 500 }, /up to 50/],
    ] as const) {
      const res = await preview(need(changes));
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(message);
    }
  });
});

describe('an alert for a hospital request', () => {
  it('takes every detail from the request and nothing from the form', async () => {
    await makeDonor({ name: 'Lahore Donor' });
    await makeDonor({ name: 'Karachi Donor', city: 'Karachi' });
    const requestId = await newRequest();
    const res = await send({ requestId, bloodGroup: 'AB-', city: 'Karachi', place: 'Somewhere else', urgency: 'EMERGENCY', unitsNeeded: 50 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ bloodGroup: 'O+', city: 'Lahore', place: 'Hospital A', urgency: 'URGENT', unitsNeeded: 2, automatic: false, sentBy: 'bank', open: true });
    expect(res.body.request).toMatchObject({ id: requestId, hospital: 'Hospital A' });
    expect(res.body.number).toMatch(/^ALT-\d{4}-\d{6}$/);
    expect(await reached(res.body.id)).toEqual(['Lahore Donor']);
  });

  it('tells donors nothing about the patient', async () => {
    await makeDonor({ email: 'reader@donors.test' });
    const requestId = await newRequest({ patientRef: 'MR-SECRET-777', reason: 'CHILDBIRTH' });
    const sent = await send({ requestId });
    const mine = await (await donorSession(app, 'reader@donors.test')).get('/api/alerts/mine');
    for (const text of [sent.body.message, JSON.stringify(mine.body)]) {
      for (const secret of ['MR-SECRET-777', 'Secret Ward 9', 'Hush-hush', 'CHILDBIRTH', 'Childbirth', requestId]) expect(text).not.toContain(secret);
    }
    expect(mine.body.open[0]).toMatchObject({ bloodGroup: 'O+', place: 'Hospital A', city: 'Lahore', urgency: 'URGENT', response: 'NONE', open: true });
  });

  it('refuses a routine request, one that is no longer waiting, and one that does not exist', async () => {
    await makeDonor();
    const routine = await send({ requestId: await newRequest({ urgency: 'ROUTINE' }) });
    expect(routine.status).toBe(422);
    expect(routine.body.error).toMatch(/urgent and emergency/);

    const cancelled = await newRequest();
    await (await signIn('ward-a@test.local')).post(`/api/requests/${cancelled}/cancel`).send({});
    expect((await send({ requestId: cancelled })).status).toBe(409);

    expect((await send({ requestId: 'no-such-request' })).status).toBe(404);
    expect(await prisma.donorAlert.count()).toBe(0);
  });

  it('sends one alert per request at a time', async () => {
    await makeDonor();
    await makeDonor();
    const requestId = await newRequest();
    const first = await send({ requestId });
    expect(first.status).toBe(201);
    const again = await send({ requestId });
    expect(again.status).toBe(409);
    expect(again.body.error).toContain(first.body.number);
    expect((await preview({ requestId })).body.existingAlert).toMatchObject({ id: first.body.id });
  });

  it('stops asking by itself once the blood is found', async () => {
    await makeDonor({ email: 'late@donors.test' });
    await makeBag({ group: 'O+' });
    await makeBag({ group: 'O+' });
    const requestId = await newRequest();
    const alert = (await send({ requestId })).body;
    const bank = await signIn('bank@test.local');
    expect((await bank.post(`/api/requests/${requestId}/approve`).send({ units: 2 })).status).toBe(200);

    const after = await bank.get(`/api/alerts/${alert.id}`);
    expect(after.body).toMatchObject({ open: false, endedBecause: 'The blood was found' });
    const donor = await donorSession(app, 'late@donors.test');
    const mine = await donor.get('/api/alerts/mine');
    expect(mine.body.open).toEqual([]);
    expect(mine.body.past[0]).toMatchObject({ open: false, endedBecause: 'The blood was found' });
    const answer = await donor.post(`/api/alerts/mine/${alert.id}/respond`).send({ response: 'COMING' });
    expect(answer.status).toBe(409);
    expect((await bank.get('/api/alerts?view=open')).body.total).toBe(0);
    expect((await bank.get('/api/alerts?view=closed')).body.total).toBe(1);
  });
});

describe('an emergency the shelf cannot cover', () => {
  it('alerts matching donors by itself, at the moment the hospital asks', async () => {
    await makeDonor({ name: 'Negative Donor', group: 'AB-' });
    await makeDonor({ name: 'Wrong Group', group: 'AB+' });
    await makeBag({ group: 'AB-' }); // one bag on the shelf, three asked for
    const requestId = await newRequest({ bloodGroup: 'AB-', unitsRequested: 3, urgency: 'EMERGENCY' });

    const alert = await prisma.donorAlert.findFirstOrThrow({ where: { requestId } });
    expect(alert).toMatchObject({ createdById: null, urgency: 'EMERGENCY', bloodGroup: 'AB-', city: 'Lahore', place: 'Hospital A', unitsNeeded: 3 });
    expect(await reached(alert.id)).toEqual(['Negative Donor']);
    const logged = await prisma.auditLog.findFirstOrThrow({ where: { action: 'ALERT_SENT' } });
    expect(logged.detail).toBe('automatic, 1 donors');

    const list = await (await signIn('bank@test.local')).get('/api/alerts');
    expect(list.body.items[0]).toMatchObject({ automatic: true, sentBy: null, open: true });
  });

  it('stays silent when the shelf holds enough of the patient’s own group', async () => {
    await makeDonor();
    await makeBag({ group: 'O+' });
    await makeBag({ group: 'O+' });
    await newRequest({ urgency: 'EMERGENCY' });
    expect(await prisma.donorAlert.count()).toBe(0);
  });

  it('leaves an urgent request to the blood bank to decide', async () => {
    await makeDonor();
    await newRequest({ urgency: 'URGENT' });
    expect(await prisma.donorAlert.count()).toBe(0);
  });

  it('files the request all the same when no donor can be alerted', async () => {
    const requestId = await newRequest({ urgency: 'EMERGENCY' });
    expect(requestId).toBeTruthy();
    expect(await prisma.donorAlert.count()).toBe(0);
  });
});

describe('a donor and their alerts', () => {
  let alertId: string;
  let me: Agent;
  beforeEach(async () => {
    await makeDonor({ name: 'Me Myself', email: 'me@donors.test' });
    await makeDonor({ name: 'Somebody Else', email: 'else@donors.test', city: 'Karachi' });
    alertId = (await send(need())).body.id;
    me = await donorSession(app, 'me@donors.test');
  });

  it('shows me the alerts sent to me, and nobody else’s', async () => {
    const mine = await me.get('/api/alerts/mine');
    expect(mine.status).toBe(200);
    expect(mine.body).toMatchObject({ hasDonorRecord: true, emergencyAlerts: true, past: [] });
    expect(mine.body.open).toHaveLength(1);
    expect(mine.body.open[0]).toMatchObject({ id: alertId, response: 'NONE', donated: false });
    expect(Object.keys(mine.body.open[0])).not.toContain('counts');

    const other = await (await donorSession(app, 'else@donors.test')).get('/api/alerts/mine');
    expect(other.body.open).toEqual([]);
    expect((await me.get('/api/alerts/mine/count')).body).toEqual({ alerts: 1, invitations: 0 });
  });

  it('records my answer, lets me change it, and shows it to the blood bank', async () => {
    const yes = await me.post(`/api/alerts/mine/${alertId}/respond`).send({ response: 'COMING' });
    expect(yes.status).toBe(200);
    expect(yes.body).toMatchObject({ response: 'COMING', byStaff: false });
    expect((await me.get('/api/alerts/mine/count')).body.alerts).toBe(0);

    const bank = await signIn('bank@test.local');
    let seen = await bank.get(`/api/alerts/${alertId}`);
    expect(seen.body.counts).toMatchObject({ alerted: 1, coming: 1, waiting: 0 });
    expect(seen.body.deliveries[0]).toMatchObject({ fullName: 'Me Myself', response: 'COMING', byStaff: false, hasAccount: true, seen: true });

    expect((await me.post(`/api/alerts/mine/${alertId}/respond`).send({ response: 'DECLINED' })).body.response).toBe('DECLINED');
    seen = await bank.get(`/api/alerts/${alertId}`);
    expect(seen.body.counts).toMatchObject({ coming: 0, declined: 1 });
    expect((await me.post(`/api/alerts/mine/${alertId}/respond`).send({ response: 'MAYBE' })).status).toBe(400);
  });

  it('answers "not found" for an alert that was sent to someone else', async () => {
    const other = await donorSession(app, 'else@donors.test');
    const res = await other.post(`/api/alerts/mine/${alertId}/respond`).send({ response: 'COMING' });
    expect(res.status).toBe(404);
    expect((await prisma.alertDelivery.findFirstOrThrow({ where: { alertId } })).response).toBe('NONE');
    // The blood bank's pages are closed to donors altogether.
    for (const path of ['/api/alerts', `/api/alerts/${alertId}`]) expect((await other.get(path)).status).toBe(403);
    expect((await other.post(`/api/alerts/${alertId}/close`).send({})).status).toBe(403);
  });

  it('takes no answer once the blood bank has closed the alert or its time ran out', async () => {
    const bank = await signIn('bank@test.local');
    const closed = await bank.post(`/api/alerts/${alertId}/close`).send({ reason: 'Enough donors are on their way' });
    expect(closed.body).toMatchObject({ open: false, endedBecause: 'Enough donors are on their way' });
    expect((await me.post(`/api/alerts/mine/${alertId}/respond`).send({ response: 'COMING' })).status).toBe(409);
    expect((await bank.post(`/api/alerts/${alertId}/close`).send({})).status).toBe(409);

    await prisma.alertDelivery.updateMany({ data: { createdAt: new Date(Date.now() - 48 * 3600 * 1000) } });
    const second = (await send(need())).body;
    await prisma.donorAlert.update({ where: { id: second.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await me.post(`/api/alerts/mine/${second.id}/respond`).send({ response: 'COMING' })).status).toBe(409);
    expect((await bank.get(`/api/alerts/${second.id}`)).body.endedBecause).toBe('Its time ran out');
  });

  it('lets me switch alerts off, and then no alert is addressed to me', async () => {
    const off = await me.put('/api/alerts/preferences').send({ emergencyAlerts: false });
    expect(off.body).toEqual({ emergencyAlerts: false });
    expect((await me.get('/api/alerts/mine')).body.emergencyAlerts).toBe(false);
    await prisma.alertDelivery.updateMany({ data: { createdAt: new Date(Date.now() - 48 * 3600 * 1000) } });
    expect((await send(need())).status).toBe(409);

    await me.put('/api/alerts/preferences').send({ emergencyAlerts: true });
    expect((await send(need())).status).toBe(201);
    expect((await me.put('/api/alerts/preferences').send({ emergencyAlerts: 'no' })).status).toBe(400);
    // Staff cannot flip a donor's switch: the route is the donor's own.
    expect((await (await signIn('bank@test.local')).put('/api/alerts/preferences').send({ emergencyAlerts: false })).status).toBe(403);
  });

  it('counts me as having given once a donation is on record', async () => {
    const bank = await signIn('bank@test.local');
    const donor = await prisma.donor.findFirstOrThrow({ where: { fullName: 'Me Myself' } });
    const given = await bank.post(`/api/donors/${donor.id}/donations`).send({ donatedAt: dayString(bankToday()), volumeMl: 450, hemoglobin: 13.5, location: 'Hospital A' });
    expect(given.status).toBe(201);
    const seen = await bank.get(`/api/alerts/${alertId}`);
    expect(seen.body.counts.donated).toBe(1);
    expect(seen.body.deliveries[0].donated).toBe(true);
    expect((await me.get('/api/alerts/mine')).body.open[0].donated).toBe(true);
  });
});

describe('the blood bank and its alerts', () => {
  it('lists the donors on an alert without phone numbers or CNICs, and logs the look', async () => {
    const donor = await makeDonor({ name: 'Listed Donor' });
    const alert = (await send(need())).body;
    const bank = await signIn('bank@test.local');
    const res = await bank.get(`/api/alerts/${alert.id}`);
    expect(res.status).toBe(200);
    expect(res.body.deliveries).toEqual([
      { id: expect.any(String), donorId: donor.id, fullName: 'Listed Donor', bloodGroup: 'O+', city: 'Lahore', hasAccount: false, seen: false, response: 'NONE', respondedAt: null, byStaff: false, donated: false },
    ]);
    const text = JSON.stringify(res.body);
    for (const secret of [DONOR_PHONE, donor.cnic, 'House']) expect(text).not.toContain(secret);
    const logged = await prisma.auditLog.findFirstOrThrow({ where: { action: 'VIEW', entity: 'DonorAlert' } });
    expect(logged).toMatchObject({ entityId: alert.id, detail: '1 donors listed' });
  });

  it('takes an answer by phone, marks it as typed in by staff, and can take it back', async () => {
    await makeDonor({ name: 'Phoned Donor' });
    const alert = (await send(need())).body;
    const bank = await signIn('bank@test.local');
    const deliveryId = alert.deliveries[0].id;
    const coming = await bank.post(`/api/alerts/${alert.id}/deliveries/${deliveryId}`).send({ response: 'COMING' });
    expect(coming.body.deliveries[0]).toMatchObject({ response: 'COMING', byStaff: true });
    expect(coming.body.counts.coming).toBe(1);
    const undone = await bank.post(`/api/alerts/${alert.id}/deliveries/${deliveryId}`).send({ response: 'NONE' });
    expect(undone.body.deliveries[0]).toMatchObject({ response: 'NONE', byStaff: false, respondedAt: null });

    expect((await bank.post(`/api/alerts/${alert.id}/deliveries/nobody`).send({ response: 'COMING' })).status).toBe(404);
    await bank.post(`/api/alerts/${alert.id}/close`).send({});
    expect((await bank.post(`/api/alerts/${alert.id}/deliveries/${deliveryId}`).send({ response: 'COMING' })).status).toBe(409);
  });

  it('lets only the blood bank send and close, and the auditor read', async () => {
    await makeDonor();
    for (const email of ['ward-a@test.local', 'lab@test.local', 'auditor@test.local', 'donor@test.local']) {
      expect((await send(need(), email)).status, email).toBe(403);
      expect((await (await signIn(email)).post('/api/alerts/preview').send(need())).status, email).toBe(403);
    }
    expect(await prisma.donorAlert.count()).toBe(0);
    const alert = (await send(need(), 'admin@test.local')).body;

    const auditor = await signIn('auditor@test.local');
    expect((await auditor.get('/api/alerts')).body.total).toBe(1);
    expect((await auditor.get(`/api/alerts/${alert.id}`)).status).toBe(200);
    expect((await auditor.post(`/api/alerts/${alert.id}/close`).send({})).status).toBe(403);
    expect((await auditor.post(`/api/alerts/${alert.id}/deliveries/${alert.deliveries[0].id}`).send({ response: 'COMING' })).status).toBe(403);

    for (const email of ['lab@test.local', 'ward-a@test.local']) {
      const agent = await signIn(email);
      expect((await agent.get('/api/alerts')).status, email).toBe(403);
      expect((await agent.get(`/api/alerts/${alert.id}`)).status, email).toBe(403);
    }
    for (const path of ['/api/alerts', '/api/alerts/mine', `/api/alerts/${alert.id}`]) expect((await request(app).get(path)).status).toBe(401);
    expect((await (await signIn('bank@test.local')).get('/api/alerts/no-such-alert')).status).toBe(404);
  });

  it('tells the form which cities and rules there are', async () => {
    const options = await (await signIn('bank@test.local')).get('/api/alerts/options');
    expect(options.body.cities).toEqual(expect.arrayContaining(['Lahore', 'Islamabad', 'Rawalpindi']));
    expect([...options.body.urgencies].sort()).toEqual(['EMERGENCY', 'URGENT']);
    expect(options.body.rules).toMatchObject({ maxDonors: ALERT_MAX_DONORS, quietHours: ALERT_QUIET_HOURS });
    expect((await (await signIn('ward-a@test.local')).get('/api/alerts/options')).status).toBe(403);
  });
});

describe('what a hospital learns about the alerts for its request', () => {
  it('gets numbers, never names, and no way into the alert itself', async () => {
    await makeDonor({ name: 'Hidden Donor', email: 'hidden@donors.test' });
    const requestId = await newRequest();
    const alert = (await send({ requestId })).body;
    await (await donorSession(app, 'hidden@donors.test')).post(`/api/alerts/mine/${alert.id}/respond`).send({ response: 'COMING' });

    const ward = await signIn('ward-a@test.local');
    const res = await ward.get(`/api/alerts/request/${requestId}`);
    expect(res.status).toBe(200);
    expect(res.body.alerts).toEqual([
      { id: null, number: alert.number, sentAt: expect.any(String), automatic: false, open: true, endedBecause: null, counts: { alerted: 1, coming: 1, declined: 0, waiting: 0, donated: 0 } },
    ]);
    expect(JSON.stringify(res.body)).not.toContain('Hidden');

    // The blood bank gets the same numbers with a link to the alert.
    const bank = await (await signIn('bank@test.local')).get(`/api/alerts/request/${requestId}`);
    expect(bank.body.alerts[0].id).toBe(alert.id);
  });

  it('answers "not found" for another hospital’s request', async () => {
    await makeDonor();
    const requestId = await newRequest();
    await send({ requestId });
    expect((await (await signIn('ward-b@test.local')).get(`/api/alerts/request/${requestId}`)).status).toBe(404);
    expect((await (await signIn('ward-none@test.local')).get(`/api/alerts/request/${requestId}`)).status).toBe(404);
    expect(hospitals.b.id).not.toBe(hospitals.a.id);
  });
});
