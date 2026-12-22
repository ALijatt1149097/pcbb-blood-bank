// Tests for the live map of a public appeal: who may see whose position,
// that nothing is stored without consent, that positions are forgotten when
// they should be, and how a ride is sent to where a donor is standing.
// They need a throwaway PostgreSQL database in DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const live = await import('./lib/live.js');
const { cityPoint } = await import('./lib/geo.js');
const { RIDE_PARTNERS } = await import('./lib/ridePartner.js');
const { rideOptions } = await import('./lib/rides.js');
const { emptyAppeals, emptyCare, emptyDatabase } = await import('./test-support/db.js');
const { makeAppeal, makePerson } = await import('./test-support/appeals.js');
const { freshAddress, makeStaff, sessions } = await import('./test-support/supply.js');
const app = createApp();
const signIn = sessions(app);

type Person = Awaited<ReturnType<typeof makePerson>>;
let hospitals: Awaited<ReturnType<typeof makeStaff>>;
// Asma asked for blood. Omar and Bina offered. Abid has nothing to do with it.
let asma: Person, omar: Person, bina: Person, abid: Person;
let appealId: string;
let omarOffer: string, binaOffer: string;

const as = async (email: string) => {
  const agent = await signIn(email);
  return {
    get: (path: string) => agent.get(path).set('X-Forwarded-For', freshAddress()),
    post: (path: string, body: object = {}) => agent.post(path).set('X-Forwarded-For', freshAddress()).send(body),
    put: (path: string, body: object = {}) => agent.put(path).set('X-Forwarded-For', freshAddress()).send(body),
    del: (path: string) => agent.delete(path).set('X-Forwarded-For', freshAddress()),
  };
};

const LAHORE = cityPoint('Lahore')!;
/** A spot in Lahore, a little way from the middle. */
const spot = (north = 0.01, east = 0.01) => ({ latitude: LAHORE.latitude + north, longitude: LAHORE.longitude + east });
const share = async (email: string, body: object = {}, id = appealId) =>
  (await as(email)).put(`/api/live/appeals/${id}/me`, { ...spot(), accuracy: 12, consent: true, ...body });
const map = async (email: string, id = appealId) => (await as(email)).get(`/api/live/appeals/${id}`);
const sendRide = async (email: string, offerId: string, partner = RIDE_PARTNERS[0]!.id) =>
  (await as(email)).post(`/api/live/appeals/${appealId}/offers/${offerId}/ride`, { partner });
/** Makes a stored position look `minutes` old. */
const age = (userId: string, minutes: number) =>
  prisma.$executeRaw`UPDATE "LivePosition" SET "updatedAt" = ${new Date(Date.now() - minutes * 60 * 1000)} WHERE "userId" = ${userId}`;
/** Makes a ride look as if it was booked `seconds` ago, so the simulated driver has moved on. */
const rideBookedAgo = async (rideId: string, seconds: number) => {
  const at = new Date(Date.now() - seconds * 1000);
  await prisma.rideEvent.updateMany({ where: { rideId, status: 'BOOKED' }, data: { at } });
  await prisma.ride.update({ where: { id: rideId }, data: { createdAt: at, pickupAt: at } });
};

beforeAll(async () => {
  await emptyDatabase();
  hospitals = await makeStaff();
  asma = await makePerson('Asma Poster', { group: 'A+' });
  omar = await makePerson('Omar Donor', { group: 'O-' });
  bina = await makePerson('Bina Donor', { group: 'O-' });
  abid = await makePerson('Abid Stranger', { group: 'O-' });
});

beforeEach(async () => {
  await prisma.auditLog.deleteMany();
  await emptyCare();
  await emptyAppeals();
  const appeal = await makeAppeal(asma.userId, { group: 'O-' });
  appealId = appeal.id;
  const offers = await Promise.all(
    [omar, bina].map((person) => prisma.appealOffer.create({ data: { appealId, donorId: person.donorId!, userId: person.userId, status: 'OFFERED' } })),
  );
  [omarOffer, binaOffer] = offers.map((offer) => offer.id) as [string, string];
});

