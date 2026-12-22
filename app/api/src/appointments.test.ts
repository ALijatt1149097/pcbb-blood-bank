// Tests for appointments: the opening hours, who may book what, that a slot
// can never be overbooked (even by two people pressing at once), that one
// donor never sees another donor's visit, and what the desk may do. They
// need a throwaway PostgreSQL database in DATABASE_URL.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('./lib/nadra.js', async (original) => {
  const { withFakeNadra } = await import('./test-support/fakeNadra.js');
  return withFakeNadra(await original<typeof import('./lib/nadra.js')>());
});

const { createApp } = await import('./app.js');
const { prisma } = await import('./lib/prisma.js');
const { BOOK_AHEAD_DAYS, MAX_MISSED, PLACES_PER_SLOT, slotClosed, slotEnd, slotsOn, slotStart } = await import('./lib/appointments.js');
const { CENTRES } = await import('./lib/centres.js');
const { addDays, bankToday, dayString, parseDay } = await import('./lib/dates.js');
const { MIN_DAYS_BETWEEN_DONATIONS } = await import('./lib/rules.js');
const { emptyDatabase, emptySupply } = await import('./test-support/db.js');
const { people } = await import('./test-support/fakeNadra.js');
const { freshAddress, makeStaff, sessions } = await import('./test-support/supply.js');
const { giveBlood, makeDonorAccount, makeVisit, openDay } = await import('./test-support/visits.js');
const app = createApp();
const signIn = sessions(app);

type Agent = Awaited<ReturnType<typeof signIn>>;
type Account = Awaited<ReturnType<typeof makeDonorAccount>>;
const today = () => dayString(bankToday())!;
const inDays = (days: number) => dayString(addDays(bankToday(), days))!;

let sana: Account;
let bilal: Account;
let hira: Account;
let usman: Account;
let racer: Account;

/** Books as the given person. Each call comes from its own address, so the booking limit stays out of the way. */
const book = (who: Agent, body: object) => who.post('/api/appointments').set('X-Forwarded-For', freshAddress()).send(body);
const place = (changes: object = {}) => ({ centreId: 'LHE', day: openDay(2), slot: '10:00', ...changes });
const statusOf = async (id: string) => (await prisma.appointment.findUniqueOrThrow({ where: { id } })).status;
const leftIn = async (who: Agent, day: string, slot: string, centre = 'LHE') => {
  const res = await who.get(`/api/appointments/availability?centre=${centre}`);
  return res.body.days.find((d: { day: string }) => d.day === day).slots.find((s: { time: string }) => s.time === slot).left as number;
};

beforeAll(async () => {
  await emptyDatabase();
  await makeStaff();
  sana = await makeDonorAccount(people.sana, { group: 'A+' });
  bilal = await makeDonorAccount(people.bilal, { group: 'B+' });
  hira = await makeDonorAccount(people.hira, { group: 'O-' });
  usman = await makeDonorAccount(people.usman);
  racer = await makeDonorAccount(people.racer);
});

beforeEach(async () => {
  await emptySupply();
  await prisma.donor.updateMany({ data: { lastDonationAt: null } });
});

afterAll(async () => {
  await emptyDatabase();
  await prisma.$disconnect();
});

