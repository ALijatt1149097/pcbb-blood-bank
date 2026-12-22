// Tests for donor rides: who may book and see them, the rules a booking must
// meet, that one donor never sees another's ride, how a ride moves on, and
// what the simulated ride partner answers. They need a throwaway PostgreSQL
// database in DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { quote, track, distanceKm, RIDE_PARTNERS } = await import('./lib/ridePartner.js');
const { RIDE_MAX_DAYS_AHEAD, RIDES_WITHOUT_DONATING } = await import('./lib/rides.js');
const { emptyCare, emptyDatabase } = await import('./test-support/db.js');
const { ageRide, makeCareAccounts, makeDonor } = await import('./test-support/care.js');
const { freshAddress, makeStaff, sessions } = await import('./test-support/supply.js');
const app = createApp();
const signIn = sessions(app);

type Agent = Awaited<ReturnType<typeof signIn>>;
const HOUR_MS = 3600 * 1000;
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR_MS).toISOString();

/** What the booking form sends. A ride to the Lahore centre, now, by motorbike, unless changed. */
const form = (changes: object = {}) => ({ direction: 'TO_CENTRE', centreId: 'LHE', partner: 'BYKEA', shareConsent: true, ...changes });
const bookAs = (who: Agent, changes: object = {}) => who.post('/api/rides').set('X-Forwarded-For', freshAddress()).send(form(changes));

/** Books a ride for the signed-in donor and returns its id. */
async function newRide(email = 'donor@test.local', changes: object = {}): Promise<string> {
  const res = await bookAs(await signIn(email), changes);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.id;
}

let me: Awaited<ReturnType<typeof makeDonor>>;
let other: Awaited<ReturnType<typeof makeDonor>>;

beforeAll(async () => {
  await emptyDatabase();
  await makeStaff();
  await makeCareAccounts();
});

beforeEach(async () => {
  await emptyCare();
  await prisma.donation.deleteMany();
  await prisma.donor.deleteMany();
  me = await makeDonor({ account: 'donor@test.local' });
  other = await makeDonor({ account: 'donor2@test.local' });
});

afterAll(async () => {
  await emptyDatabase();
  await prisma.$disconnect();
});