afterAll(async () => {
  await emptyDatabase();
  await prisma.$disconnect();
});

describe('who may open the live map', () => {
  it('needs a signed-in person', async () => {
    const { default: request } = await import('supertest');
    expect((await request(app).get(`/api/live/appeals/${appealId}`)).status).toBe(401);
  });

  it('answers "not found" to anyone who is not part of the appeal', async () => {
    for (const email of [abid.email, 'auditor@test.local', 'lab@test.local', 'ward-a@test.local', 'donor@test.local']) {
      expect((await map(email)).status, email).toBe(404);
      expect((await share(email)).status, email).toBe(404);
    }
    expect((await map(asma.email, 'no-such-appeal')).status).toBe(404);
  });

  it('lets in the requester, a donor whose offer stands, and blood bank staff', async () => {
    expect((await map(asma.email)).body.me).toMatchObject({ role: 'OWNER', canShare: true });
    expect((await map(omar.email)).body.me).toMatchObject({ role: 'DONOR', canShare: true, offerId: omarOffer });
    expect((await map('bank@test.local')).body.me).toMatchObject({ role: 'STAFF', canShare: false });
  });

  it('counts the staff of the hospital an appeal was posted for as the requester', async () => {
    await prisma.appeal.update({ where: { id: appealId }, data: { hospitalId: hospitals.a.id } });
    expect((await map('ward-a@test.local')).body.me.role).toBe('OWNER');
    expect((await map('ward-b@test.local')).status).toBe(404);
  });

  it('shuts a donor out as soon as the offer is withdrawn', async () => {
    await prisma.appealOffer.update({ where: { id: omarOffer }, data: { status: 'WITHDRAWN' } });
    expect((await map(omar.email)).status).toBe(404);
  });

  it('shows the hospital and the PCBB centres of the city, marked as approximate', async () => {
    const { places } = (await map(asma.email)).body;
    expect(places[0]).toMatchObject({ kind: 'HOSPITAL', name: 'Jinnah Hospital', approximate: true });
    expect(places.filter((place: { kind: string }) => place.kind === 'CENTRE').length).toBeGreaterThan(0);
    // The same hospital is always drawn in the same spot.
    expect((await map(omar.email)).body.places[0].point).toEqual(places[0].point);
  });
});

describe('sharing a position', () => {
  it('stores nothing without the person agreeing', async () => {
    for (const consent of [undefined, false, 'yes']) {
      const res = await (await as(omar.email)).put(`/api/live/appeals/${appealId}/me`, { ...spot(), consent });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/agree/i);
    }
    expect(await prisma.livePosition.count()).toBe(0);
  });

  it('refuses a position that is not on the globe', async () => {
    expect((await share(omar.email, { latitude: 91 })).status).toBe(400);
    expect((await share(omar.email, { longitude: 'east' })).status).toBe(400);
  });

  it('keeps only the latest position, one row per person, encrypted', async () => {
    expect((await share(omar.email)).status).toBe(200);
    await share(omar.email, spot(0.02, 0.03));
    const rows = await prisma.livePosition.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.pointEnc).not.toContain(String(LAHORE.latitude + 0.02).slice(0, 6));
    expect(live.openFix(rows[0]!.pointEnc)).toMatchObject({ latitude: 31.5404, longitude: 74.3887, accuracy: 12 });
  });

  it('does not let blood bank staff share', async () => {
    expect((await share('bank@test.local')).status).toBe(403);
  });

  it('shows the requester every donor who is sharing, by name', async () => {
    await share(omar.email);
    await share(bina.email, spot(-0.01, 0.02));
    await share(asma.email, spot(0.03, 0));
    const { people } = (await map(asma.email)).body;
    expect(people.map((person: { label: string }) => person.label).sort()).toEqual(['Bina Donor', 'Omar Donor', 'You']);
    expect(people.find((person: { isMe: boolean }) => person.isMe).kind).toBe('REQUESTER');
  });

  it('shows a donor the requester and themselves, never another donor', async () => {
    await share(omar.email);
    await share(bina.email, spot(-0.01, 0.02));
    await share(asma.email, spot(0.03, 0));
    const res = await map(omar.email);
    expect(res.body.people.map((person: { label: string }) => person.label).sort()).toEqual(['The person who asked', 'You']);
    expect(JSON.stringify(res.body)).not.toContain('Bina');
    expect(res.body.donors).toEqual([]);
  });

  it('lets blood bank staff see everyone', async () => {
    await share(omar.email);
    await share(asma.email);
    expect((await map('bank@test.local')).body.people).toHaveLength(2);
  });

  it('marks a position that has gone quiet as stale', async () => {
    await share(omar.email);
    await age(omar.userId, 3);
    expect((await map(asma.email)).body.people[0].stale).toBe(true);
  });

  it('stops at once when the person says so, and can be stopped even after the appeal ended', async () => {
    await share(omar.email);
    await prisma.appeal.update({ where: { id: appealId }, data: { status: 'CLOSED' } });
    expect((await (await as(omar.email)).del(`/api/live/appeals/${appealId}/me`)).body).toEqual({ sharing: false });
    expect(await prisma.livePosition.count()).toBe(0);
  });

  it('writes that sharing began and ended in the log, never where the person was', async () => {
    await share(omar.email);
    await share(omar.email);
    await (await as(omar.email)).del(`/api/live/appeals/${appealId}/me`);
    const log = await prisma.auditLog.findMany({ where: { action: { startsWith: 'LIVE_' } }, orderBy: { createdAt: 'asc' } });
    expect(log.map((row) => row.action)).toEqual(['LIVE_SHARE_STARTED', 'LIVE_SHARE_STOPPED']);
    expect(JSON.stringify(log)).not.toMatch(/31\.5|74\.3/);
  });
});