describe('opening hours', () => {
  const monday = parseDay('2026-12-21');
  const friday = parseDay('2026-12-25');
  const sunday = parseDay('2026-12-27');

  it('offers half-hour slots from 9 to 5, Monday to Saturday', () => {
    const slots = slotsOn(monday);
    expect(slots).toHaveLength(16);
    expect(slots[0]).toBe('09:00');
    expect(slots.at(-1)).toBe('16:30');
    expect(slotEnd('16:30')).toBe('17:00');
    expect(slotsOn(parseDay('2026-12-26'))).toHaveLength(16); // a Saturday
  });

  it('is closed on Sunday', () => {
    expect(slotsOn(sunday)).toEqual([]);
  });

  it('books nobody during the Friday prayer', () => {
    const slots = slotsOn(friday);
    expect(slots).toContain('12:00');
    expect(slots).not.toContain('12:30');
    expect(slots).not.toContain('13:00');
    expect(slots).not.toContain('13:30');
    expect(slots).toContain('14:00');
    expect(slots).toHaveLength(13);
  });

  it('reads slot times on the blood bank clock, five hours ahead of the server', () => {
    expect(slotStart(monday, '10:30').toISOString()).toBe('2026-12-21T05:30:00.000Z');
  });

  it('closes a slot to donors an hour before it starts, and to staff when it ends', () => {
    const at = (time: string) => new Date(`2026-12-21T${time}:00.000Z`);
    // The 10:30 slot starts at 05:30 on the server clock.
    expect(slotClosed(false, monday, '10:30', at('04:29'))).toBe(false);
    expect(slotClosed(false, monday, '10:30', at('04:31'))).toBe(true);
    expect(slotClosed(true, monday, '10:30', at('05:59'))).toBe(false);
    expect(slotClosed(true, monday, '10:30', at('06:00'))).toBe(true);
  });
});