describe('the simulated ride partner', () => {
  const booking = (changes: object = {}) => ({
    partner: 'BYKEA', partnerRef: 'BYK-TEST000001', bookedAt: new Date('2026-12-22T05:00:00Z'), pickupAt: new Date('2026-12-22T05:00:00Z'), distanceKm: 6, ...changes,
  });
  const after = (seconds: number, b = booking()) => track(b, new Date(b.bookedAt.getTime() + seconds * 1000));

  it('gives the same made-up distance for the same trip, between 2 and 16 km', () => {
    const km = distanceKm('House 1, Street 9, Model Town, Lahore', 'LHE');
    expect(km).toBeGreaterThanOrEqual(2);
    expect(km).toBeLessThanOrEqual(16);
    // Spaces, capitals and commas do not make it a different place.
    expect(distanceKm('house 1 street 9 model town lahore', 'LHE')).toBe(km);
    expect(distanceKm('House 2, Street 9, Model Town, Lahore', 'LHE')).not.toBe(km);
  });

  it('quotes every partner, cheapest first, in round tens of rupees', () => {
    const offers = quote('House 1, Street 9, Model Town, Lahore', 'LHE');
    expect(offers.map((o) => o.partner).sort()).toEqual(RIDE_PARTNERS.map((p) => p.id).sort());
    expect(offers[0]!.fareRupees).toBeLessThanOrEqual(offers[1]!.fareRupees);
    for (const offer of offers) {
      expect(offer.fareRupees % 10).toBe(0);
      expect(offer.fareRupees).toBeGreaterThan(0);
      expect(offer.minutes).toBeGreaterThanOrEqual(5);
    }
    // A motorbike costs less than a car for the same trip.
    expect(offers[0]!.partner).toBe('BYKEA');
  });

  it('moves a ride forward with time and never back', () => {
    expect(after(0).status).toBe('BOOKED');
    expect(after(0).driver).toBeNull();
    expect(after(11).status).toBe('DRIVER_ASSIGNED');
    expect(after(11).driver).toMatchObject({ name: expect.any(String), vehicle: expect.any(String), plate: expect.stringMatching(/^[A-Z]{3}-\d{4}$/) });
    expect(after(600).status).toBe('COMPLETED');
    expect(after(600).steps.map((s) => s.status)).toEqual(['BOOKED', 'DRIVER_ASSIGNED', 'ARRIVED', 'ON_TRIP', 'COMPLETED']);
    const order = ['BOOKED', 'DRIVER_ASSIGNED', 'ARRIVED', 'ON_TRIP', 'COMPLETED'];
    let reached = 0;
    for (let second = 0; second <= 200; second++) {
      const at = order.indexOf(after(second).status);
      expect(at).toBeGreaterThanOrEqual(reached);
      reached = at;
    }
    expect(reached).toBe(4);
  });

  it('keeps the same driver for the whole ride', () => {
    expect(after(11).driver).toEqual(after(600).driver);
    expect(after(11, booking({ partnerRef: 'BYK-TEST000002' })).driver).not.toEqual(after(11).driver);
  });

  it('waits with a ride booked ahead, and has the driver at the door at the pickup time', () => {
    const ahead = booking({ pickupAt: new Date('2026-12-23T04:00:00Z') });
    expect(after(3600, ahead).status).toBe('BOOKED');
    const atPickup = track(ahead, ahead.pickupAt);
    expect(atPickup.status).toBe('ARRIVED');
    expect(atPickup.steps.at(-1)!.at).toEqual(ahead.pickupAt);
  });
});