describe('forgetting', () => {
  it('deletes a position after half an hour of silence', async () => {
    await share(omar.email);
    await age(omar.userId, live.LIVE_FORGET_MINUTES + 1);
    expect((await map(asma.email)).body.people).toEqual([]);
    expect(await prisma.livePosition.count()).toBe(0);
  });

  it('deletes a donor’s position when the offer no longer stands', async () => {
    await share(omar.email);
    await share(bina.email);
    await prisma.appealOffer.update({ where: { id: omarOffer }, data: { status: 'NOT_NEEDED' } });
    const res = await map(asma.email);
    expect(res.body.people.map((person: { label: string }) => person.label)).toEqual(['Bina Donor']);
    expect(await prisma.livePosition.count({ where: { userId: omar.userId } })).toBe(0);
  });

  it('deletes every position when the appeal is over, and accepts no more', async () => {
    await share(omar.email);
    await share(asma.email);
    await prisma.appeal.update({ where: { id: appealId }, data: { status: 'FULFILLED' } });
    expect((await share(asma.email)).status).toBe(409);
    const res = await map(asma.email);
    expect(res.body).toMatchObject({ live: false, people: [], places: [], rides: [] });
    expect(await prisma.livePosition.count()).toBe(0);
  });

  it('treats an appeal whose date has passed as over', async () => {
    await share(omar.email);
    await prisma.appeal.update({ where: { id: appealId }, data: { neededBy: new Date('2020-01-01') } });
    expect((await map(asma.email)).body.live).toBe(false);
    expect(await prisma.livePosition.count()).toBe(0);
  });
});