describe('booking a visit', () => {
  it('needs a login, and a role that has anything to do with visits', async () => {
    expect((await request(app).post('/api/appointments').send(place())).status).toBe(401);
    expect((await request(app).get('/api/appointments/centres')).status).toBe(401);
    for (const email of ['ward-a@test.local', 'lab@test.local']) {
      const who = await signIn(email);
      expect((await book(who, place())).status).toBe(403);
      expect((await who.get('/api/appointments/centres')).status).toBe(403);
    }
  });

  it('lists the eight centres and the house rules', async () => {
    const res = await (await signIn(sana.email)).get('/api/appointments/centres');
    expect(res.status).toBe(200);
    expect(res.body.centres).toHaveLength(CENTRES.length);
    expect(res.body.rules).toMatchObject({ opens: '09:00', closes: '17:00', placesPerSlot: PLACES_PER_SLOT, bookAheadDays: BOOK_AHEAD_DAYS });
  });

  it('gives the donor a place and an appointment number', async () => {
    const donor = await signIn(sana.email);
    const res = await book(donor, place());
    expect(res.status).toBe(201);
    expect(res.body.number).toMatch(/^APT-\d{4}-\d{6}$/);
    expect(res.body).toMatchObject({ status: 'BOOKED', day: openDay(2), slot: '10:00', slotEnds: '10:30', bookedByStaff: false });
    expect(res.body.centre).toMatchObject({ id: 'LHE', city: 'Lahore' });
    expect(res.body.can).toMatchObject({ cancel: true, move: true, arrive: false });
    // A donor is not sent their own name and CNIC back.
    expect(res.body.donor).toBeNull();

    const row = await prisma.appointment.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(row).toMatchObject({ donorId: sana.donor.id, place: 1, openFor: sana.donor.id });
    const log = await prisma.auditLog.findFirst({ where: { action: 'BOOK', entityId: row.id } });
    expect(log?.detail).toContain('LHE');
  });

  it('shows the visit, and why another cannot be booked, on "my appointments"', async () => {
    const donor = await signIn(sana.email);
    const before = await donor.get('/api/appointments/mine');
    expect(before.body).toMatchObject({ upcoming: null, booking: { allowed: true, earliestDay: today(), suggestedCentre: 'LHE' } });

    const made = await book(donor, place());
    const after = await donor.get('/api/appointments/mine');
    expect(after.body.upcoming.id).toBe(made.body.id);
    expect(after.body.booking.allowed).toBe(false);
    expect(after.body.booking.reason).toContain(made.body.number);
  });

  it('refuses a Sunday, a time outside the hours, a past day and a day too far ahead', async () => {
    const donor = await signIn(sana.email);
    let sunday = addDays(bankToday(), 1);
    while (sunday.getUTCDay() !== 0) sunday = addDays(sunday, 1);
    let friday = addDays(bankToday(), 1);
    while (friday.getUTCDay() !== 5) friday = addDays(friday, 1);

    const cases: [object, RegExp][] = [
      [{ day: dayString(sunday) }, /closed on Sundays/],
      [{ slot: '08:30' }, /no donors at that time/],
      [{ slot: '17:00' }, /no donors at that time/],
      [{ slot: '10:15' }, /no donors at that time/],
      [{ day: dayString(friday), slot: '13:00' }, /no donors at that time/],
      [{ day: inDays(-1) }, /has passed/],
      [{ day: inDays(BOOK_AHEAD_DAYS + 1) }, new RegExp(`up to ${BOOK_AHEAD_DAYS} days ahead`)],
      [{ day: '2026-02-31' }, /not a real date/],
      [{ centreId: 'XXX' }, /centre from the list/],
      [{ slot: 'soon' }, /time from the list/],
    ];
    for (const [changes, message] of cases) {
      const res = await book(donor, place(changes));
      expect(res.status, JSON.stringify(changes)).toBe(400);
      expect(res.body.error).toMatch(message);
    }
    expect(await prisma.appointment.count()).toBe(0);
  });

  it('refuses a day on which the donor may not give blood yet, and says from when', async () => {
    await giveBlood(sana.donor.id, MIN_DAYS_BETWEEN_DONATIONS - 20);
    const donor = await signIn(sana.email);
    const tooSoon = await book(donor, place({ day: openDay(2) }));
    expect(tooSoon.status).toBe(422);
    expect(tooSoon.body.error).toMatch(/Too soon after the last donation/);

    // The screen is told the first possible day, so it can grey out the days before it.
    const mine = await donor.get('/api/appointments/mine');
    expect(mine.body.booking).toMatchObject({ allowed: true, earliestDay: inDays(20) });
    expect((await book(donor, place({ day: openDay(20) }))).status).toBe(201);
  });

  it('does not open booking when the next possible donation is beyond the booking window', async () => {
    await giveBlood(sana.donor.id, 5);
    const mine = await (await signIn(sana.email)).get('/api/appointments/mine');
    expect(mine.body.booking.allowed).toBe(false);
    expect(mine.body.booking.reason).toContain(inDays(MIN_DAYS_BETWEEN_DONATIONS - 5));
  });

  it('lets a donor hold one open visit at a time', async () => {
    const donor = await signIn(sana.email);
    const first = await book(donor, place());
    const second = await book(donor, place({ day: openDay(4), slot: '11:00' }));
    expect(second.status).toBe(409);
    expect(second.body.error).toContain(first.body.number);
    expect(second.body.appointmentId).toBe(first.body.id);
  });

  it('lets one of two identical bookings through when a donor double-clicks', async () => {
    const donor = await signIn(sana.email);
    const results = await Promise.all([book(donor, place()), book(donor, place())]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.appointment.count({ where: { donorId: sana.donor.id } })).toBe(1);
  });

  it('fills a slot chair by chair and then says it is full', async () => {
    const day = openDay(2);
    const donors = [sana, bilal, hira, usman];
    expect(donors).toHaveLength(PLACES_PER_SLOT);
    for (const [index, account] of donors.entries()) {
      const who = await signIn(account.email);
      expect(await leftIn(who, day, '10:00')).toBe(PLACES_PER_SLOT - index);
      expect((await book(who, place({ day }))).status).toBe(201);
    }
    const late = await signIn(racer.email);
    expect(await leftIn(late, day, '10:00')).toBe(0);
    const res = await book(late, place({ day }));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/filled up/);
    // The same time at another centre is a different set of chairs.
    expect((await book(late, place({ day, centreId: 'KHI' }))).status).toBe(201);
    const places = await prisma.appointment.findMany({ where: { centreId: 'LHE' }, select: { place: true }, orderBy: { place: 'asc' } });
    expect(places.map((p) => p.place)).toEqual([1, 2, 3, 4]);
  });

  it('never gives the last chair to two donors who press at the same moment', async () => {
    const day = openDay(2);
    for (const account of [sana, bilal, hira]) expect((await book(await signIn(account.email), place({ day }))).status).toBe(201);
    const [a, b] = await Promise.all([book(await signIn(usman.email), place({ day })), book(await signIn(racer.email), place({ day }))]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await prisma.appointment.count({ where: { centreId: 'LHE', place: { not: null } } })).toBe(PLACES_PER_SLOT);
  });

  it('seats two donors side by side when they book the same free slot at once', async () => {
    const [a, b] = await Promise.all([book(await signIn(sana.email), place()), book(await signIn(bilal.email), place())]);
    expect([a.status, b.status]).toEqual([201, 201]);
    const places = await prisma.appointment.findMany({ select: { place: true }, orderBy: { place: 'asc' } });
    expect(places.map((p) => p.place)).toEqual([1, 2]);
  });

  it('books for the signed-in donor, whoever the form names', async () => {
    const res = await book(await signIn(sana.email), place({ donorId: bilal.donor.id }));
    expect(res.status).toBe(201);
    const row = await prisma.appointment.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(row.donorId).toBe(sana.donor.id);
  });

  it('lets staff book for a donor at the counter', async () => {
    const bank = await signIn('bank@test.local');
    expect((await book(bank, place())).status).toBe(400);
    expect((await book(bank, place({ donorId: 'nobody' }))).status).toBe(404);

    const before = await bank.get(`/api/appointments/for/${bilal.donor.id}`);
    expect(before.body).toMatchObject({ donor: { fullName: 'Bilal Tester', bloodGroup: 'B+' }, upcoming: null, booking: { allowed: true } });

    const res = await book(bank, place({ donorId: bilal.donor.id }));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ bookedByStaff: true, donor: { fullName: 'Bilal Tester', cnic: '35202-*******-5' } });

    // The donor finds it under their own appointments.
    const mine = await (await signIn(bilal.email)).get('/api/appointments/mine');
    expect(mine.body.upcoming).toMatchObject({ id: res.body.id, bookedByStaff: true });
    // The look-up for staff is not open to donors.
    expect((await (await signIn(sana.email)).get(`/api/appointments/for/${bilal.donor.id}`)).status).toBe(403);
  });

  it('pauses online booking after three missed visits, while staff can still book', async () => {
    for (let n = 1; n <= MAX_MISSED; n++) await makeVisit(sana.donor.id, { daysFromNow: -10 * n, status: 'MISSED' });
    const donor = await signIn(sana.email);
    const mine = await donor.get('/api/appointments/mine');
    expect(mine.body.booking.allowed).toBe(false);
    expect(mine.body.booking.reason).toMatch(/online booking is paused/);
    const res = await book(donor, place());
    expect(res.status).toBe(422);
    expect(res.body.error).toMatch(/paused/);
    expect((await book(await signIn('bank@test.local'), place({ donorId: sana.donor.id }))).status).toBe(201);
  });

  it('shows four weeks of days, with Sundays closed', async () => {
    const res = await (await signIn(sana.email)).get('/api/appointments/availability?centre=ISB');
    expect(res.status).toBe(200);
    expect(res.body.centre.city).toBe('Islamabad');
    expect(res.body.days).toHaveLength(BOOK_AHEAD_DAYS + 1);
    expect(res.body.days[0].day).toBe(today());
    for (const day of res.body.days) {
      const sunday = parseDay(day.day).getUTCDay() === 0;
      expect(day.open).toBe(!sunday);
      expect(day.slots.length).toBe(slotsOn(parseDay(day.day)).length);
    }
    expect((await (await signIn(sana.email)).get('/api/appointments/availability?centre=nowhere')).status).toBe(400);
  });
});