describe('a donor books a ride', () => {
  it('is told which rides are open to them before booking', async () => {
    const donor = await signIn('donor@test.local');
    const res = await donor.get('/api/rides/options');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      donor: { id: me.id, city: 'Lahore', registeredAddress: expect.stringContaining('Model Town, Lahore') },
      toCentre: { allowed: true, reason: null },
      home: { allowed: false },
      homeCentreId: null,
      openRide: null,
      rules: { maxDaysAhead: RIDE_MAX_DAYS_AHEAD },
    });
    expect(res.body.centres).toEqual([expect.objectContaining({ id: 'LHE', city: 'Lahore' })]);
    expect(res.body.partners.map((p: { id: string }) => p.id)).toEqual(['BYKEA', 'INDRIVE']);
  });

  it('gets a price from every partner for the trip', async () => {
    const donor = await signIn('donor@test.local');
    const res = await donor.post('/api/rides/quote').send({ centreId: 'LHE' });
    expect(res.status).toBe(200);
    expect(res.body.options).toHaveLength(2);
    const elsewhere = await donor.post('/api/rides/quote').send({ centreId: 'LHE', address: 'Flat 3, Canal View, Johar Town, Lahore' });
    expect(elsewhere.body.options[0].distanceKm).not.toBe(res.body.options[0].distanceKm);
  });

  it('books from the registered address at the quoted price, and pays nothing', async () => {
    const donor = await signIn('donor@test.local');
    const offer = (await donor.post('/api/rides/quote').send({ centreId: 'LHE' })).body.options.find((o: { partner: string }) => o.partner === 'INDRIVE');
    const res = await bookAs(donor, { partner: 'INDRIVE' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      direction: 'TO_CENTRE', status: 'BOOKED', driver: null, donor: null, bookedByStaff: false,
      centre: { id: 'LHE', name: 'PCBB Lahore Centre' },
      partner: { id: 'INDRIVE', vehicleLabel: 'Car' },
      fareRupees: offer.fareRupees, distanceKm: offer.distanceKm,
      address: expect.stringContaining('Model Town, Lahore'),
      can: { cancel: true },
    });
    expect(res.body.number).toMatch(/^RIDE-\d{4}-\d{6}$/);
    expect(res.body.events.map((e: { status: string }) => e.status)).toEqual(['BOOKED']);
    expect(res.body.sharedWithPartner).toEqual(['First name', 'Mobile number', 'Pickup or drop-off address']);
  });

  it('stores the address encrypted and keeps it out of the audit log', async () => {
    const id = await newRide('donor@test.local', { address: 'Flat 3, Canal View, Johar Town, Lahore' });
    const row = await prisma.ride.findUniqueOrThrow({ where: { id } });
    expect(row.addressEnc).not.toContain('Canal View');
    expect(row.addressEnc).toMatch(/^v1\./);
    expect(row.consentAt).toBeInstanceOf(Date);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'RIDE_BOOKED', entityId: id } });
    expect(log.detail).not.toContain('Canal View');
    expect(log.detail).toContain('BYKEA');
  });

  it('refuses a booking without the consent to share the trip details', async () => {
    const donor = await signIn('donor@test.local');
    for (const shareConsent of [false, undefined, 'yes']) {
      const res = await bookAs(donor, { shareConsent });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/Tick the box/);
    }
    expect(await prisma.ride.count()).toBe(0);
  });

  it('refuses what is not a real choice', async () => {
    const donor = await signIn('donor@test.local');
    expect((await bookAs(donor, { partner: 'TELEPORT' })).status).toBe(400);
    expect((await bookAs(donor, { direction: 'SIDEWAYS' })).status).toBe(400);
    expect((await bookAs(donor, { address: 'x' })).status).toBe(400);
    expect((await bookAs(donor, { pickupAt: 'tomorrow' })).status).toBe(400);
    // Rides stay inside the donor's own city.
    const far = await bookAs(donor, { centreId: 'KHI' });
    expect(far.status).toBe(422);
    expect(far.body.error).toMatch(/in Lahore/);
  });

  it('allows one ride at a time', async () => {
    await newRide();
    const donor = await signIn('donor@test.local');
    const second = await bookAs(donor);
    expect(second.status).toBe(409);
    expect(second.body.error).toMatch(/still under way/);
    const options = await donor.get('/api/rides/options');
    expect(options.body.openRide.number).toMatch(/^RIDE-/);
    expect(options.body.toCentre.allowed).toBe(false);
  });

  it('lets only one of two bookings sent at the same moment through', async () => {
    const donor = await signIn('donor@test.local');
    const answers = await Promise.all([bookAs(donor), bookAs(donor), bookAs(donor)]);
    expect(answers.map((a) => a.status).sort()).toEqual([201, 409, 409]);
    expect(await prisma.ride.count()).toBe(1);
  });

  it('books ahead, but not into the past and not too far ahead', async () => {
    const donor = await signIn('donor@test.local');
    expect((await bookAs(donor, { pickupAt: inHours(-2) })).status).toBe(422);
    const tooFar = await bookAs(donor, { pickupAt: inHours((RIDE_MAX_DAYS_AHEAD + 1) * 24) });
    expect(tooFar.status).toBe(422);
    expect(tooFar.body.error).toMatch(/14 days ahead/);
    const ok = await bookAs(donor, { pickupAt: inHours(26) });
    expect(ok.status).toBe(201);
    expect(ok.body.status).toBe('BOOKED');
  });
});