describe('a ride to where the donor is', () => {
  it('is offered to the requester only once the donor shares and allows it', async () => {
    let donors = (await map(asma.email)).body.donors;
    expect(donors.find((donor: { offerId: string }) => donor.offerId === omarOffer)).toMatchObject({ sharing: false, canSendRide: false, whyNot: expect.stringMatching(/not sharing/) });

    await share(omar.email);
    donors = (await map(asma.email)).body.donors;
    expect(donors.find((donor: { offerId: string }) => donor.offerId === omarOffer)).toMatchObject({ sharing: true, rideOk: false, canSendRide: false, whyNot: expect.stringMatching(/not allowed/) });
    expect((await sendRide(asma.email, omarOffer)).status).toBe(409);

    await share(omar.email, { rideOk: true });
    const ready = (await map(asma.email)).body.donors.find((donor: { offerId: string }) => donor.offerId === omarOffer);
    expect(ready).toMatchObject({ canSendRide: true, whyNot: null });
    expect(ready.rideOptions).toHaveLength(RIDE_PARTNERS.length);
    expect(ready.rideOptions[0].fareRupees).toBeGreaterThan(0);
  });

  it('keeps the donor’s choice when a later position does not mention it', async () => {
    await share(omar.email, { rideOk: true });
    await share(omar.email);
    expect((await prisma.livePosition.findFirstOrThrow()).rideOk).toBe(true);
    await share(omar.email, { rideOk: false });
    expect((await prisma.livePosition.findFirstOrThrow()).rideOk).toBe(false);
  });

  it('ignores "send me a ride" from the requester’s own position', async () => {
    await share(asma.email, { rideOk: true });
    expect((await prisma.livePosition.findFirstOrThrow()).rideOk).toBe(false);
  });

  it('books the ride from the donor’s position to the hospital', async () => {
    await share(omar.email, { rideOk: true });
    const res = await sendRide(asma.email, omarOffer);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.number).toMatch(/^RIDE-\d{4}-\d{6}$/);

    const ride = await prisma.ride.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(ride).toMatchObject({ donorId: omar.donorId, bookedById: asma.userId, offerId: omarOffer, placeName: 'Jinnah Hospital', direction: 'TO_CENTRE', status: 'BOOKED' });
    expect(live.openRidePoint(ride.pickupPointEnc)).toEqual({ latitude: 31.5304, longitude: 74.3687 });
    expect(live.openRidePoint(ride.dropPointEnc)).toEqual(live.hospitalPoint({ hospitalName: 'Jinnah Hospital', city: 'Lahore' }));
    expect(ride.pickupPointEnc).not.toContain('31.53');
    expect(ride.distanceKm).toBeGreaterThanOrEqual(1);

    // Both of them see it on the map. The other donor does not.
    expect((await map(asma.email)).body.rides[0]).toMatchObject({ id: ride.id, donorName: 'Omar Donor', bookedByMe: true, status: 'BOOKED' });
    expect((await map(omar.email)).body.rides[0]).toMatchObject({ id: ride.id, donorName: 'You', bookedByMe: false });
    expect((await map(bina.email)).body.rides).toEqual([]);
  });

  it('writes who booked it in the log, without the position', async () => {
    await share(omar.email, { rideOk: true });
    await sendRide(asma.email, omarOffer);
    const row = await prisma.auditLog.findFirstOrThrow({ where: { action: 'RIDE_BOOKED' } });
    expect(row.detail).toMatch(/TO_HOSPITAL .* by requester/);
    expect(row.detail).not.toMatch(/31\.5|74\.3/);
  });

  it('refuses a position that is too old', async () => {
    await share(omar.email, { rideOk: true });
    await age(omar.userId, live.RIDE_POSITION_MAX_MINUTES + 1);
    const res = await sendRide(asma.email, omarOffer);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/too old/);
  });

  it('refuses a donor who is far outside the city', async () => {
    await share(omar.email, { rideOk: true, latitude: LAHORE.latitude + 1 });
    const res = await sendRide(asma.email, omarOffer);
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/too far/);
  });

  it('allows one ride at a time, and no second ride after one was taken', async () => {
    await share(omar.email, { rideOk: true });
    const first = await sendRide(asma.email, omarOffer);
    expect((await sendRide(asma.email, omarOffer)).status).toBe(409);
    expect((await map(asma.email)).body.donors.find((donor: { offerId: string }) => donor.offerId === omarOffer).whyNot).toMatch(/on its way/);

    await rideBookedAgo(first.body.id, 600);
    expect((await map(asma.email)).body.rides[0].status).toBe('COMPLETED');
    await share(omar.email, { rideOk: true });
    const again = await sendRide(asma.email, omarOffer);
    expect(again.status).toBe(409);
    expect(again.body.error).toMatch(/has been taken/);
  });

  it('lets a donor book their own ride, but not one for another donor', async () => {
    await share(omar.email);
    await share(bina.email, { rideOk: true });
    expect((await map(omar.email)).body.me).toMatchObject({ canBookRide: true, whyNoRide: null });
    expect((await sendRide(omar.email, binaOffer)).status).toBe(404);
    expect((await sendRide(omar.email, omarOffer)).status).toBe(201);
    expect((await map(omar.email)).body.me).toMatchObject({ canBookRide: false, whyNoRide: expect.stringMatching(/on its way/) });
  });

  it('refuses everyone else, and an unknown ride company', async () => {
    await share(omar.email, { rideOk: true });
    expect((await sendRide(abid.email, omarOffer)).status).toBe(404);
    expect((await sendRide('bank@test.local', omarOffer)).status).toBe(404);
    expect((await sendRide(asma.email, 'no-such-offer')).status).toBe(404);
    expect((await sendRide(asma.email, omarOffer, 'Uber')).status).toBe(400);
    expect(await prisma.ride.count()).toBe(0);
  });

  it('moves the driver towards the donor, then to the hospital', async () => {
    await share(omar.email, { rideOk: true });
    const { body } = await sendRide(asma.email, omarOffer);
    expect((await map(asma.email)).body.rides[0].driverPoint).toBeNull();

    await rideBookedAgo(body.id, 12);
    const coming = (await map(asma.email)).body.rides[0];
    expect(coming).toMatchObject({ status: 'DRIVER_ASSIGNED', driver: { name: expect.any(String), plate: expect.any(String) } });
    const pickup = { latitude: 31.5304, longitude: 74.3687 };
    const far = live.driveKm(coming.driverPoint, pickup);

    await rideBookedAgo(body.id, 20);
    const closer = (await map(omar.email)).body.rides[0];
    expect(live.driveKm(closer.driverPoint, pickup)).toBeLessThanOrEqual(far);

    await rideBookedAgo(body.id, 600);
    const done = (await map(asma.email)).body.rides[0];
    expect(done).toMatchObject({ status: 'COMPLETED', driverPoint: null, can: { cancel: false } });
  });

  it('can be cancelled by the requester or by the donor until it sets off', async () => {
    await share(omar.email, { rideOk: true });
    const first = await sendRide(asma.email, omarOffer);
    expect((await (await as(bina.email)).post(`/api/live/appeals/${appealId}/rides/${first.body.id}/cancel`)).status).toBe(404);
    expect((await (await as(omar.email)).post(`/api/live/appeals/${appealId}/rides/${first.body.id}/cancel`)).body.status).toBe('CANCELLED');

    // A cancelled ride leaves room for one more.
    const second = await sendRide(asma.email, omarOffer);
    expect(second.status).toBe(201);
    await rideBookedAgo(second.body.id, 600);
    const late = await (await as(asma.email)).post(`/api/live/appeals/${appealId}/rides/${second.body.id}/cancel`);
    expect(late.status).toBe(409);
  });

  it('does not count towards the "rides without donating" rule for rides to a centre', async () => {
    await share(omar.email, { rideOk: true });
    const { body } = await sendRide(asma.email, omarOffer);
    await rideBookedAgo(body.id, 600);
    await map(asma.email);
    const donor = await prisma.donor.findUniqueOrThrow({ where: { id: omar.donorId! } });
    const options = await rideOptions(donor);
    expect(options.openRide).toBeNull();
    // The hospital ride is not mistaken for a visit to a centre that earns a ride home.
    expect(options.home.allowed).toBe(false);
  });

  it('shows up in the donor’s own list of rides with the hospital as the place', async () => {
    await share(omar.email, { rideOk: true });
    const { body } = await sendRide(asma.email, omarOffer);
    const list = await (await as(omar.email)).get('/api/rides');
    expect(list.body.items[0]).toMatchObject({ id: body.id, appealId, centre: { name: 'Jinnah Hospital' } });
    const one = await (await as(omar.email)).get(`/api/rides/${body.id}`);
    expect(one.body).toMatchObject({ appealId, centre: { name: 'Jinnah Hospital' } });
  });
});