describe('changing and cancelling', () => {
  it('moves a visit, keeps its number and gives the old chair back', async () => {
    const donor = await signIn(sana.email);
    const day = openDay(2);
    const made = await book(donor, place({ day }));
    const other = openDay(5);
    const moved = await donor.post(`/api/appointments/${made.body.id}/move`).send({ centreId: 'ISB', day: other, slot: '14:30' });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ id: made.body.id, number: made.body.number, day: other, slot: '14:30', status: 'BOOKED' });
    expect(moved.body.centre.id).toBe('ISB');
    expect(await leftIn(donor, day, '10:00')).toBe(PLACES_PER_SLOT);
    expect(await leftIn(donor, other, '14:30', 'ISB')).toBe(PLACES_PER_SLOT - 1);
    expect(await prisma.appointment.count()).toBe(1);
  });

  it('refuses to move to the same time, to a full slot, or to a day the donor may not give', async () => {
    const donor = await signIn(sana.email);
    const day = openDay(2);
    const made = await book(donor, place({ day }));
    const move = (body: object) => donor.post(`/api/appointments/${made.body.id}/move`).send({ centreId: 'LHE', day, slot: '10:00', ...body });

    expect((await move({})).status).toBe(400);
    for (const account of [bilal, hira, usman, racer]) expect((await book(await signIn(account.email), place({ day, slot: '11:00' }))).status).toBe(201);
    const full = await move({ slot: '11:00' });
    expect(full.status).toBe(409);
    expect(full.body.error).toMatch(/filled up/);
    // Nothing was lost: the donor still has the place they had.
    expect(await prisma.appointment.findUniqueOrThrow({ where: { id: made.body.id } })).toMatchObject({ slot: '10:00', place: 1, status: 'BOOKED' });

    await giveBlood(sana.donor.id, MIN_DAYS_BETWEEN_DONATIONS - 20);
    expect((await move({ slot: '12:00' })).status).toBe(422);
  });

  it('cancels a visit, frees the chair and lets the donor book again', async () => {
    const donor = await signIn(sana.email);
    const day = openDay(2);
    const made = await book(donor, place({ day }));
    const cancelled = await donor.post(`/api/appointments/${made.body.id}/cancel`).send({ reason: 'Travelling that week' });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject({ status: 'CANCELLED', closedNote: 'Travelling that week', can: { cancel: false, move: false } });
    expect(await leftIn(donor, day, '10:00')).toBe(PLACES_PER_SLOT);
    // A second press changes nothing.
    expect((await donor.post(`/api/appointments/${made.body.id}/cancel`).send({})).status).toBe(409);
    expect((await donor.post(`/api/appointments/${made.body.id}/move`).send(place({ slot: '12:00' }))).status).toBe(409);

    expect((await book(donor, place({ day }))).status).toBe(201);
    const mine = await donor.get('/api/appointments/mine');
    expect(mine.body.past.map((v: { status: string }) => v.status)).toEqual(['CANCELLED']);
  });

  it("keeps one donor out of another donor's visit", async () => {
    const made = await book(await signIn(sana.email), place());
    const other = await signIn(bilal.email);
    for (const res of [
      await other.get(`/api/appointments/${made.body.id}`),
      await other.post(`/api/appointments/${made.body.id}/cancel`).send({}),
      await other.post(`/api/appointments/${made.body.id}/move`).send(place({ slot: '12:00' })),
    ]) {
      // "Not found", exactly as for an appointment that does not exist.
      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Appointment not found');
    }
    expect((await other.get('/api/appointments/does-not-exist')).status).toBe(404);
    expect((await other.get('/api/appointments/mine')).body.upcoming).toBeNull();
    expect(await statusOf(made.body.id)).toBe('BOOKED');
  });

  it('lets staff move and cancel for a donor', async () => {
    const made = await book(await signIn(sana.email), place());
    const bank = await signIn('bank@test.local');
    expect((await bank.post(`/api/appointments/${made.body.id}/move`).send(place({ slot: '15:00' }))).body.slot).toBe('15:00');
    expect((await bank.post(`/api/appointments/${made.body.id}/cancel`).send({ reason: 'Donor phoned' })).body.status).toBe('CANCELLED');
    const log = await prisma.auditLog.findFirst({ where: { action: 'CANCEL', entityId: made.body.id } });
    expect(log?.detail).toBe('by staff');
  });
});