describe('rides are for giving blood', () => {
  it('offers no ride to a centre to someone who donated too recently', async () => {
    await prisma.donor.update({ where: { id: me.id }, data: { lastDonationAt: new Date(Date.now() - 30 * 24 * HOUR_MS) } });
    const donor = await signIn('donor@test.local');
    const options = await donor.get('/api/rides/options');
    expect(options.body.toCentre).toMatchObject({ allowed: false, reason: expect.stringMatching(/You can donate again from/) });
    expect((await bookAs(donor)).status).toBe(409);
  });

  it('books only for a day on which the donor may donate', async () => {
    // Eligible again in four days: the 84 days are nearly over.
    const { addDays, bankToday } = await import('./lib/dates.js');
    await prisma.donor.update({ where: { id: me.id }, data: { lastDonationAt: addDays(bankToday(), -80) } });
    const donor = await signIn('donor@test.local');
    const options = await donor.get('/api/rides/options');
    expect(options.body.toCentre.allowed).toBe(true);
    expect(options.body.earliestDay).toBe(addDays(bankToday(), 4).toISOString().slice(0, 10));
    const tooSoon = await bookAs(donor, { pickupAt: inHours(24) });
    expect(tooSoon.status).toBe(422);
    expect(tooSoon.body.error).toMatch(/No donation is possible on that day/);
    expect((await bookAs(donor, { pickupAt: inHours(5 * 24) })).status).toBe(201);
  });

  it('offers no ride to someone too old or too young to donate', async () => {
    const elder = await makeDonor({ account: 'donor-none@test.local', dateOfBirth: '1950-01-01' });
    expect(elder.id).toBeTruthy();
    const donor = await signIn('donor-none@test.local');
    const options = await donor.get('/api/rides/options');
    expect(options.body.toCentre).toMatchObject({ allowed: false, reason: expect.stringMatching(/65 or younger/) });
    await prisma.donor.delete({ where: { id: elder.id } });
  });

  it('says so when there is no centre in the donor\'s city', async () => {
    await prisma.donor.update({ where: { id: me.id }, data: { city: 'Gwadar' } });
    const donor = await signIn('donor@test.local');
    const options = await donor.get('/api/rides/options');
    expect(options.body.centres).toEqual([]);
    expect(options.body.toCentre.reason).toMatch(/no PCBB donation centre in Gwadar/);
    expect((await bookAs(donor)).status).toBe(422);
  });

  it(`stops after ${RIDES_WITHOUT_DONATING} rides to a centre with no donation`, async () => {
    const donor = await signIn('donor@test.local');
    for (let n = 0; n < RIDES_WITHOUT_DONATING; n++) {
      const id = await newRide();
      await ageRide(id, 900 + n);
      expect((await donor.get(`/api/rides/${id}`)).body.status).toBe('COMPLETED');
    }
    const third = await bookAs(donor);
    expect(third.status).toBe(409);
    expect(third.body.error).toMatch(/speak to the blood bank/);
  });
});