describe('at the desk', () => {
  it("shows the day's list to the blood bank and the auditor, in time order, and to nobody else", async () => {
    const day = openDay(2);
    await book(await signIn(bilal.email), place({ day, slot: '11:30' }));
    await book(await signIn(sana.email), place({ day, slot: '09:30' }));
    const gone = await book(await signIn(hira.email), place({ day, slot: '10:00' }));
    await (await signIn(hira.email)).post(`/api/appointments/${gone.body.id}/cancel`).send({});
    await book(await signIn(usman.email), place({ day, slot: '09:30', centreId: 'KHI' }));

    const bank = await signIn('bank@test.local');
    const list = await bank.get(`/api/appointments?centre=LHE&day=${day}`);
    expect(list.status).toBe(200);
    expect(list.body.counts).toMatchObject({ booked: 2, cancelled: 1, arrived: 0 });
    expect(list.body.items.map((v: { slot: string; donor: { fullName: string } }) => [v.slot, v.donor.fullName])).toEqual([
      ['09:30', 'Sana Tester'],
      ['11:30', 'Bilal Tester'],
    ]);
    // Names and blood groups, and only the masked CNIC.
    expect(list.body.items[0].donor).toEqual({ id: sana.donor.id, fullName: 'Sana Tester', bloodGroup: 'A+', city: 'Lahore', cnic: '35202-*******-3' });
    expect(JSON.stringify(list.body)).not.toContain(people.sana.cnic);

    const auditor = await signIn('auditor@test.local');
    const seen = await auditor.get(`/api/appointments?centre=LHE&day=${day}`);
    expect(seen.status).toBe(200);
    expect(seen.body.items[0].can).toEqual({ cancel: false, move: false, arrive: false, undoArrive: false, defer: false });

    for (const email of [sana.email, 'lab@test.local', 'ward-a@test.local']) {
      expect((await (await signIn(email)).get(`/api/appointments?centre=LHE&day=${day}`)).status).toBe(403);
    }
    expect((await bank.get('/api/appointments')).status).toBe(400);
  });

  it('checks a donor in on the day, and takes it back when it was the wrong line', async () => {
    const visit = await makeVisit(sana.donor.id);
    const bank = await signIn('bank@test.local');
    const list = await bank.get('/api/appointments?centre=LHE');
    expect(list.body.items[0].can).toMatchObject({ arrive: true, undoArrive: false, defer: false });

    const arrived = await bank.post(`/api/appointments/${visit.id}/arrive`).send({});
    expect(arrived.status).toBe(200);
    expect(arrived.body).toMatchObject({ status: 'ARRIVED', checkedInWith: 'MANUAL', can: { arrive: false, undoArrive: true, defer: true } });
    expect(arrived.body.arrivedAt).toBeTruthy();
    expect((await bank.post(`/api/appointments/${visit.id}/arrive`).send({})).status).toBe(409);

    const undone = await bank.post(`/api/appointments/${visit.id}/undo-arrive`).send({});
    expect(undone.body).toMatchObject({ status: 'BOOKED', arrivedAt: null, checkedInWith: null });
  });

  it('checks in only on the day of the visit, and only by blood bank staff', async () => {
    const made = await book(await signIn(sana.email), place());
    const bank = await signIn('bank@test.local');
    const early = await bank.post(`/api/appointments/${made.body.id}/arrive`).send({});
    expect(early.status).toBe(409);
    expect(early.body.error).toMatch(/not today/);

    const visit = await makeVisit(bilal.donor.id);
    for (const email of [bilal.email, 'auditor@test.local', 'lab@test.local']) {
      const who = await signIn(email);
      for (const step of ['arrive', 'undo-arrive', 'defer']) {
        expect((await who.post(`/api/appointments/${visit.id}/${step}`).send({})).status, `${email} ${step}`).toBe(403);
      }
    }
    expect(await statusOf(visit.id)).toBe('BOOKED');
  });

  it('records "came, did not give today" without a reason, and the donor can book again', async () => {
    const visit = await makeVisit(sana.donor.id);
    const bank = await signIn('bank@test.local');
    expect((await bank.post(`/api/appointments/${visit.id}/defer`).send({})).status).toBe(409); // not checked in yet
    await bank.post(`/api/appointments/${visit.id}/arrive`).send({});
    const deferred = await bank.post(`/api/appointments/${visit.id}/defer`).send({ reason: 'low haemoglobin' });
    expect(deferred.body).toMatchObject({ status: 'DEFERRED', closedNote: null });
    // Nothing about the person's health was kept, here or in the log.
    const log = await prisma.auditLog.findFirst({ where: { action: 'DEFER', entityId: visit.id } });
    expect(log?.detail ?? '').not.toContain('haemoglobin');
    expect((await book(await signIn(sana.email), place())).status).toBe(201);
  });

  it('marks the visit as done when a donation is recorded that day', async () => {
    const visit = await makeVisit(sana.donor.id);
    const bank = await signIn('bank@test.local');
    await bank.post(`/api/appointments/${visit.id}/arrive`).send({});
    const donation = await bank.post(`/api/donors/${sana.donor.id}/donations`).send({ donatedAt: today(), volumeMl: 450, hemoglobin: 14, location: 'PCBB Lahore Centre' });
    expect(donation.status).toBe(201);

    const list = await bank.get('/api/appointments?centre=LHE');
    expect(list.body.items[0]).toMatchObject({ id: visit.id, status: 'DONATED' });
    expect(list.body.items[0].can).toEqual({ cancel: false, move: false, arrive: false, undoArrive: false, defer: false });
    const row = await prisma.appointment.findUniqueOrThrow({ where: { id: visit.id } });
    expect(row.donationId).toBe(donation.body.id);
    expect(row.openFor).toBeNull();
  });

  it('works out missed and unfinished visits once the day has passed', async () => {
    const missed = await makeVisit(sana.donor.id, { daysFromNow: -1 });
    const cameOnly = await makeVisit(bilal.donor.id, { daysFromNow: -1, status: 'ARRIVED' });
    const gave = await makeVisit(hira.donor.id, { daysFromNow: -1 });
    await giveBlood(hira.donor.id, 1);
    const ahead = await makeVisit(usman.donor.id, { daysFromNow: 3 });

    await (await signIn('bank@test.local')).get(`/api/appointments?centre=LHE&day=${inDays(-1)}`);
    expect(await statusOf(missed.id)).toBe('MISSED');
    expect(await statusOf(cameOnly.id)).toBe('DEFERRED');
    expect(await statusOf(gave.id)).toBe('DONATED');
    expect(await statusOf(ahead.id)).toBe('BOOKED');
    // A missed visit no longer blocks a new booking.
    expect((await book(await signIn(sana.email), place())).status).toBe(201);
  });

  it('lets a donation that staff typed in late correct a visit marked as missed', async () => {
    const visit = await makeVisit(sana.donor.id, { daysFromNow: -2 });
    const bank = await signIn('bank@test.local');
    await bank.get('/api/appointments?centre=LHE');
    expect(await statusOf(visit.id)).toBe('MISSED');

    const late = await bank.post(`/api/donors/${sana.donor.id}/donations`).send({ donatedAt: inDays(-2), volumeMl: 450, location: 'PCBB Lahore Centre' });
    expect(late.status).toBe(201);
    const mine = await (await signIn(sana.email)).get('/api/appointments/mine');
    expect(mine.body.past[0]).toMatchObject({ id: visit.id, status: 'DONATED' });
  });
});

describe('the wider rules still hold', () => {
  it('still refuses a donation that breaks the donation rules, booked visit or not', async () => {
    await giveBlood(sana.donor.id, 30);
    const visit = await makeVisit(sana.donor.id);
    const bank = await signIn('bank@test.local');
    const res = await bank.post(`/api/donors/${sana.donor.id}/donations`).send({ donatedAt: today(), volumeMl: 450, location: 'PCBB Lahore Centre' });
    expect(res.status).toBe(422);
    expect(await statusOf(visit.id)).toBe('BOOKED');
  });

  it('answers a donor account that has no donor record with a clear "no"', async () => {
    const donor = await signIn('donor@test.local');
    expect((await donor.get('/api/appointments/mine')).status).toBe(404);
    expect((await book(donor, place())).status).toBe(404);
  });
});