describe('a ride moves on', () => {
  it('shows the driver and every stage once the partner reports them', async () => {
    const id = await newRide();
    const donor = await signIn('donor@test.local');
    await ageRide(id, 12);
    const assigned = await donor.get(`/api/rides/${id}`);
    expect(assigned.body.status).toBe('DRIVER_ASSIGNED');
    expect(assigned.body.driver).toMatchObject({ name: expect.any(String), plate: expect.stringMatching(/^[A-Z]{3}-\d{4}$/) });
    expect(assigned.headers['cache-control']).toBe('no-store');

    await ageRide(id, 600);
    const done = await donor.get(`/api/rides/${id}`);
    expect(done.body.status).toBe('COMPLETED');
    expect(done.body.events.map((e: { status: string }) => e.status)).toEqual(['BOOKED', 'DRIVER_ASSIGNED', 'ARRIVED', 'ON_TRIP', 'COMPLETED']);
    expect(done.body.completedAt).toBeTruthy();
    expect(done.body.can.cancel).toBe(false);
    // Asking again changes nothing and writes nothing twice.
    await donor.get(`/api/rides/${id}`);
    expect(await prisma.rideEvent.count({ where: { rideId: id } })).toBe(5);
  });

  it('can be cancelled until the trip starts, and not after', async () => {
    const donor = await signIn('donor@test.local');
    const first = await newRide();
    await ageRide(first, 12);
    const cancelled = await donor.post(`/api/rides/${first}/cancel`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject({ status: 'CANCELLED', can: { cancel: false } });
    expect(cancelled.body.events.map((e: { status: string }) => e.status)).toEqual(['BOOKED', 'DRIVER_ASSIGNED', 'CANCELLED']);
    expect((await donor.post(`/api/rides/${first}/cancel`)).status).toBe(409);
    // A cancelled ride stays cancelled, however much time passes.
    await ageRide(first, 900);
    expect((await donor.get(`/api/rides/${first}`)).body.status).toBe('CANCELLED');

    // Cancelling frees the donor to book again.
    const second = await newRide();
    await ageRide(second, 50); // on the trip by now, and not yet there
    const tooLate = await donor.post(`/api/rides/${second}/cancel`);
    expect(tooLate.status).toBe(409);
    expect(tooLate.body.error).toMatch(/has set off/);
  });

  it('offers the ride home after arriving, once', async () => {
    const donor = await signIn('donor@test.local');
    const early = await bookAs(donor, { direction: 'HOME' });
    expect(early.status).toBe(409);
    expect(early.body.error).toMatch(/once you have reached the centre or donated today/);

    const there = await newRide();
    await ageRide(there, 900);
    await donor.get(`/api/rides/${there}`);
    const options = await donor.get('/api/rides/options');
    expect(options.body.home).toEqual({ allowed: true, reason: null });
    expect(options.body.homeCentreId).toBe('LHE');

    const back = await bookAs(donor, { direction: 'HOME' });
    expect(back.status).toBe(201);
    expect(back.body.direction).toBe('HOME');
    await ageRide(back.body.id, 900);
    await donor.get(`/api/rides/${back.body.id}`);
    const again = await bookAs(donor, { direction: 'HOME' });
    expect(again.status).toBe(409);
    expect(again.body.error).toMatch(/already booked/);
  });

  it('counts a ride as finished even when nobody watched it finish', async () => {
    // The donor books, closes the page, and comes back long after the ride
    // ended. Nobody opened the ride in between.
    const there = await newRide();
    await ageRide(there, 900);
    const donor = await signIn('donor@test.local');
    const options = await donor.get('/api/rides/options');
    expect(options.body.openRide).toBeNull();
    expect(options.body.home).toEqual({ allowed: true, reason: null });
    const back = await bookAs(donor, { direction: 'HOME' });
    expect(back.status).toBe(201);
  });

  it('offers the ride home to someone who walked in and donated today', async () => {
    const { bankToday } = await import('./lib/dates.js');
    await prisma.donor.update({ where: { id: me.id }, data: { lastDonationAt: bankToday() } });
    const donor = await signIn('donor@test.local');
    const options = await donor.get('/api/rides/options');
    expect(options.body.home.allowed).toBe(true);
    expect(options.body.toCentre.allowed).toBe(false);
    expect((await bookAs(donor, { direction: 'HOME' })).status).toBe(201);
  });
});

describe('who sees which rides', () => {
  it('shows a donor their own rides and nobody else\'s', async () => {
    const mine = await newRide('donor@test.local');
    const theirs = await newRide('donor2@test.local');
    const donor = await signIn('donor@test.local');

    const list = await donor.get('/api/rides');
    expect(list.body.items.map((r: { id: string }) => r.id)).toEqual([mine]);
    // Naming another donor changes nothing: a donor always means themselves.
    const sneaky = await donor.get(`/api/rides?donorId=${other.id}`);
    expect(sneaky.body.items.map((r: { id: string }) => r.id)).toEqual([mine]);

    // Someone else's ride answers exactly like a ride that does not exist.
    const peek = await donor.get(`/api/rides/${theirs}`);
    const missing = await donor.get('/api/rides/does-not-exist');
    expect(peek.status).toBe(404);
    expect(peek.body).toEqual(missing.body);
    expect((await donor.post(`/api/rides/${theirs}/cancel`)).status).toBe(404);
    expect((await prisma.ride.findUniqueOrThrow({ where: { id: theirs } })).status).toBe('BOOKED');
  });

  it('books for the signed-in donor even when the request names someone else', async () => {
    const donor = await signIn('donor@test.local');
    const res = await bookAs(donor, { donorId: other.id });
    expect(res.status).toBe(201);
    expect((await prisma.ride.findUniqueOrThrow({ where: { id: res.body.id } })).donorId).toBe(me.id);
  });

  it('tells a donor login without a donor record that it has none', async () => {
    const donor = await signIn('donor-none@test.local');
    expect((await donor.get('/api/rides/options')).status).toBe(404);
    expect((await bookAs(donor)).status).toBe(404);
    expect((await donor.get('/api/rides')).body.items).toEqual([]);
  });

  it('lets blood bank staff book for a donor at the counter', async () => {
    const bank = await signIn('bank@test.local');
    expect((await bookAs(bank)).status).toBe(400); // which donor?
    expect((await bookAs(bank, { donorId: 'nobody' })).status).toBe(404);
    const options = await bank.get(`/api/rides/options?donorId=${me.id}`);
    expect(options.body.donor).toMatchObject({ id: me.id, fullName: me.fullName });

    const res = await bookAs(bank, { donorId: me.id });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ bookedByStaff: true, donor: { id: me.id, fullName: me.fullName }, address: expect.stringContaining('Lahore') });
    expect((await bank.post(`/api/rides/${res.body.id}/cancel`)).status).toBe(200);
  });

  it('shows staff every ride, and an auditor every ride without the address', async () => {
    const mine = await newRide('donor@test.local');
    await newRide('donor2@test.local');
    const bank = await signIn('bank@test.local');
    const auditor = await signIn('auditor@test.local');

    const all = await bank.get('/api/rides?view=open');
    expect(all.body.total).toBe(2);
    expect(all.body.items[0].donor.fullName).toMatch(/Rider Number/);
    expect((await bank.get(`/api/rides?donorId=${me.id}`)).body.items.map((r: { id: string }) => r.id)).toEqual([mine]);

    const seen = await auditor.get(`/api/rides/${mine}`);
    expect(seen.status).toBe(200);
    expect(seen.body.address).toBeNull();
    expect(seen.body.can.cancel).toBe(false);
    // An auditor looks, and does not book or cancel.
    expect((await bookAs(auditor, { donorId: me.id })).status).toBe(403);
    expect((await auditor.post(`/api/rides/${mine}/cancel`)).status).toBe(403);
    expect(await prisma.auditLog.count({ where: { action: 'VIEW', entity: 'Ride', entityId: mine } })).toBe(1);
  });

  it('keeps everyone else out', async () => {
    const id = await newRide();
    for (const email of ['lab@test.local', 'ward-a@test.local', 'shop-a@test.local']) {
      const who = await signIn(email);
      expect((await who.get('/api/rides')).status, email).toBe(403);
      expect((await who.get(`/api/rides/${id}`)).status, email).toBe(403);
      expect((await who.get('/api/rides/options')).status, email).toBe(403);
      expect((await bookAs(who, { donorId: me.id })).status, email).toBe(403);
    }
    const { default: request } = await import('supertest');
    expect((await request(app).get('/api/rides')).status).toBe(401);
    expect((await request(app).post('/api/rides').send(form())).status).toBe(401);
  });

  it('counts what is on the road and what the month has cost, for staff only', async () => {
    const done = await newRide('donor@test.local', { partner: 'INDRIVE' });
    await ageRide(done, 900);
    await newRide('donor2@test.local');
    const bank = await signIn('bank@test.local');
    const fare = (await prisma.ride.findUniqueOrThrow({ where: { id: done } })).fareRupees;
    const summary = await bank.get('/api/rides/summary');
    expect(summary.body).toEqual({ open: 1, completedThisMonth: 1, spentThisMonthRupees: fare });
    expect((await (await signIn('donor@test.local')).get('/api/rides/summary')).status).toBe(403);
  });
});
